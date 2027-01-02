"""Fixed C17 compile/run boundary for the dedicated Linux service."""
import json
import math
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile
import time

from cgroup import (
    Accounting, AccountingError, CPU_PERIOD_USEC, CPU_QUOTA_USEC, SLICE,
    cgroup_path, dedicated_slice, require_empty, verify_controls,
)
from streams import OUTPUT_LIMIT, bounded_process

PODMAN = '/usr/bin/podman'
LABEL = 'org.courseplatform.judge=lab-v1'
BINARY_LIMIT = 16 * 1024 * 1024
DIGEST = re.compile(r'[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}')
APPROVAL_PROFILE = 'LAB_V1_CGROUP_ACCOUNTING'
CONTAINER_NAME = re.compile(r'zhike-lab-(?:preflight|[a-f0-9]{64}-(?:compile|case-[0-9]+))')
PODMAN_ENV_KEYS = {'HOME', 'USER', 'LOGNAME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS'}
# Exit codes reported by Podman on Linux, also exercised by offline tests on Windows.
CPU_SIGNAL_EXIT = 152
KILL_SIGNAL_EXIT = 137


class InfraError(Exception):
    """Execution was inconclusive."""


class CleanupError(InfraError):
    """Admission must stop until remaining containers can be reconciled."""


def require_approval(image, approval):
    path = Path(approval)
    try:
        if not path.is_absolute() or '..' in path.parts:
            raise InfraError('Isolation approval must use an absolute path')
        for candidate in (path.parent, *path.parent.parents):
            status = candidate.lstat()
            if status.st_uid != 0 or status.st_mode & 0o022 or not stat.S_ISDIR(status.st_mode):
                raise InfraError('Isolation approval must be stored below root-owned directories')
        metadata = path.lstat()
        if metadata.st_uid != 0 or metadata.st_mode & 0o022 or not stat.S_ISREG(metadata.st_mode):
            raise InfraError('Isolation approval must be a root-owned regular file')
        if metadata.st_size > 4096:
            raise InfraError('Invalid isolation approval')
        if json.loads(path.read_text(encoding='utf-8')) != {'image': image, 'profile': APPROVAL_PROFILE}:
            raise InfraError('Isolation approval must match the image and resource profile')
    except (OSError, ValueError):
        raise InfraError('Cannot validate the isolation approval') from None


class Sandbox:
    def __init__(self, image, state_dir, approval):
        if not DIGEST.fullmatch(image) or os.getuid() == 0:
            raise InfraError('A verified image digest and a dedicated non-root account are required')
        require_approval(image, approval)
        self.env = {key: os.environ[key] for key in PODMAN_ENV_KEYS if key in os.environ}
        self.env.update(PATH='/usr/sbin:/usr/bin:/sbin:/bin', LANG='C')
        host = json.loads(self.command('info', '--format', 'json'))['host']
        if (host.get('cgroupVersion') != 'v2' or host.get('cgroupManager') != 'systemd'
                or host.get('security', {}).get('rootless') is not True
                or host.get('security', {}).get('seccompEnabled') is not True
                or not {'cpu', 'memory', 'pids'}.issubset(host.get('cgroupControllers', []))):
            raise InfraError('Rootless Podman with delegated cgroup v2 and seccomp is required')
        self.command('image', 'exists', image)
        self.image = image
        self.state_dir = state_dir
        self.payload = dedicated_slice()

    def command(self, *args, timeout=8):
        try:
            return subprocess.run([PODMAN, '--remote=false', *args], env=self.env,
                                  capture_output=True, check=True, timeout=timeout).stdout
        except (OSError, subprocess.SubprocessError):
            raise InfraError('Podman control command failed') from None

    def containers(self):
        return self.command('ps', '--all', '--filter', f'label={LABEL}', '--format', '{{.Names}}').decode().splitlines()

    def cleanup(self, name):
        try:
            if not CONTAINER_NAME.fullmatch(name):
                raise CleanupError('Unexpected container name')
            self.command('rm', '--force', '--ignore', '--time', '0', name)
            if name in self.containers():
                raise CleanupError('Container remains after cleanup')
        except InfraError as exc:
            raise CleanupError('Could not verify container cleanup') from exc

    def recover(self):
        for name in self.containers():
            self.cleanup(name)
        require_empty(self.payload)
        for directory in self.state_dir.glob('job-*'):
            if directory.is_symlink() or not directory.is_dir():
                raise CleanupError('Unexpected judge workspace')
            executable = directory / 'program'
            executable.unlink(missing_ok=True)
            directory.rmdir()

    def _prepare(self, name, options, entry, arguments, memory, tmp, pids, wall, cutoff_at):
        self.command(
            'create', '--name', name, '--label', LABEL, '--pull=never',
            '--network=none', '--pid=private', '--ipc=private', '--uts=private',
            '--cgroupns=private', '--cgroups=no-conmon', f'--cgroup-parent={SLICE}',
            '--read-only', '--read-only-tmpfs=false', '--image-volume=ignore',
            '--systemd=false', '--no-healthcheck', '--restart=no',
            '--security-opt', 'no-new-privileges', '--cap-drop=all', '--userns=keep-id:uid=65532,gid=65532',
            '--user', '65532:65532', '--pids-limit', str(pids),
            '--cpu-period', str(CPU_PERIOD_USEC), '--cpu-quota', str(CPU_QUOTA_USEC),
            '--memory', f'{memory}m', '--memory-swap', f'{memory}m', '--shm-size', '1m',
            '--ulimit', 'nofile=32:32',
            '--ulimit', 'fsize=16777216:16777216', '--ulimit', 'core=0:0',
            '--tmpfs', f'/work:rw,noexec,nosuid,nodev,mode=1777,size={tmp}m',
            '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,mode=1777,size=8m',
            '--workdir', '/work', '--env', 'LANG=C', '--http-proxy=false',
            '--log-driver=none', '--interactive', '--timeout', str(math.ceil(wall) + 1),
            *options,
            '--entrypoint', entry, self.image, *arguments,
            timeout=seconds_left(cutoff_at),
        )
        # Initialization creates the waiting process and its cgroup.
        # "start" is the first point the container entry point is invoked.
        self.command('init', name, timeout=seconds_left(cutoff_at))
        state = json.loads(self.command('inspect', '--format', '{{json .State}}', name,
                                        timeout=seconds_left(cutoff_at)))
        pid = state.get('Pid')
        monitor = state.get('ConmonPid')
        if type(pid) is not int or pid <= 1 or type(monitor) is not int or monitor <= 1:
            raise AccountingError('Could not identify the initialized payload and monitor')
        leaf = cgroup_path(Path(f'/proc/{pid}/cgroup'))
        control = cgroup_path(Path(f'/proc/{monitor}/cgroup'))
        if control == self.payload or self.payload in control.parents:
            raise AccountingError('Judge control process entered the payload slice')
        verify_controls(self.payload, leaf, memory, pids)

    def _clean_stage(self, name):
        self.cleanup(name)
        try:
            require_empty(self.payload)
        except AccountingError:
            raise CleanupError('Could not verify empty judge payload slice after removal') from None

    def preflight(self):
        """Inspect a fixed inert container without starting it."""
        name = 'zhike-lab-preflight'
        with Accounting(self.payload):
            try:
                self._prepare(name, [], '/bin/true', [], 16, 8, 16, 1, time.monotonic() + 30)
            finally:
                self._clean_stage(name)

    def run(self, name, *, options, entry, arguments, stdin, wall, deadline,
            cpu, memory, tmp, pids, stdout_limit, cancelled):
        with Accounting(self.payload) as usage:
            try:
                self._prepare(name, options, entry, arguments, memory, tmp, pids, wall, deadline - wall)
                started = time.monotonic()
                if started + wall > deadline:
                    raise InfraError('Whole-job resource window exhausted')
                if cancelled():
                    return 'CANCELLED', b'', b'', 0, 0
                code, out, err, cutoff = bounded_process(
                    [PODMAN, '--remote=false', 'start', '--attach', '--interactive', name],
                    self.env, stdin, wall, stdout_limit,
                    lambda: stop_reason(usage, cpu, cancelled),
                )
                elapsed = round((time.monotonic() - started) * 1000)
            except subprocess.SubprocessError:
                raise CleanupError('Podman client did not stop safely') from None
            finally:
                self._clean_stage(name)
            outcome = classify_stage(code, cutoff, usage, cpu)
            return outcome, out, err, elapsed, usage.peak_kib()

    def execute(self, token, job, cancelled, running):
        deadline = time.monotonic() + 60

        if cancelled():
            return terminal('CANCELLED')
        # Only the fixed compiler output leaves its container. No writable host mount.
        status, binary, stderr, _, _ = self.run(f'zhike-lab-{token}-compile', options=[], entry='/bin/sh',
            arguments=['-c', '/usr/bin/gcc -std=c17 -O0 -pedantic-errors -x c - -o /work/program && exec /bin/cat /work/program'],
            stdin=job['sourceCode'].encode(), wall=20, deadline=deadline, cpu=10, memory=320, tmp=56, pids=32,
            stdout_limit=BINARY_LIMIT, cancelled=cancelled)
        if status == 'CANCELLED':
            return terminal('CANCELLED')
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
                status, out, err, elapsed, peak = self.run(f'zhike-lab-{token}-case-{index}',
                    options=['--volume', f'{executable}:/program:ro,Z'],
                    entry='/program', arguments=[], stdin=case['stdin'].encode(),
                    wall=job['timeLimitMs'] / 1000, deadline=deadline, cpu=2,
                    memory=job['memoryLimitMiB'], tmp=min(24, job['memoryLimitMiB'] // 2),
                    pids=16, stdout_limit=OUTPUT_LIMIT, cancelled=cancelled)
                if status == 'CANCELLED':
                    return terminal('CANCELLED')
                results.append({'caseId': case['caseId'], 'outcome': status, 'stdout': out.decode(errors='replace'),
                                'stderr': err.decode(errors='replace'), 'runTimeMs': elapsed, 'peakMemoryKiB': peak})
        return terminal('COMPLETED', cases=results)


def stop_reason(usage, cpu_seconds, cancelled):
    if cancelled():
        return 'CANCELLED'
    return 'TLE' if usage.cpu_usec() >= cpu_seconds * 1_000_000 else None


def seconds_left(deadline):
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise InfraError('Whole-job resource window exhausted')
    return min(8, remaining)


def classify_stage(code, cutoff, usage, cpu_seconds):
    if cutoff == 'CANCELLED':
        return cutoff
    if usage.ooms() > 0 and usage.oom_kills() > 0:
        return 'MLE'
    if cutoff:
        return cutoff
    if type(code) is not int or not 0 <= code <= 255 or code in (125, 126, 127):
        raise InfraError('The sandbox runtime failed')
    if usage.cpu_usec() >= cpu_seconds * 1_000_000 or code == CPU_SIGNAL_EXIT:
        return 'TLE'
    if code == KILL_SIGNAL_EXIT:
        raise InfraError('Sandbox was killed for an unknown reason')
    return 'OK' if code == 0 else 'RE'


def terminal(status, *, verdict=None, message=None, cases=None):
    return {'status': status, 'compileVerdict': verdict, 'compileMessage': message, 'cases': cases or []}
