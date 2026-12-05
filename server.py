#!/usr/bin/env python3
"""Emberwyck Academy's little web server.

Serves the game to this computer only (nothing is visible to the rest of the
network), tells the browser not to keep stale copies, and keeps the school's
records in a small database file, data/emberwyck.db:

    GET  /api/students        every student saved on this computer (name, house, points)
    GET  /api/students/<id>   one student's saved game
    PUT  /api/students/<id>   save a student's game
    GET  /api/board           the House Cup standings and the C.R.O.W. score leaderboard

It also lets the wand-training pages (capture.html, label.html) save webcam
snapshots and their labels into training-data/webcam/.
"""
import json, os, re, sqlite3, sys, time
from contextlib import closing
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
SAVE_DIR = os.path.join(ROOT, 'training-data', 'webcam')
SAVE_URL = re.compile(r'^/training-data/webcam/([A-Za-z0-9_-]{1,60}\.(?:jpg|json))$')
MAX_BYTES = 3 * 1024 * 1024

DB_DIR = os.path.join(ROOT, 'data')
DB_PATH = os.environ.get('EMBERWYCK_DB') or os.path.join(DB_DIR, 'emberwyck.db')
STUDENT_URL = re.compile(r'^/api/students/([a-f0-9-]{8,40})$')
MAX_SAVE = 64 * 1024
HOUSES = ('emberhart', 'quillmoor', 'hearthwell', 'duskthorn')
# Points the rest of the school (students who are not players) has already earned for each house,
# so the House Cup is a contest from the first lesson. Set them all to 0 to count players only.
REST_OF_SCHOOL = {'emberhart': 120, 'quillmoor': 135, 'hearthwell': 110, 'duskthorn': 125}


def db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=5)
    con.row_factory = sqlite3.Row
    con.execute('''CREATE TABLE IF NOT EXISTS students (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        house TEXT,
        points INTEGER NOT NULL DEFAULT 0,
        crow_score INTEGER,
        crow_grade TEXT,
        posted INTEGER NOT NULL DEFAULT 0,
        data TEXT NOT NULL,
        created REAL NOT NULL,
        updated REAL NOT NULL)''')
    return con


def as_int(v, lo, hi, default=0):
    return max(lo, min(hi, int(v))) if isinstance(v, (int, float)) and not isinstance(v, bool) else default


def save_student(sid, raw):
    """Store one saved game. Only a few fields are copied out into columns, each one checked."""
    d = json.loads(raw)
    if not isinstance(d, dict):
        raise ValueError('not a save')
    name = d.get('name')
    name = name.strip()[:24] if isinstance(name, str) else ''
    if not name:
        raise ValueError('no name')
    house = d.get('house') if d.get('house') in HOUSES else None
    exam = d.get('exam') if isinstance(d.get('exam'), dict) else {}
    score = as_int(exam.get('score'), 0, 5000, None) if exam else None
    grade = exam.get('grade')[:20] if isinstance(exam.get('grade'), str) else None
    now = time.time()
    with closing(db()) as con, con:
        con.execute('''INSERT INTO students (id, name, house, points, crow_score, crow_grade, posted, data, created, updated)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name, house=excluded.house, points=excluded.points,
                crow_score=excluded.crow_score, crow_grade=excluded.crow_grade, posted=excluded.posted,
                data=excluded.data, updated=excluded.updated''',
            (sid, name, house, as_int(d.get('points'), -9999, 99999), score, grade, 1 if d.get('posted') is True else 0,
             json.dumps(d, separators=(',', ':')), now, now))


def students():
    with closing(db()) as con, con:
        rows = con.execute('SELECT id, name, house, points, crow_score, updated FROM students ORDER BY updated DESC LIMIT 50').fetchall()
    return [dict(r) for r in rows]


def board():
    with closing(db()) as con, con:
        totals = con.execute('SELECT house, SUM(points) AS points, COUNT(*) AS students FROM students WHERE house IS NOT NULL GROUP BY house').fetchall()
        scores = con.execute('''SELECT id, name, house, crow_score AS score, crow_grade AS grade FROM students
            WHERE posted = 1 AND crow_score IS NOT NULL ORDER BY crow_score DESC, updated ASC LIMIT 20''').fetchall()
    by = {r['house']: r for r in totals}
    houses = []
    for h in HOUSES:
        earned = by[h]['points'] if h in by else 0
        houses.append({'house': h, 'players': earned, 'school': REST_OF_SCHOOL[h], 'points': earned + REST_OF_SCHOOL[h],
                       'students': by[h]['students'] if h in by else 0})
    return {'houses': houses, 'scores': [dict(r) for r in scores]}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        # lets the browser run the wand finder on several processor cores at once
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'credentialless')
        super().end_headers()

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split('?')[0]
        if path.startswith('/data/'):                 # the database file itself is not for download
            self.send_error(404)
            return
        if not path.startswith('/api/'):
            super().do_GET()
            return
        try:
            m = STUDENT_URL.match(path)
            if path == '/api/students':
                self.send_json(students())
            elif path == '/api/board':
                self.send_json(board())
            elif m:
                with closing(db()) as con, con:
                    row = con.execute('SELECT data FROM students WHERE id = ?', (m.group(1),)).fetchone()
                if row:
                    self.send_json(json.loads(row['data']))
                else:
                    self.send_error(404)
            else:
                self.send_error(404)
        except sqlite3.Error:
            self.send_error(500)

    def do_HEAD(self):
        if self.path.startswith(('/data/', '/api/')):
            self.send_error(404)
            return
        super().do_HEAD()

    def do_PUT(self):
        path = self.path.split('?')[0]
        n = int(self.headers.get('Content-Length') or 0)
        s = STUDENT_URL.match(path)
        if s:
            if not 0 < n <= MAX_SAVE:
                self.send_error(413)
                return
            try:
                save_student(s.group(1), self.rfile.read(n))
            except (ValueError, UnicodeDecodeError):
                self.send_error(400)
                return
            except sqlite3.Error:
                self.send_error(500)
                return
            self.send_response(204)
            self.end_headers()
            return
        m = SAVE_URL.match(path)
        if not m or not 0 < n <= MAX_BYTES:
            self.send_error(403)
            return
        os.makedirs(SAVE_DIR, exist_ok=True)
        with open(os.path.join(SAVE_DIR, m.group(1)), 'wb') as f:
            f.write(self.rfile.read(n))
        self.send_response(204)
        self.end_headers()

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8742
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
