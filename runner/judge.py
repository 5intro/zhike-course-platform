"""Private TLS API for the standalone course judge."""
import hmac
from http.server import BaseHTTPRequestHandler, HTTPServer
import ipaddress
import os
from pathlib import Path
import re
import sqlite3
import ssl
import threading
import json

from protocol import ACTIVE, MAX_BODY, ROUTE, encode, validate
from sandbox import InfraError, Sandbox
from store import Store
from worker import Worker

class Handler(BaseHTTPRequestHandler):
    server_version = 'CourseJudge'
    sys_version = ''

    def setup(self):
        self.request.settimeout(5)
        super().setup()

    def log_message(self, *_):
        # Paths carry generation tokens; payloads can contain hidden inputs.
        pass

    def response(self, code, data):
        raw = encode(data)
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Connection', 'close')
        self.end_headers()
        self.wfile.write(raw)
        self.close_connection = True

    def authenticated(self):
        expected = self.server.credential
        values = self.headers.get_all('Authorization', [])
        if len(values) == 1 and hmac.compare_digest(values[0].encode(), expected):
            return True
        self.response(401, {'error': 'Unauthorized'})
        return False

    def do_GET(self):
        if not self.authenticated():
            return
        if self.path == '/internal/health':
            self.response(200, {'ready': self.server.worker.ready()})
            return
        match = ROUTE.fullmatch(self.path)
        if not match or match[2]:
            self.response(404, {'error': 'Not found'})
            return
        try:
            found = self.server.worker.store.lookup(match[1])
        except sqlite3.Error:
            self.response(503, {'error': 'Judge state unavailable'})
            return
        self.response(200, found) if found is not None else self.response(404, {'error': 'Not found'})

    def do_POST(self):
        if not self.authenticated():
            return
        if self.path == '/internal/jobs':
            try:
                sizes = self.headers.get_all('Content-Length', [])
                if self.headers.get('Transfer-Encoding') or len(sizes) != 1 or self.headers.get_content_type() != 'application/json':
                    raise ValueError('Invalid request body')
                size = int(sizes[0])
                if not 0 < size <= MAX_BODY:
                    self.response(413, {'error': 'Request size exceeded'})
                    return
                payload = validate(json.loads(self.rfile.read(size).decode('utf-8')))
                code, data = self.server.worker.store.admit(payload, self.server.worker.ready)
                self.response(code, data)
            except (ValueError, RecursionError):
                self.response(400, {'error': 'Invalid request'})
            except sqlite3.Error:
                self.response(503, {'error': 'Judge state unavailable'})
            return
        match = ROUTE.fullmatch(self.path)
        if not match or not match[2]:
            self.response(404, {'error': 'Not found'})
            return
        store = self.server.worker.store
        try:
            store.cancel(match[1])
            result = store.lookup(match[1])
        except sqlite3.Error:
            self.response(503, {'error': 'Judge state unavailable'})
            return
        if result is None:
            self.response(404, {'error': 'Not found'})
        elif result['status'] in ACTIVE:
            self.response(409, {'error': 'Waiting for sandbox cleanup'})
        else:
            self.response(200, {'status': result['status']})


def main():
    import fcntl

    if os.environ.get('JUDGE_ENABLED') != 'true':
        raise InfraError('Explicit isolated deployment activation is required')
    address = ipaddress.IPv4Address(os.environ['JUDGE_BIND'])
    private = any(address in ipaddress.IPv4Network(cidr) for cidr in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))
    if not address.is_loopback and not private:
        raise InfraError('Bind to a specific private IPv4 address')
    directory = Path(os.environ['JUDGE_STATE_DIR']).resolve(strict=True)
    if directory.stat().st_uid != os.getuid() or directory.stat().st_mode & 0o077:
        raise InfraError('Judge state directory must be private to the service account')
    credential = os.environ['JUDGE_TOKEN'].encode()
    if len(credential) < 32 or not re.fullmatch(rb'[A-Za-z0-9._~+/=-]+', credential):
        raise InfraError('Configure a high-entropy bearer token')
    os.umask(0o077)
    with (directory / 'instance.lock').open('ab') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        sandbox = Sandbox(os.environ['JUDGE_IMAGE'], directory, os.environ['JUDGE_APPROVAL_FILE'])
        sandbox.recover()
        sandbox.preflight()
        store = Store(directory)
        store.recover()
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(os.environ['JUDGE_TLS_CERT'], os.environ['JUDGE_TLS_KEY'])
        worker = Worker(store, sandbox)
        with HTTPServer((str(address), int(os.environ.get('JUDGE_PORT', '8443'))), Handler) as server:
            server.credential = b'Bearer ' + credential
            server.worker = worker
            server.socket = context.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
            threading.Thread(target=worker.run, name='judge-worker', daemon=True).start()
            server.serve_forever()


if __name__ == '__main__':
    main()
