"""Bounded I/O and supervised reaping of the Podman client."""

import errno
import os
import selectors
import signal
import subprocess
import time

from protocol import OUTPUT_LIMIT

POLL_SECONDS = 0.020


def bounded_process(argv, env, data, timeout, out_limit, stop_reason):
    """Drain pipes incrementally and sample the independent host budget."""
    deadline = time.monotonic() + timeout
    process = subprocess.Popen(argv, env=env, start_new_session=True, stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    out, err = bytearray(), bytearray()
    pending = memoryview(data)
    cutoff = None
    try:
        with selectors.DefaultSelector() as selector:
            streams = [(process.stdout, selectors.EVENT_READ), (process.stderr, selectors.EVENT_READ)]
            if pending:
                streams.append((process.stdin, selectors.EVENT_WRITE))
            else:
                process.stdin.close()
            for stream, events in streams:
                os.set_blocking(stream.fileno(), False)
                selector.register(stream, events)
            while selector.get_map() or process.poll() is None:
                cutoff = stop_reason()
                if cutoff:
                    break
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    cutoff = 'TLE'
                    break
                sleep = min(remaining, POLL_SECONDS)
                if not selector.get_map():
                    time.sleep(sleep)
                    continue
                for key, event in selector.select(sleep):
                    stream = key.fileobj
                    if event == selectors.EVENT_WRITE:
                        pending = write_input(selector, stream, pending)
                        continue
                    sink, limit = (out, out_limit) if stream is process.stdout else (err, OUTPUT_LIMIT)
                    if read_output(selector, stream, sink, limit):
                        cutoff = 'OLE'
                        break
                if cutoff:
                    break
    finally:
        try:
            if process.poll() is None:
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                process.wait(timeout=5)
        finally:
            for stream in (process.stdin, process.stdout, process.stderr):
                stream.close()
    return process.returncode, bytes(out), bytes(err), cutoff


def write_input(selector, stream, pending):
    try:
        pending = pending[os.write(stream.fileno(), pending[:8192]):]
    except OSError as exc:
        if exc.errno == errno.EPIPE:
            pending = pending[:0]
        elif exc.errno != errno.EAGAIN:
            raise
    if not pending:
        selector.unregister(stream)
        stream.close()
    return pending


def read_output(selector, stream, sink, limit):
    try:
        chunk = os.read(stream.fileno(), 8192)
    except BlockingIOError:
        return False
    if not chunk:
        selector.unregister(stream)
        return False
    available = limit - len(sink)
    sink.extend(chunk[:available])
    return len(chunk) > available
