"""Exercise the static checker against temporary SQL files, without a database."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from migration_checks import BASELINE, check_migrations


class MigrationChecks(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.baseline = ''.join(f'CREATE TABLE t{i} (id bigint);\n' for i in range(10))
        self.write(BASELINE, self.baseline)

    def write(self, file, sql):
        (self.folder / file).write_text(sql, encoding='utf-8')

    def test_numeric_order_and_previous_version(self):
        self.write('V10__choices.sql', 'create table choice (qid bigint references public.question(id));')
        self.write('V2__question.sql', 'CREATE TABLE question (t bigint REFERENCES t1(id));')
        self.assertEqual(check_migrations(self.folder), (3, 12))

    def test_duplicate_ticket_with_different_format(self):
        self.write('V2__a.sql', 'select 1;')
        self.write('V02_0__b.sql', 'select 1;')
        with self.assertRaisesRegex(ValueError, 'Duplicate Flyway version'):
            check_migrations(self.folder)

    def test_later_migration_cannot_supply_reference(self):
        self.write('V2__bad.sql', 'CREATE TABLE example (id bigint REFERENCES later(id));')
        self.write('V3__later.sql', 'CREATE TABLE later (id bigint);')
        with self.assertRaisesRegex(ValueError, 'V2__bad.sql.*later'):
            check_migrations(self.folder)

    def test_cascade_detected_outside_comments_and_literals(self):
        self.write('V2__notes.sql', "-- REFERENCES absent\nSELECT 'on delete cascade';")
        self.assertEqual(check_migrations(self.folder), (2, 10))
        self.write('V3__fk.sql', 'alter table t1 add foreign key(id) references t0(id) on\ndelete cascade;')
        with self.assertRaisesRegex(ValueError, 'ON DELETE CASCADE'):
            check_migrations(self.folder)

    def test_preserves_v1_count_check(self):
        self.write(BASELINE, self.baseline + 'CREATE TABLE extra(id bigint);')
        with self.assertRaisesRegex(ValueError, '10 original tables'):
            check_migrations(self.folder)
