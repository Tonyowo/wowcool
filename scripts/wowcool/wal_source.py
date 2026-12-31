# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
"""Local PG16 spool. No replication slot, PostgreSQL config edits or forced WAL switches."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import time

from recovery_export import put, query
from recovery_watch import HERE, atomic, MIB

WAL = HERE / 'segments'
ENABLE = HERE / 'wal.enabled'
SEG = 16*MIB
RX = r'[0-9A-F]{24}'
PG = '/usr/lib/postgresql/16/bin/'
AUTH = ['-w', '-h', '127.0.0.1', '-p', '5432', '-U', 'wowcool_archive']


def segments():
    return sorted(p.name for p in WAL.iterdir() if re.fullmatch(RX + r'(?:\.partial)?', p.name)
                  and not p.is_symlink() and p.is_file())


def limit(names, free):
    if free < 7500*MIB or len(names) >= 40:
        return 'capacity'
    for a, b in zip(names, names[1:]):
        if a.endswith('.partial') or a[:8] != b[:8] or number(b) != number(a) + 1:
            return 'gap'
    return 'streaming'


def number(name):
    if not re.fullmatch(RX, name[:24]) or int(name[16:24], 16) >= 256:
        raise ValueError('unsupported WAL segment')
    return int(name[8:16], 16)*256 + int(name[16:24], 16)


def write_status(names, state):
    atomic(HERE / 'wal.json', dict(time=int(time.time()), state=state, mib=16*len(names),
                                   last=names[-1][:24] if names else ''))


def follow():
    proc = None
    previous = None
    update = 0
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        while ENABLE.exists():
            names = segments()
            state = limit(names, shutil.disk_usage(HERE).free)
            if state != 'streaming':
                write_status(names, state)
                return
            if proc is None:
                proc = subprocess.Popen([PG+'pg_receivewal', *AUTH, '-D', WAL, '--synchronous', '-n', '-s', '5'])
            if proc.poll() is not None:
                write_status(names, 'disconnected')
                raise RuntimeError('receiver exited')
            if names != previous or time.monotonic() >= update:
                write_status(names, state)
                previous, update = names, time.monotonic() + 60
            time.sleep(2)
    finally:
        if proc is not None and proc.poll() is None:
            proc.send_signal(signal.SIGINT)
            proc.wait(timeout=12)


def base():
    if shutil.disk_usage(HERE).free < 7500*MIB or os.getloadavg()[1] > 2:
        raise RuntimeError('defer backup')
    if not query("""SELECT to_json(current_setting('wal_segment_size')='16MB'
                 AND current_setting('synchronous_standby_names')=''
                 AND (SELECT count(*)=2 FROM pg_tablespace)
                 AND EXISTS(SELECT FROM pg_stat_replication WHERE usename='wowcool_archive'))"""):
        raise RuntimeError('unexpected source')
    # -X fetch fails closed if the source recycled a required segment. Never retain WAL on PGDATA.
    subprocess.run([PG+'pg_basebackup', *AUTH, '-D', '-', '-Ft', '-X', 'fetch', '-c', 'spread',
                    '--manifest-checksums=SHA256', '--max-rate=8M', '-Z', 'gzip:1'], check=True, timeout=2400)


def export(known):
    names = segments()
    if not names or limit(names, 8000*MIB) == 'gap':
        raise RuntimeError('missing WAL')
    checks = {}
    with tarfile.open(mode='w|gz', fileobj=sys.stdout.buffer, bufsize=262144) as tar:
        for name in names:
            path = WAL / name
            if name in known and not name.endswith('.partial'):
                continue
            with path.open('rb') as stream:
                before = os.fstat(stream.fileno()).st_mtime_ns
                data = stream.read(SEG+1)
                if len(data) != SEG or os.fstat(stream.fileno()).st_mtime_ns != before:
                    raise ValueError('incomplete segment')
            checks[name] = hashlib.sha256(data).hexdigest()
            put(tar, name, data)
        put(tar, 'checks.json', json.dumps(checks).encode())


def acknowledge(checks):
    # Keep the last completed segment as restart anchor, and never remove a partial.
    completed = [s for s in segments() if not s.endswith('.partial')]
    for name in completed[:-1]:
        if name not in checks or hashlib.sha256((WAL / name).read_bytes()).hexdigest() != checks[name]:
            break
        (WAL / name).unlink()


def main():
    os.umask(0o077)
    os.environ.update(PGPASSFILE=str(HERE / 'replication.pass'), PGCONNECT_TIMEOUT='8',
                      PGAPPNAME='wowcool_archive')
    WAL.mkdir(mode=0o700, exist_ok=True)
    if not ENABLE.exists():
        raise RuntimeError('disabled')
    with (HERE / ('follow.lock' if sys.argv[1] == 'follow' else 'export.lock')).open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            if sys.argv[1] == 'follow':
                return
            raise
        if sys.argv[1] == 'follow':
            follow()
        elif sys.argv[1] == 'base':
            base()
        elif sys.argv[1] == 'pull':
            export(set(json.load(sys.stdin)))
        elif sys.argv[1] == 'ack':
            if (HERE / 'vault.enabled').exists():
                raise RuntimeError('local vault owns retention')
            acknowledge(json.load(sys.stdin))
        else:
            raise ValueError('bad mode')


if __name__ == '__main__':
    main()
