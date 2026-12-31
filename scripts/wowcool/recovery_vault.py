# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
"""Bounded local physical backups. Only the receiving machine holds the decryption key."""
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

from recovery_export import OPS, STAMP
from recovery_watch import HERE, MIB, atomic
import wal_source as source

ROOT = HERE / 'vault'
STATUS = ROOT / 'status.json'
CERT = OPS / 'launch/recipient.crt'
CAP = 2300*MIB
RESERVE = 7500*MIB
DAY = 86400


def check(ok, error):
    if not ok:
        raise ValueError(error)


def sha(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for b in iter(lambda: f.read(MIB), b''):
            h.update(b)
    return h.hexdigest()


def usage():
    return sum(p.stat().st_size for p in ROOT.iterdir() if p.is_file())


def valid(name):
    return re.fullmatch('(?:base-' + STAMP + '|[0-9A-F]{24})[.]cms', name)


def seal(name, command, budget):
    check(valid(name) and not (ROOT/name).exists(), 'unsafe destination')
    budget = min(budget, CAP-usage(), shutil.disk_usage(ROOT).free-RESERVE)
    check(budget > 0, 'capacity')
    subprocess.run(['openssl', 'x509', '-in', CERT, '-noout', '-checkend', '604800'],
                   stdout=subprocess.DEVNULL, check=True)
    with tempfile.NamedTemporaryFile(dir=ROOT) as out:
        with subprocess.Popen(command, stdout=subprocess.PIPE) as proc:
            try:
                with subprocess.Popen(['openssl', 'cms', '-encrypt', '-stream', '-binary', '-aes-256-gcm',
                                       '-outform', 'DER', CERT], stdin=proc.stdout, stdout=subprocess.PIPE) as enc:
                    proc.stdout.close()
                    try:
                        for data in iter(lambda: enc.stdout.read(MIB), b''):
                            check(out.tell()+len(data) <= budget and shutil.disk_usage(ROOT).free > RESERVE,
                                  'capacity')
                            out.write(data)
                        check(enc.wait() == 0, 'encryption failed')
                    finally:
                        if enc.poll() is None:
                            enc.kill()
                check(proc.wait() == 0, 'export failed')
            finally:
                if proc.poll() is None:
                    proc.kill()
        check(out.tell() > 1024, 'empty backup')
        out.flush()
        os.fsync(out.fileno())
        digest = sha(Path(out.name))
        os.link(out.name, ROOT/name)
        return digest


def continuity(state, names):
    floor = state['bases'][0]['start']
    files = sorted(set(state['wal']) | {n[:24] for n in names})
    files = [n for n in files if n >= floor]
    check(files and files[0] == floor and any(n[:24] >= floor for n in names), 'missing anchor')
    for a,b in zip(files, files[1:]):
        check(a[:8] == b[:8] and source.number(b) == source.number(a)+1, 'WAL gap')


def save(state):
    state.update(checked=int(time.time()), used_mib=usage()//MIB, base_time=state['bases'][-1]['time'])
    atomic(STATUS, state)
    fd = os.open(ROOT, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def pack(state):
    names = source.segments()
    continuity(state, names)
    complete = [n for n in names if not n.endswith('.partial')]
    for name in complete:
        if name < state['bases'][0]['start']:
            continue
        path = source.WAL/name
        check(path.stat().st_size == source.SEG, 'bad size')
        if name not in state['wal']:
            state['wal'][name] = dict(raw=sha(path), sha=seal(name+'.cms', ['gzip', '-1c', path], 18*MIB))
            save(state)
        if name != complete[-1]:
            meta = state['wal'][name]
            check(sha(path) == meta['raw'] and sha(ROOT/(name+'.cms')) == meta['sha'], 'bad WAL copy')
            path.unlink()


def rotate(state):
    if len(state['bases']) <= 2 or (ROOT/'PAUSE').exists():
        return
    check(len(state['bases']) == 3, 'unexpected generation count')
    for item in state['bases'][-2:]:
        check(valid(item['file']) and sha(ROOT/item['file']) == item['sha'], 'bad base')
    for name, item in state['wal'].items():
        check(re.fullmatch(source.RX, name) and sha(ROOT/(name+'.cms')) == item['sha'], 'bad WAL')
    oldest = state['bases'].pop(0)
    check(valid(oldest['file']), 'bad filename')
    remove = [ROOT/oldest['file']]
    for name in list(state['wal']):
        if name < state['bases'][0]['start']:
            remove.append(ROOT/(name+'.cms'))
            del state['wal'][name]
    continuity(state, source.segments())
    save(state)
    for path in remove:
        path.unlink()


def tick(state):
    now = int(time.time())
    names = source.segments()
    check(names and (HERE/'wal.enabled').exists(), 'no receiver')
    receiver = json.loads((HERE/'wal.json').read_bytes())
    check(now-receiver['time'] < 180 and receiver['state'] in ('streaming','capacity'), 'stale receiver')
    for entry in state['bases']:
        check(valid(entry['file']) and (ROOT/entry['file']).stat().st_size == entry['bytes'], 'missing base')
    for name in state['wal']:
        check(re.fullmatch(source.RX, name) and (ROOT/(name+'.cms')).is_file(), 'missing WAL')
    pack(state)
    rotate(state)
    if now - state['base_time'] >= 3*DAY and now-state.get('attempt', 0) >= 6*3600:
        check(len(state['bases']) < 3 and not (ROOT/'PAUSE').exists(), 'rotation paused')
        check(shutil.disk_usage(ROOT).free > RESERVE + 1024*MIB and os.getloadavg()[1] < 1.5,
              'defer backup')
        state['attempt'] = now
        save(state)
        start = source.segments()[-1][:24]
        name = 'base-' + dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '.cms'
        digest = seal(name, ['python3', '-B', HERE/'wal_source.py', 'base'], 1024*MIB)
        size = (ROOT/name).stat().st_size
        check(size > 100*MIB, 'short base')
        state['bases'].append(dict(file=name, sha=digest, time=now, start=start, bytes=size))
        save(state)
        pack(state)
        rotate(state)
    if now - state.get('audit', 0) >= DAY:
        for item in state['bases']:
            check(sha(ROOT/item['file']) == item['sha'], 'base digest changed')
        for name,item in state['wal'].items():
            check(sha(ROOT/(name+'.cms')) == item['sha'], 'WAL digest changed')
        state['audit'] = now
    state['error'] = None
    save(state)


def main():
    os.umask(0o077)
    check((HERE/'vault.enabled').is_file(), 'disabled')
    with (HERE/'vault.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        state = json.loads(STATUS.read_bytes())
        if sys.argv[1:] == ['mirror']:
            data = json.load(sys.stdin)
            check(data['sha'] == state['bases'][-1]['sha'], 'stale receipt')
            state['mirrored'] = int(time.time())
            atomic(STATUS, state)
            return
        try:
            tick(state)
        except Exception as exc:
            saved = json.loads(STATUS.read_bytes())
            saved['error'] = type(exc).__name__
            save(saved)
            raise


if __name__ == '__main__':
    main()
