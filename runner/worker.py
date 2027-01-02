"""Single worker, resource admission and cleanup fencing."""
import logging
from pathlib import Path
import shutil
import threading
import time

from cgroup import AccountingError
from sandbox import CleanupError, InfraError, terminal


class Worker:
    def __init__(self, store, sandbox):
        self.store = store
        self.sandbox = sandbox
        self.failed = threading.Event()
        self.resource_lock = threading.Lock()
        self.memory_paused = True

    def ready(self):
        with self.resource_lock:
            if self.failed.is_set():
                return False
            try:
                lines = Path('/proc/meminfo').read_text(encoding='ascii').splitlines()
                free = next(int(line.split()[1]) for line in lines if line.startswith('MemAvailable:'))
                self.memory_paused = free < (512 if self.memory_paused else 384) * 1024
                usage = shutil.disk_usage(self.sandbox.state_dir)
                return not self.memory_paused and usage.free >= max(2 * 1024 ** 3, usage.total // 10)
            except (OSError, ValueError, StopIteration):
                return False

    def run(self):
        while not self.failed.is_set():
            try:
                item = self.store.claim() if self.ready() else None
                if item is None:
                    time.sleep(0.5)
                    continue
                token, job = item
                try:
                    result = self.sandbox.execute(token, job, lambda: self.store.cancelled(token),
                                                  lambda: self.store.running(token))
                except CleanupError:
                    # Recovery on restart must prove cleanup before the generation can advance.
                    self.failed.set()
                    logging.error('Judge stopped accepting jobs because cleanup could not be verified')
                    return
                except AccountingError:
                    # Return no grade and do not release the generation for retry
                    # until startup checks prove the runtime is ready again.
                    self.failed.set()
                    logging.error('Judge stopped accepting jobs due to missing resource accounting')
                    return
                except InfraError:
                    result = terminal('INFRA_FAILED')
                self.store.complete(token, result)
            except Exception:
                # Unexpected failures must close admission and leave the current
                # generation fenced for startup reconciliation.
                self.failed.set()
                logging.error('Judge stopped accepting jobs because execution or state storage failed')
