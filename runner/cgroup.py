"""Host-side cgroup v2 evidence for one sandbox stage."""

import os
from pathlib import Path, PurePosixPath

CGROUP_ROOT = Path('/sys/fs/cgroup')
SLICE = 'zhikejudge.slice'
CPU_PERIOD_USEC = 100_000
CPU_QUOTA_USEC = 75_000
MIB = 1024 * 1024


class AccountingError(Exception):
    """The expected cgroup or accounting controls could not be verified."""


def read_text(directory, name):
    try:
        return (directory / name).read_text(encoding='ascii').strip()
    except (OSError, ValueError):
        raise AccountingError(f'Cannot read cgroup {name}') from None


def number(value):
    if not value.isascii() or not value.isdecimal() or len(value) > 20:
        raise AccountingError('Invalid cgroup counter')
    return int(value)


def counter(directory, name, key):
    matches = [parts[1] for line in read_text(directory, name).splitlines()
               if len(parts := line.split()) == 2 and parts[0] == key]
    if len(matches) != 1:
        raise AccountingError(f'Missing or ambiguous cgroup {key}')
    return number(matches[0])


def cgroup_path(proc_entry, root=CGROUP_ROOT):
    try:
        lines = proc_entry.read_text(encoding='ascii').splitlines()
    except (OSError, ValueError):
        raise AccountingError('Cannot read process cgroup') from None
    paths = [line[3:] for line in lines if line.startswith('0::')]
    if len(paths) != 1:
        raise AccountingError('Unsupported process cgroup hierarchy')
    value = paths[0]
    parsed = PurePosixPath(value)
    if not parsed.is_absolute() or parsed.anchor != '/' or '..' in parsed.parts or value == '/':
        raise AccountingError('Unexpected process cgroup location')
    if any('\\' in part or ':' in part for part in parsed.parts[1:]):
        raise AccountingError('Unexpected process cgroup component')
    return root.joinpath(*parsed.parts[1:])


def dedicated_slice(root=CGROUP_ROOT):
    directory = cgroup_path(Path('/proc/self/cgroup'), root)
    # In a user service, locate its systemd user manager. Its sibling
    # payload slice must exclude both this Python process and Podman.
    user_manager = f'user@{os.getuid()}.service'
    manager = next((path for path in directory.parents if path.name == user_manager), None)
    if manager is None:
        raise AccountingError('Judge must run under its dedicated systemd user manager')
    return manager / SLICE


def require_empty(directory):
    if counter(directory, 'cgroup.events', 'populated') != 0:
        raise AccountingError('Judge payload cgroup is not empty')


def verify_controls(parent, leaf, memory_mib, pids):
    if leaf == parent or parent not in leaf.parents:
        raise AccountingError('Payload was not placed in the judge-only slice')
    quota = read_text(leaf, 'cpu.max').split()
    if len(quota) != 2 or (number(quota[0]), number(quota[1])) != (CPU_QUOTA_USEC, CPU_PERIOD_USEC):
        raise AccountingError('Payload CPU quota differs from the approved profile')
    if (number(read_text(leaf, 'memory.max')) != memory_mib * MIB
            or number(read_text(leaf, 'memory.swap.max')) != 0
            or number(read_text(leaf, 'pids.max')) != pids):
        raise AccountingError('Payload memory, swap, or process limit differs from the approved profile')


class Accounting:
    """Retains the kernel peak reset on the same file description for one stage."""

    def __init__(self, directory):
        self.directory = directory
        self.peak_file = None

    def __enter__(self):
        require_empty(self.directory)
        self.initial_cpu_usec = counter(self.directory, 'cpu.stat', 'usage_usec')
        self.initial_oom_kills = counter(self.directory, 'memory.events', 'oom_kill')
        self.initial_ooms = counter(self.directory, 'memory.events', 'oom')
        try:
            self.peak_file = (self.directory / 'memory.peak').open('r+b', buffering=0)
            self.peak_file.write(b'0')
            self.peak_kib()
            return self
        except (OSError, AccountingError):
            self.__exit__(None, None, None)
            raise AccountingError('Cannot reset and read this kernel memory peak counter') from None

    def __exit__(self, *_):
        if self.peak_file:
            self.peak_file.close()
            self.peak_file = None

    def cpu_usec(self):
        return self._delta('cpu.stat', 'usage_usec', self.initial_cpu_usec)

    def oom_kills(self):
        return self._delta('memory.events', 'oom_kill', self.initial_oom_kills)

    def ooms(self):
        return self._delta('memory.events', 'oom', self.initial_ooms)

    def _delta(self, name, key, baseline):
        current = counter(self.directory, name, key)
        if current < baseline:
            raise AccountingError(f'Non-monotonic cgroup {key}')
        return current - baseline

    def peak_kib(self):
        try:
            self.peak_file.seek(0)
            value = self.peak_file.read(32).decode('ascii').strip()
        except (OSError, ValueError):
            raise AccountingError('Cannot read the measured cgroup memory peak') from None
        return (number(value) + 1023) // 1024
