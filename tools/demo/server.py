#!/usr/bin/env python3
"""The mockup on an address of its own: serves the newest version it was sent, and keeps the comments made in it.

Python's standard library, and openssl 3 to check signatures. A proxy in front of it gives the address, the certificate and the sign-in.
It is told what it needs by environment variables:

    DEMO_DATA     the folder it writes in (/data)
    DEMO_HOST     where it listens (127.0.0.1), and DEMO_PORT (8080)
    DEMO_KEY      Claude's public key (claude.pub beside this file)
    DEMO_ORIGIN   the site's own address, https://…: a comment is taken from no other page
    DEMO_USER     who may use it, as the proxy names them in Remote-User after the sign-in; - for nobody checked (only to try it out)
    DEMO_PROXY    the proxy's host name: Remote-User is believed from no other address

Paths:

    /  /version  /sw.js                      the site                                    that person
    /comments, /comments/<id>                the comments: list, add, change             that person
    /manifest.webmanifest  /icon-*.png       what a phone needs for installing it        everyone
    /_claude/...                             new versions, and the comments for Claude   signed requests only (tools/demo/demo.mjs)

A signed request carries X-Time, X-Nonce, X-Hash (its body's SHA-256) and X-Signature, over the method, the path, and those three. All of it
is checked before the body is read, and the body against X-Hash before it is used.

In the data folder: comments.json, sites/<version>/ (the last KEEP are kept), current (the name of the one shown), nonces.json, tmp/.
"""
import base64, hashlib, json, os, re, secrets, shutil, socket, subprocess, sys, tempfile, threading, time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KEEP, FRESH_S, MAX_FILE, MAX_COMMENT, MAX_COMMENTS = 10, 300, 40 << 20, 32 << 10, 5000
FILES = {'index.html': 'text/html; charset=utf-8', 'sw.js': 'text/javascript; charset=utf-8', 'manifest.webmanifest': 'application/manifest+json',
         'icon-192.png': 'image/png', 'icon-512.png': 'image/png'}
PUBLIC = ('manifest.webmanifest', 'icon-192.png', 'icon-512.png')
STATES = ('open', 'done', 'deleted')
VERSION = r'[A-Za-z0-9][\w-]{0,63}'
lock = threading.Lock()
now = lambda: datetime.now(timezone.utc).isoformat(timespec='seconds')


class Refused(Exception):
    def __init__(self, status, why): super().__init__(why); self.status = status


def write(path, data):   # whole or not at all
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
    with os.fdopen(fd, 'wb') as f: f.write(data); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, path)


class Store:
    def __init__(self, folder):
        self.folder, self.sites, self.path = folder, os.path.join(folder, 'sites'), os.path.join(folder, 'comments.json')
        self.tmp, self.noncesPath = os.path.join(folder, 'tmp'), os.path.join(folder, 'nonces.json')
        shutil.rmtree(self.tmp, ignore_errors=True)   # what a stop left half sent
        for d in (self.sites, self.tmp): os.makedirs(d, exist_ok=True)
        self.comments = json.load(open(self.path, encoding='utf-8')) if os.path.exists(self.path) else []
        self.nonces = json.load(open(self.noncesPath)) if os.path.exists(self.noncesPath) else {}

    def fresh(self, nonce):   # is it new? kept on disk, so a restart forgets none
        with lock:
            if nonce in self.nonces: return False
            self.nonces = {**{k: t for k, t in self.nonces.items() if time.time() - t < 3 * FRESH_S}, nonce: time.time()}
            write(self.noncesPath, json.dumps(self.nonces).encode()); return True

    def version(self):
        try: return open(os.path.join(self.folder, 'current')).read().strip()
        except FileNotFoundError: return ''

    def file(self, name):
        v = self.version()
        try: return open(os.path.join(self.sites, v, name), 'rb').read() if v else None
        except FileNotFoundError: return None

    def put(self, version, name, got):   # one file of a version that is not shown yet
        with lock:
            if version == self.version(): raise Refused(409, 'that version is the one shown')
            os.makedirs(os.path.join(self.sites, version), exist_ok=True); os.replace(got, os.path.join(self.sites, version, name))

    def show(self, version):
        with lock:
            if not all(os.path.isfile(os.path.join(self.sites, version, n)) for n in FILES): raise Refused(409, 'that version is not whole')
            write(os.path.join(self.folder, 'current'), version.encode())
            for old in sorted((e for e in os.scandir(self.sites) if e.name != version), key=lambda e: -e.stat().st_mtime)[KEEP - 1:]: shutil.rmtree(old.path, ignore_errors=True)

    def save(self, comments):
        write(self.path, json.dumps(comments, ensure_ascii=False, indent=1).encode()); self.comments = comments

    def add(self, c):
        text, at = c.get('text'), c.get('at') if isinstance(c.get('at'), dict) else {}
        if not isinstance(text, str) or not text.strip(): raise Refused(400, 'a comment needs text')
        cid = c.get('id') if isinstance(c.get('id'), str) and re.fullmatch(r'[\w-]{8,64}', c['id']) else secrets.token_hex(8)
        with lock:
            had = next((x for x in self.comments if x['id'] == cid), None)
            if had: return had   # sent twice: the phone did not hear the first answer
            if len(self.comments) >= MAX_COMMENTS: raise Refused(507, 'too many comments')
            made = {'id': cid, 'text': text.strip(), 'state': 'open', 'made': now(), 'changed': now(), 'at': at}
            self.save([*self.comments, made]); return made

    def change(self, cid, c, fields):
        if set(c) - set(fields) or not c or not all(isinstance(v, str) for v in c.values()): raise Refused(400, 'can change ' + ', '.join(fields))
        if 'state' in c and c['state'] not in STATES: raise Refused(400, 'state is one of ' + ', '.join(STATES))
        if 'text' in c and not c['text'].strip(): raise Refused(400, 'a comment needs text')
        with lock:
            if not any(x['id'] == cid for x in self.comments): raise Refused(404, 'no such comment')
            self.save([{**x, **c, 'changed': now()} if x['id'] == cid else x for x in self.comments])
            return next(x for x in self.comments if x['id'] == cid)


def signed(store, key, method, path, h):
    """Is this request Claude's? Asked before its body is read."""
    at, nonce, digest = h.get('X-Time') or '', h.get('X-Nonce') or '', h.get('X-Hash') or ''
    if not re.fullmatch(r'\d{1,12}', at) or not re.fullmatch(r'[0-9a-f]{32}', nonce) or not re.fullmatch(r'[0-9a-f]{64}', digest) or abs(time.time() - int(at)) > FRESH_S: return False
    try: sig = base64.b64decode(h.get('X-Signature') or '', validate=True)
    except ValueError: return False
    if len(sig) != 64: return False
    with tempfile.TemporaryDirectory(dir=store.tmp) as d:
        m, s = os.path.join(d, 'm'), os.path.join(d, 's')
        for p, b in ((m, '\n'.join([method, path, at, nonce, digest]).encode()), (s, sig)):
            with open(p, 'wb') as f: f.write(b)
        if subprocess.run(['openssl', 'pkeyutl', '-verify', '-pubin', '-inkey', key, '-rawin', '-in', m, '-sigfile', s], capture_output=True).returncode: return False
    return store.fresh(nonce)


class Handler(BaseHTTPRequestHandler):
    protocol_version, server_version, sys_version = 'HTTP/1.1', 'demo', ''
    timeout = 60

    def answer(self, status, data, kind='application/json; charset=utf-8', headers={}):
        if not isinstance(data, bytes): data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        for k, v in {'Content-Type': kind, 'Content-Length': str(len(data)), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'SAMEORIGIN', 'X-App': 'demo', **headers}.items(): self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD': self.wfile.write(data)

    def length(self, most):
        n = self.headers.get('Content-Length') or '0'
        if self.headers.get('Transfer-Encoding') or not re.fullmatch(r'\d{1,12}', n) or int(n) > most: raise Refused(413, 'too large, or no length given')
        return int(n)

    def hashed(self, most):   # a signed request's body, in a file, once it is what was signed
        n, digest = self.length(most), hashlib.sha256()
        fd, tmp = tempfile.mkstemp(dir=self.server.store.tmp)
        try:
            with os.fdopen(fd, 'wb') as f:
                while n:
                    b = self.rfile.read(min(n, 1 << 16))
                    if not b: raise Refused(400, 'the body ended early')
                    digest.update(b); f.write(b); n -= len(b)
            if digest.hexdigest() != self.headers.get('X-Hash'): raise Refused(403, 'not the body that was signed')
        except BaseException: os.unlink(tmp); raise
        return tmp

    def person(self):   # the one who may use it, as the proxy says after the sign-in
        o = self.server
        if o.user == '-': return
        try: proxies = {a[4][0] for a in socket.getaddrinfo(o.proxy, None)}
        except OSError: proxies = set()
        if self.client_address[0] not in proxies or self.headers.get_all('Remote-User') != [o.user]: raise Refused(403, 'not signed in')

    def data(self, raw):
        try: d = json.loads(raw)
        except ValueError: d = None
        if not isinstance(d, dict): raise Refused(400, 'not a JSON object')
        return d

    def route(self):
        store, path, method = self.server.store, self.path.split('?')[0], 'GET' if self.command == 'HEAD' else self.command
        if path.startswith('/_claude/'):
            self.length(MAX_FILE)
            if not signed(store, self.server.key, self.command, self.path, self.headers): raise Refused(403, 'not signed')
            m = re.fullmatch('/_claude/site/(' + VERSION + ')/([a-z0-9.-]+)', path)
            if method == 'POST' and m and m[2] in FILES: store.put(m[1], m[2], self.hashed(MAX_FILE)); return self.answer(200, {'got': m[2]})
            tmp = self.hashed(MAX_COMMENT)
            try:
                with open(tmp, 'rb') as f: raw = f.read()
            finally: os.unlink(tmp)
            m = re.fullmatch('/_claude/show/(' + VERSION + ')', path)
            if method == 'POST' and m: store.show(m[1]); return self.answer(200, {'version': store.version()})
            if method == 'GET' and path == '/_claude/comments': return self.answer(200, {'version': store.version(), 'comments': store.comments})
            m = re.fullmatch(r'/_claude/comments/([\w-]+)', path)
            if method == 'POST' and m: return self.answer(200, store.change(m[1], self.data(raw), ('state', 'reply')))
            raise Refused(404, 'no such address')
        if not (method == 'GET' and path[1:] in PUBLIC): self.person()
        if path == '/comments' and method == 'GET': return self.answer(200, {'comments': [c for c in store.comments if c['state'] != 'deleted']})
        m = re.fullmatch(r'/comments(?:/([\w-]+))?', path)
        if m and method == 'POST':
            n = self.length(MAX_COMMENT)
            if (self.headers.get('Content-Type') or '').split(';')[0] != 'application/json' or self.headers.get('Origin') != self.server.origin: raise Refused(403, 'only from the site itself')
            c = self.data(self.rfile.read(n))
            return self.answer(200, store.change(m[1], c, ('state', 'text')) if m[1] else store.add(c))
        if method != 'GET': raise Refused(405, 'not here')
        if path == '/version': return self.answer(200, {'version': store.version()})
        name = 'index.html' if path == '/' else path[1:]
        data = store.file(name) if name in FILES else None
        if data is None: raise Refused(404, 'no version has been sent yet' if path == '/' else 'no such address')
        tag = '"' + store.version() + '"'
        if (self.headers.get('If-None-Match') or '').removeprefix('W/') == tag: self.send_response(304); self.send_header('ETag', tag); self.send_header('Cache-Control', 'no-cache'); self.end_headers(); return
        self.answer(200, data, FILES[name], {'ETag': tag})

    def handle_one(self):
        try: self.route()
        except Refused as e: self.close_connection = True; self.answer(e.status, {'error': str(e)})
        except (BrokenPipeError, ConnectionResetError, TimeoutError): self.close_connection = True
        except Exception as e: self.log_error('%r', e); self.close_connection = True; self.answer(500, {'error': 'it went wrong here'})
    do_GET = do_HEAD = do_POST = handle_one

    def log_message(self, form, *args): print(self.log_date_time_string(), form % args, flush=True)


if __name__ == '__main__':
    env = lambda k, d=None: os.environ.get(k) or d or sys.exit('set ' + k + ' (see the top of this file)')
    host, port, user = env('DEMO_HOST', '127.0.0.1'), int(env('DEMO_PORT', '8080')), env('DEMO_USER')
    server = ThreadingHTTPServer((host, port), Handler); server.daemon_threads = True
    server.user, server.proxy, server.origin = user, '' if user == '-' else env('DEMO_PROXY'), env('DEMO_ORIGIN')
    server.store, server.key = Store(os.path.abspath(env('DEMO_DATA', '/data'))), env('DEMO_KEY', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'claude.pub'))
    print('listening on %s:%d' % (host, port), '' if user != '-' else '(nobody is checked: only to try it out)', flush=True); server.serve_forever()
