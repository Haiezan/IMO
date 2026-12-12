"""Account-scoped, disposable progress cursors. No client clock or schema change."""
from collections import OrderedDict
from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import secrets
import sqlite3
import sys
from threading import Lock


@dataclass(frozen=True)
class Revision:
    owner: str
    marker: tuple
    summary: bytes
    rows: dict | None
    size: int


class Revisions:
    """Keep only fingerprints, never student answers or complete response bodies."""
    MAX_BYTES = 16 * 1024 * 1024
    MAX_COUNT = 24

    def __init__(self):
        self.lock = Lock()
        self.observer = None
        self.saved = OrderedDict()
        self.size = 0

    def marker(self, day):
        # data_version is comparable ONLY on the same connection. Each request
        # authenticates and reads via its own connection, outside this lock.
        with self.lock:
            version = None
            if self.observer is not None:
                try:
                    version = self.observer.execute("PRAGMA data_version").fetchone()[0]
                except sqlite3.Error:
                    pass  # Unavailable observation always means re-read.
            return day, version

    def lookup(self, token, owner):
        with self.lock:
            item = self.saved.get(token)
            if item and item.owner == owner:
                self.saved.move_to_end(token)
                return item

    def save(self, owner, marker, summary, rows):
        size = sys.getsizeof(rows) + sum(sys.getsizeof(k) + sys.getsizeof(v) for k,v in rows.items())
        if size > self.MAX_BYTES:
            # Very large accounts can still skip idle polls. A changed database
            # requires a fresh snapshot if no complete manifest was retained.
            rows, size = None, 0
        token = secrets.token_urlsafe(18)
        with self.lock:
            while self.saved and (len(self.saved) >= self.MAX_COUNT or self.size + size > self.MAX_BYTES):
                self.size -= self.saved.popitem(last=False)[1].size
            self.saved[token] = Revision(owner, marker, summary, rows, size)
            self.size += size
        return token


@contextmanager
def observe(server):
    """One read-only watcher per listening server, without a long-running transaction."""
    cache = server.progress_revisions = Revisions()
    if os.environ.get("MATHATLAS_PROGRESS_SYNC") == "0":
        yield
        return
    try:
        uri = Path(server.database).resolve().as_uri() + "?mode=ro"
        cache.observer = sqlite3.connect(uri, uri=True, check_same_thread=False, timeout=0.1)
    except sqlite3.Error:
        pass  # A server supporting only the ordinary reader can still diff.
    try:
        yield
    finally:
        with cache.lock:
            if cache.observer is not None:
                cache.observer.close()
                cache.observer = None


@contextmanager
def read_transaction(db):
    # Finish before network I/O. Do not run the optional accounting commit hook
    # on what must remain a read-only request.
    db.execute("BEGIN")
    try:
        yield
    finally:
        db.rollback()


def read(handler, db, today, summary):
    """Read one SQLite snapshot. Headers are optional, preserving the legacy schema."""
    cache = None
    if os.environ.get("MATHATLAS_PROGRESS_SYNC") != "0" and handler.headers.get("X-Progress-Sync") == "1":
        # Embedded servers without an observer can still compute exact diffs.
        cache = vars(handler.server).setdefault("progress_revisions", Revisions())
        token = handler.headers.get("X-Progress-Version", "")
        # Take the marker BEFORE the transaction. A concurrent commit can cause
        # a redundant re-read next time, never a stale snapshot labelled newer.
        marker = cache.marker(today())
    with read_transaction(db):
        account = handler.account(db)
        if not account:
            return 401, {}
        owner = account[0]
        old = cache.lookup(token, owner) if cache else None
        if old and marker[1] is not None and marker == old.marker == cache.marker(today()):
            return 200, dict(owner=owner, sync="unchanged", version=token)
        result = summary(db, account)
        rows = db.execute("""SELECT name,stamp,value FROM progress
            WHERE owner=? AND name NOT LIKE 'draft:%' AND name<>'grade' ORDER BY stamp,name""", (owner,))
        if not cache:
            result["rows"] = [dict(name=n,stamp=s,value=json.loads(v)) for n,s,v in rows]
            return 200, result
        base = old.rows if old else None
        manifest, changes = {}, []
        for name, stamp, raw in rows:
            # An updated receipt can keep its original stamp.
            fingerprint = hashlib.sha256((stamp + "\0" + raw).encode()).digest()
            manifest[name] = fingerprint
            if base is None or base.get(name) != fingerprint:
                changes.append(dict(name=name,stamp=stamp,value=json.loads(raw)))
    digest = hashlib.sha256(json.dumps(result).encode()).digest()
    revision = cache.save(owner, marker, digest, manifest)
    if base is None:
        return 200, dict(result, sync="full", version=revision, rows=changes)
    removed = sorted(base.keys() - manifest.keys())
    if not changes and not removed and digest == old.summary and marker[0] == old.marker[0]:
        return 200, dict(owner=owner, sync="unchanged", version=revision)
    return 200, dict(result, sync="delta", base=token, version=revision, rows=changes, removed=removed)
