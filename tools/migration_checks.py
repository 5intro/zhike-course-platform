"""Static checks for our Flyway files with simple, unquoted table names.

This is not a SQL parser. Validate the full history in PostgreSQL as well.
"""
from pathlib import Path
import re


BASELINE = 'V1__identity_and_teaching.sql'
VERSION = re.compile(r'V(\d+(?:[._]\d+)*)__.+\.sql')
# Ignore comments and literal text before looking for DDL and foreign keys.
NON_CODE = re.compile(r"--[^\n]*|/\*.*?\*/|'(?:''|[^'])*'", re.S)
TABLE = re.compile(r'\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(\w+)', re.I)
REFERENCE = re.compile(r'\bREFERENCES\s+(?:public\.)?(\w+)', re.I)
CASCADE = re.compile(r'\bON\s+DELETE\s+CASCADE\b', re.I)


def migration_version(filename: str) -> tuple[int, ...]:
    match = VERSION.fullmatch(filename)
    if not match:
        raise ValueError(f'Invalid versioned migration name: {filename}')
    parts = [int(n) for n in re.split(r'[._]', match[1])]
    while len(parts) > 1 and parts[-1] == 0:
        parts.pop()
    return tuple(parts)


def check_migrations(folder: Path) -> tuple[int, int]:
    paths = sorted(folder.rglob('*.sql'))
    if folder / BASELINE not in paths:
        raise ValueError(f'Missing baseline: {BASELINE}')
    versions = {}
    for path in paths:
        version = migration_version(path.name)
        if version in versions:
            raise ValueError(f'Duplicate Flyway version: {versions[version].name} and {path.name}')
        versions[version] = path

    tables: set[str] = set()
    for version, path in sorted(versions.items()):
        if version < (1,):
            raise ValueError(f'{path.name}: migration precedes the V1 baseline')
        sql = NON_CODE.sub(' ', path.read_text(encoding='utf-8')).lower()
        if CASCADE.search(sql):
            raise ValueError(f'{path.name}: ON DELETE CASCADE would remove history')
        created = set(TABLE.findall(sql))
        if path.name == BASELINE and len(created) != 10:
            raise ValueError(f'{BASELINE}: expected 10 original tables')
        tables.update(created)
        missing = set(REFERENCE.findall(sql)) - tables
        if missing:
            raise ValueError(f'{path.name}: unknown or later table references: {sorted(missing)}')
    return len(paths), len(tables)
