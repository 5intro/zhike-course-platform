from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import Mock, patch

from cgroup import Accounting, AccountingError, cgroup_path, verify_controls
from sandbox import CleanupError, InfraError, KILL_SIGNAL_EXIT, Sandbox, classify_stage, stop_reason
from worker import Worker


class CgroupFixtureTest(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.TemporaryDirectory()
        self.addCleanup(self.workspace.cleanup)
        self.root = Path(self.workspace.name)
        self.payload = self.root / 'payload.slice'
        self.payload.mkdir()
        self.write(self.payload, 'cpu.stat', 'usage_usec 100\nuser_usec 60\n')
        self.write(self.payload, 'memory.events', 'oom_kill 0\noom 0\n')
        self.write(self.payload, 'memory.peak', '0\n')
        self.write(self.payload, 'cgroup.events', 'populated 0\nfrozen 0\n')

    def write(self, directory, name, data):
        (directory / name).write_text(data, encoding='ascii')

    def test_reads_distinct_cpu_and_memory_counters(self):
        with Accounting(self.payload) as observed:
            self.write(self.payload, 'cpu.stat', 'usage_usec 2000123\nuser_usec 1500000\n')
            self.write(self.payload, 'memory.peak', '3073\n')
            self.assertEqual(observed.cpu_usec(), 2_000_023)
            self.assertEqual(observed.peak_kib(), 4)
            self.assertEqual(stop_reason(observed, 2, lambda: False), 'TLE')
            self.assertEqual(classify_stage(0, None, observed, 2), 'TLE')

    def test_fails_closed_if_counters_are_invalid_or_slice_has_work(self):
        self.write(self.payload, 'cgroup.events', 'populated 1\n')
        with self.assertRaises(AccountingError):
            with Accounting(self.payload):
                self.fail('a populated accounting slice should not be reused')
        self.write(self.payload, 'cgroup.events', 'populated 0\n')
        with Accounting(self.payload) as observed:
            self.write(self.payload, 'cpu.stat', 'usage_usec 99\n')
            with self.assertRaises(AccountingError):
                observed.cpu_usec()
            self.write(self.payload, 'memory.peak', 'unavailable\n')
            with self.assertRaises(AccountingError):
                observed.peak_kib()

    def test_verifies_realized_limits_and_cgroup_scope(self):
        leaf = self.payload / 'libpod-fixture.scope'
        leaf.mkdir()
        self.write(leaf, 'cpu.max', '75000 100000\n')
        self.write(leaf, 'memory.max', str(64 * 1024 * 1024))
        self.write(leaf, 'memory.swap.max', '0\n')
        self.write(leaf, 'pids.max', '16\n')
        verify_controls(self.payload, leaf, 64, 16)
        with self.assertRaises(AccountingError):
            verify_controls(self.payload, self.root / 'another.scope', 64, 16)
        self.write(leaf, 'pids.max', 'max\n')
        with self.assertRaises(AccountingError):
            verify_controls(self.payload, leaf, 64, 16)

    def test_cgroup_path_stays_inside_expected_filesystem(self):
        proc = self.root / 'proc-fixture'
        proc.write_text('0::/payload.slice/libpod-fixture.scope\n', encoding='ascii')
        self.assertEqual(cgroup_path(proc, self.root), self.payload / 'libpod-fixture.scope')
        proc.write_text('0::/../different\n', encoding='ascii')
        with self.assertRaises(AccountingError):
            cgroup_path(proc, self.root)

    def test_oom_requires_payload_evidence(self):
        with Accounting(self.payload) as observed:
            with self.assertRaises(InfraError):
                classify_stage(KILL_SIGNAL_EXIT, None, observed, 2)
            self.write(self.payload, 'memory.events', 'oom_kill 1\noom 1\n')
            self.assertEqual(classify_stage(KILL_SIGNAL_EXIT, None, observed, 2), 'MLE')

    @patch('sandbox.bounded_process')
    def test_missing_controls_never_starts_the_entrypoint(self, starts_container):
        sandbox = Sandbox.__new__(Sandbox)
        sandbox.payload = self.payload
        sandbox._prepare = Mock(side_effect=AccountingError('fixture lost controls'))
        sandbox.cleanup = Mock()
        with self.assertRaises(AccountingError):
            sandbox.run('fixture', options=[], entry='/bin/true', arguments=[], stdin=b'',
                        wall=1, deadline=time.monotonic() + 20, cpu=2, memory=64,
                        tmp=8, pids=16, stdout_limit=8, cancelled=lambda: False)
        starts_container.assert_not_called()
        sandbox.cleanup.assert_called_once_with('fixture')

    def test_cleanup_requires_confirmed_empty_slice(self):
        sandbox = Sandbox.__new__(Sandbox)
        sandbox.payload = self.payload
        sandbox.cleanup = Mock()
        self.write(self.payload, 'cgroup.events', 'populated 1\n')
        with self.assertRaises(CleanupError):
            sandbox._clean_stage('fixture')
        sandbox.cleanup.assert_called_once_with('fixture')


class WorkerFixtureTest(unittest.TestCase):
    def test_accounting_loss_keeps_current_generation_fenced(self):
        store = Mock()
        store.claim.return_value = ('fixture', {})
        sandbox = Mock()
        sandbox.execute.side_effect = AccountingError('fixture lost counter')
        worker = Worker(store, sandbox)
        worker.ready = Mock(return_value=True)
        with self.assertLogs(level='ERROR'):
            worker.run()
        self.assertTrue(worker.failed.is_set())
        store.complete.assert_not_called()
