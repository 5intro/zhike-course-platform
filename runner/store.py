"""Durable generation state for a single judge instance."""
from contextlib import closing
from hashlib import sha256
import json
import sqlite3

from protocol import encode
from sandbox import terminal


class Store:
    def __init__(self, directory):
        self.path = directory / 'runner.sqlite3'
        with closing(self.connection()) as db, db:
            db.execute('''CREATE TABLE IF NOT EXISTS job (
                token TEXT PRIMARY KEY, request_hash TEXT NOT NULL, payload TEXT,
                state TEXT NOT NULL, result TEXT, cancel INTEGER NOT NULL DEFAULT 0,
                updated INTEGER NOT NULL DEFAULT (unixepoch())
            )''')
            db.execute("""CREATE UNIQUE INDEX IF NOT EXISTS single_active ON job (1)
                WHERE state IN ('QUEUED','COMPILING','RUNNING')""")

    def connection(self):
        return sqlite3.connect(self.path, timeout=3)

    def admit(self, payload, ready):
        identity = encode([payload['jobId'], payload['attemptGeneration']])
        token = sha256(identity).hexdigest()
        canonical = encode(payload)
        fingerprint = sha256(canonical).hexdigest()
        with closing(self.connection()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            found = db.execute('SELECT request_hash FROM job WHERE token=?', (token,)).fetchone()
            if found:
                return (200, {'token': token}) if found[0] == fingerprint else (409, {'error': 'Generation payload differs'})
            if not ready():
                return 503, {'error': 'Agent admission is paused'}
            try:
                db.execute("INSERT INTO job(token,request_hash,payload,state) VALUES (?,?,?,'QUEUED')",
                           (token, fingerprint, canonical.decode()))
            except sqlite3.IntegrityError:
                return 429, {'error': 'Another job is active'}
        return 202, {'token': token}

    def lookup(self, token):
        with closing(self.connection()) as db:
            row = db.execute('SELECT state,result FROM job WHERE token=?', (token,)).fetchone()
        if row is None:
            return None
        return json.loads(row[1]) if row[1] is not None else terminal(row[0])

    def cancel(self, token):
        with closing(self.connection()) as db, db:
            updated = db.execute("UPDATE job SET cancel=1 WHERE token=? AND state IN ('QUEUED','COMPILING','RUNNING')", (token,))
        return updated.rowcount > 0

    def cancelled(self, token):
        with closing(self.connection()) as db:
            return db.execute('SELECT cancel FROM job WHERE token=?', (token,)).fetchone()[0] == 1

    def claim(self):
        with closing(self.connection()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute("SELECT token,payload FROM job WHERE state='QUEUED'").fetchone()
            if row is None:
                return None
            db.execute("UPDATE job SET state='COMPILING', updated=unixepoch() WHERE token=?", (row[0],))
        return row[0], json.loads(row[1])

    def running(self, token):
        with closing(self.connection()) as db, db:
            db.execute("UPDATE job SET state='RUNNING', updated=unixepoch() WHERE token=?", (token,))

    def complete(self, token, result):
        with closing(self.connection()) as db, db:
            db.execute('UPDATE job SET state=?,result=?,payload=NULL,updated=unixepoch() WHERE token=?',
                       (result['status'], encode(result).decode(), token))

    def recover(self):
        with closing(self.connection()) as db, db:
            db.execute("""UPDATE job SET state='INFRA_FAILED',result=?,payload=NULL,updated=unixepoch()
                WHERE state IN ('COMPILING','RUNNING')""", (encode(terminal('INFRA_FAILED')).decode(),))
