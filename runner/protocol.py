"""Runner HTTP limits and job validation."""
import json
import re

MAX_BODY = 4 * 1024 * 1024
OUTPUT_LIMIT = 64 * 1024
COMPILE_DIAGNOSTIC_LIMIT = 8192
ACTIVE = ('QUEUED', 'COMPILING', 'RUNNING')
ROUTE = re.compile(r'/internal/jobs/([a-f0-9]{64})(/cancel)?')
DECIMAL_ID = re.compile(r'[1-9][0-9]{0,18}')


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode()


def diagnostic(raw, limit):
    encoded = raw.decode('utf-8', errors='replace').encode('utf-8')
    # The input to this decode is valid except for a possible split final character.
    return encoded[:limit].decode('utf-8', errors='ignore')


def case_result(case_id, outcome, stdout, stderr, elapsed, peak):
    if outcome == 'OK':
        try:
            output = stdout.decode('utf-8')
        except UnicodeDecodeError:
            outcome = 'RE'
            output = ''
            stderr = b'Program stdout must be valid UTF-8.\n' + stderr
    else:
        output = diagnostic(stdout, OUTPUT_LIMIT)
    return {'caseId': case_id, 'outcome': outcome, 'stdout': output,
            'stderr': diagnostic(stderr, OUTPUT_LIMIT), 'runTimeMs': elapsed, 'peakMemoryKiB': peak}


def validate(value):
    if not isinstance(value, dict) or set(value) != {
        'jobId', 'attemptGeneration', 'language', 'templateVersion', 'sourceCode',
        'limitProfile', 'timeLimitMs', 'memoryLimitMiB', 'caseInputs',
    }:
        raise ValueError('Invalid job structure')

    def number(key, minimum, maximum):
        return type(value[key]) is int and minimum <= value[key] <= maximum

    def identifier(candidate):
        return isinstance(candidate, str) and DECIMAL_ID.fullmatch(candidate)

    if (not identifier(value['jobId']) or not number('attemptGeneration', 1, 3)
            or value['language'] != 'c' or value['templateVersion'] != 'c17-v1'
            or value['limitProfile'] != 'LAB_V1' or not number('timeLimitMs', 50, 5000)
            or not number('memoryLimitMiB', 16, 128)):
        raise ValueError('Invalid job profile')
    source = value['sourceCode']
    if not isinstance(source, str) or not source.strip() or len(source.encode()) > 64 * 1024 or '\0' in source:
        raise ValueError('Invalid source code')

    cases = value['caseInputs']
    if not isinstance(cases, list) or not 1 <= len(cases) <= 10:
        raise ValueError('Invalid case count')
    seen, total = set(), 0
    for case in cases:
        if not isinstance(case, dict) or set(case) != {'caseId', 'stdin'}:
            raise ValueError('Invalid case structure')
        case_id, stdin = case['caseId'], case['stdin']
        if not identifier(case_id) or case_id in seen or not isinstance(stdin, str):
            raise ValueError('Invalid case identity or input')
        length = len(stdin.encode())
        if length > 128 * 1024:
            raise ValueError('Case input exceeds its limit')
        seen.add(case_id)
        total += length
    if total > 512 * 1024:
        raise ValueError('Case inputs exceed total size')
    return value
