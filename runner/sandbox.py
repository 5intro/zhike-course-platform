"""Fixed C17 compile/run boundary for the dedicated Linux service."""
import errno
import json
import os
from pathlib import Path
import re
import selectors
import signal
import subprocess
import tempfile
import time

PODMAN = '/usr/bin/podman'
LABEL = 'org.courseplatform.judge=lab-v1'
OUTPUT_LIMIT = 64 * 1024
BINARY_LIMIT = 16 * 1024 * 1024
DIGEST = re.compile(r'[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}')


class InfraError(Exception):
    """Execution was inconclusive."""


class CleanupError(InfraError):
    """Admission must stop until remaining containers can be reconciled."""


def command(*args):
    try:
        return subprocess.run([PODMAN, *args], capture_output=True, check=True, timeout=8).stdout
    except (OSError, subprocess.SubprocessError) as exc:
        raise InfraError('Podman control command failed') from exc


class Sandbox:
    def __init__(self, image, state_dir, approval):
        if not DIGEST.fullmatch(image) or os.getuid() == 0:
            raise InfraError('A verified image digest and a dedicated non-root account are required')
        approval_path = Path(approval)
        metadata = approval_path.stat(follow_symlinks=False)
        parent = approval_path.parent.stat()
        if (metadata.st_uid != 0 or metadata.st_mode & 0o022 or approval_path.is_symlink()
                or parent.st_uid != 0 or parent.st_mode & 0o022 or not approval_path.is_file()
                or approval_path.read_text(encoding='utf-8').strip() != image):
            raise InfraError('Isolation approval must be root-owned and match the image')
        host = json.loads(command('info', '--format', 'json'))['host']
        if (host.get('cgroupVersion') != 'v2' or host.get('cgroupManager') != 'systemd'
                or host.get('security', {}).get('rootless') is not True
                or host.get('security', {}).get('seccompEnabled') is not True
                or not {'cpu', 'memory', 'pids'}.issubset(host.get('cgroupControllers', []))):
            raise InfraError('Rootless Podman with delegated cgroup v2 and seccomp is required')
        command('image', 'exists', image)
        self.image = image
        self.state_dir = state_dir

    def containers(self):
        return command('ps', '--all', '--filter', f'label={LABEL}', '--format', '{{.Names}}').decode().splitlines()

    def cleanup(self, name):
        try:
            if not name.startswith('zhike-lab-'):
                raise CleanupError('Unexpected container name')
            command('rm', '--force', '--ignore', '--time', '0', name)
            if name in self.containers():
                raise CleanupError('Container remains after cleanup')
        except InfraError as exc:
            raise CleanupError('Could not verify container cleanup') from exc

    def recover(self):
        for name in self.containers():
            self.cleanup(name)
        for directory in self.state_dir.glob('job-*'):
            if directory.is_dir() and not directory.is_symlink():
                executable = directory / 'program'
                executable.unlink(missing_ok=True)
                directory.rmdir()

    def run(self, name, *, options, entry, arguments, stdin, wall, cpu, memory, tmp, pids, stdout_limit):
        flags = [
            'create', '--name', name, '--label', LABEL, '--pull=never',
            '--network=none', '--pid=private', '--ipc=private', '--uts=private',
            '--cgroupns=private', '--cgroups=enabled', '--read-only', '--read-only-tmpfs=false',
            '--security-opt', 'no-new-privileges', '--cap-drop=all', '--userns=keep-id:uid=65532,gid=65532',
            '--user', '65532:65532', '--pids-limit', str(pids), '--cpus', '0.75',
            '--memory', f'{memory}m', '--memory-swap', f'{memory}m', '--shm-size', '1m',
            '--ulimit', f'cpu={cpu}:{cpu + 1}', '--ulimit', 'nofile=32:32',
            '--ulimit', 'fsize=16777216:16777216', '--ulimit', 'core=0:0',
            '--tmpfs', f'/work:rw,noexec,nosuid,nodev,mode=1777,size={tmp}m',
            '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,mode=1777,size=8m',
            '--workdir', '/work', '--env', 'LANG=C', '--http-proxy=false',
            '--log-driver=none', '--interactive', *options,
            '--entrypoint', entry, self.image, *arguments,
        ]
        try:
            command(*flags)
            started = time.monotonic()
            code, out, err, cutoff = bounded_process(
                [PODMAN, 'start', '--attach', '--interactive', name], stdin, wall, stdout_limit)
            elapsed = round((time.monotonic() - started) * 1000)
            if cutoff:
                return cutoff, out, err, elapsed
            if code in (125, 126, 127):
                raise InfraError('The sandbox runtime failed')
            if code != 0:
                state = json.loads(command('inspect', '--format', '{{json .State}}', name))
                if state.get('OOMKilled') is True:
                    return 'MLE', out, err, elapsed
                if code == 128 + signal.SIGXCPU:
                    return 'TLE', out, err, elapsed
                if code == 137:
                    raise InfraError('Sandbox was killed for an unknown reason')
                return 'RE', out, err, elapsed
            return 'OK', out, err, elapsed
        except subprocess.SubprocessError as exc:
            raise CleanupError('Podman client did not stop safely') from exc
        finally:
            self.cleanup(name)

    def execute(self, token, job, cancelled, running):
        deadline = time.monotonic() + 60

        def time_budget(limit):
            remaining = deadline - time.monotonic()
            if remaining < limit:
                raise InfraError('Whole-job resource window exhausted')
            return limit

        if cancelled():
            return terminal('CANCELLED')
        # Only the fixed compiler output leaves its container. No writable host mount.
        status, binary, stderr, _ = self.run(f'zhike-lab-{token}-compile', options=[], entry='/bin/sh',
            arguments=['-c', '/usr/bin/gcc -std=c17 -O0 -pedantic-errors -x c - -o /work/program && exec /bin/cat /work/program'],
            stdin=job['sourceCode'].encode(), wall=time_budget(20), cpu=10, memory=320, tmp=56, pids=32,
            stdout_limit=BINARY_LIMIT)
        if status != 'OK':
            if status in ('TLE', 'MLE'):
                return terminal('INFRA_FAILED')
            return terminal('COMPLETED', verdict='OLE' if status == 'OLE' else 'CE',
                            message=stderr.decode(errors='replace')[:8192])
        if not binary.startswith(b'\x7fELF'):
            raise InfraError('Compiler did not return an executable')
        running()
        results = []
        with tempfile.TemporaryDirectory(prefix='job-', dir=self.state_dir) as directory:
            executable = Path(directory, 'program')
            executable.write_bytes(binary)
            executable.chmod(0o500)
            for index, case in enumerate(job['caseInputs']):
                if cancelled():
                    return terminal('CANCELLED')
                # Each stage has its own wall budget after container creation.
                status, out, err, elapsed = self.run(f'zhike-lab-{token}-case-{index}',
                    options=['--volume', f'{executable}:/program:ro,Z'],
                    entry='/program', arguments=[], stdin=case['stdin'].encode(),
                    wall=time_budget(job['timeLimitMs'] / 1000), cpu=2,
                    memory=job['memoryLimitMiB'], tmp=min(24, job['memoryLimitMiB'] // 2),
                    pids=16, stdout_limit=OUTPUT_LIMIT)
                results.append({'caseId': case['caseId'], 'outcome': status, 'stdout': out.decode(errors='replace'),
                                'stderr': err.decode(errors='replace'), 'runTimeMs': elapsed, 'peakMemoryKiB': None})
        return terminal('COMPLETED', cases=results)


def terminal(status, *, verdict=None, message=None, cases=None):
    return {'status': status, 'compileVerdict': verdict, 'compileMessage': message, 'cases': cases or []}


def bounded_process(argv, data, timeout, out_limit):
    """Drain stdout and stderr incrementally, then reap the client before container cleanup."""
    start = time.monotonic()
    process = subprocess.Popen(argv, start_new_session=True, stdin=subprocess.PIPE,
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
            while selector.get_map() and cutoff is None:
                remaining = timeout - (time.monotonic() - start)
                if remaining <= 0:
                    cutoff = 'TLE'
                    break
                for key, event in selector.select(remaining):
                    stream = key.fileobj
                    if event == selectors.EVENT_WRITE:
                        try:
                            pending = pending[os.write(stream.fileno(), pending[:8192]):]
                        except OSError as exc:
                            if exc.errno != errno.EPIPE:
                                raise
                            pending = pending[:0]
                        if not pending:
                            selector.unregister(stream)
                            stream.close()
                        continue
                    chunk = os.read(stream.fileno(), 8192)
                    if not chunk:
                        selector.unregister(stream)
                        continue
                    sink, limit = (out, out_limit) if stream is process.stdout else (err, OUTPUT_LIMIT)
                    available = limit - len(sink)
                    sink.extend(chunk[:available])
                    if len(chunk) > available:
                        cutoff = 'OLE'
                        break
        if cutoff is None:
            try:
                process.wait(max(0.001, timeout - (time.monotonic() - start)))
            except subprocess.TimeoutExpired:
                cutoff = 'TLE'
    finally:
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait(timeout=5)
        for stream in (process.stdin, process.stdout, process.stderr):
            stream.close()
    return process.returncode, bytes(out), bytes(err), cutoff
