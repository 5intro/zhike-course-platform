import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import unittest

from protocol import COMPILE_DIAGNOSTIC_LIMIT, OUTPUT_LIMIT, case_result, diagnostic, encode, validate
from sandbox import terminal
from store import Store


def job(identifier='1', generation=1):
    return {
        'jobId': identifier, 'attemptGeneration': generation, 'language': 'c',
        'templateVersion': 'c17-v1', 'sourceCode': 'int main(void) { return 0; }',
        'limitProfile': 'LAB_V1', 'timeLimitMs': 1000, 'memoryLimitMiB': 64,
        'caseInputs': [{'caseId': '1', 'stdin': '输入\n'}],
    }


class ProtocolTest(unittest.TestCase):
    def test_rejects_unexpected_fields_and_boolean_limits(self):
        with self.assertRaises(ValueError):
            validate(dict(job(), command='compile'))
        with self.assertRaises(ValueError):
            validate(dict(job(), timeLimitMs=True))

    def test_rejects_repeated_ids_and_excessive_utf8_input(self):
        with self.assertRaises(ValueError):
            validate(dict(job(), caseInputs=job()['caseInputs'] * 2))
        with self.assertRaises(ValueError):
            validate(dict(job(), caseInputs=[{'caseId': '1', 'stdin': '字' * 44000}]))

    def test_valid_contract(self):
        self.assertEqual(validate(job())['memoryLimitMiB'], 64)


class OutputProtocolTest(unittest.TestCase):
    def test_maximum_invalid_stdout_is_run_error_not_replacement_text(self):
        case = case_result('1', 'OK', b'\xff' * OUTPUT_LIMIT, b'\xfe' * OUTPUT_LIMIT, 27, 200)
        self.assertEqual(case['outcome'], 'RE')
        self.assertEqual(case['stdout'], '')
        self.assertTrue(case['stderr'].startswith('Program stdout must be valid UTF-8.'))
        self.assertLessEqual(len(case['stderr'].encode()), OUTPUT_LIMIT)
        self.assertLessEqual(len(encode(case)), OUTPUT_LIMIT + 256)

    def test_valid_utf8_at_byte_limit_is_left_unchanged_for_matching(self):
        raw = b'a' * (OUTPUT_LIMIT - 3) + '\ufffd'.encode()
        case = case_result('1', 'OK', raw, b'', 27, 200)
        self.assertEqual(case['outcome'], 'OK')
        self.assertEqual(case['stdout'].encode(), raw)

    def test_existing_outcome_survives_malformed_diagnostics(self):
        case = case_result('1', 'OLE', b'\x80' * OUTPUT_LIMIT, b'', 700, 300)
        self.assertEqual(case['outcome'], 'OLE')
        self.assertLessEqual(len(case['stdout'].encode()), OUTPUT_LIMIT)
        self.assertLessEqual(len(diagnostic(b'\xfe' * OUTPUT_LIMIT, COMPILE_DIAGNOSTIC_LIMIT).encode()),
                             COMPILE_DIAGNOSTIC_LIMIT)


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name)
        self.store = Store(self.path)

    def test_response_loss_does_not_create_new_job(self):
        status, result = self.store.admit(job(), lambda: True)
        self.assertEqual(status, 202)
        self.assertEqual(self.store.admit(job(), lambda: False), (200, result))
        self.assertEqual(self.store.admit(dict(job(), sourceCode='int k;'), lambda: True)[0], 409)

    def test_concurrent_admission_is_serialized(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            statuses = sorted(pool.map(lambda n: self.store.admit(job(str(n)), lambda: True)[0], range(1, 5)))
        self.assertEqual(statuses, [202, 429, 429, 429])

    def test_restart_only_releases_claim_after_reconciliation(self):
        _, accepted = self.store.admit(job(), lambda: True)
        token, _ = self.store.claim()
        self.assertEqual(token, accepted['token'])
        second = Store(self.path)
        self.assertEqual(second.lookup(token)['status'], 'COMPILING')
        self.assertEqual(second.admit(job(generation=2), lambda: True)[0], 429)
        second.recover()
        self.assertEqual(second.lookup(token), terminal('INFRA_FAILED'))
        self.assertEqual(second.admit(job(generation=2), lambda: True)[0], 202)

    def test_cancel_keeps_the_slot_until_terminal_completion(self):
        _, accepted = self.store.admit(job(), lambda: True)
        token, _ = self.store.claim()
        self.assertTrue(self.store.cancel(token))
        self.assertTrue(self.store.cancelled(token))
        self.assertEqual(self.store.admit(job('2'), lambda: True)[0], 429)
        self.store.complete(accepted['token'], terminal('CANCELLED'))
        self.assertEqual(self.store.admit(job('2'), lambda: True)[0], 202)
