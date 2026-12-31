# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
"""Pull, encrypt, verify, then acknowledge. Fail closed on a timeline change or a gap."""
import argparse
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time

from offsite import SSL, KEY, ROOT, GIB, check, digest, checksum, archive
from recovery_watch import age, atomic
from wal_source import RX, SEG, number
from recovery_export import STAMP

STORE = ROOT.parent / 'wal-v1'


def connect(host, mode, data, output):
    check(re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9.@_-]*', host) and mode in ('pull', 'ack', 'base'), 'bad command')
    subprocess.run(['ssh', '-T', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=15',
                    '-oServerAliveInterval=20', '-oServerAliveCountMax=3', host,
                    'cd ~/wowcool-prep/rc2/recovery && nice -n 16 ionice -c 3 python3 -B wal_source.py ' + mode],
                   input=json.dumps(data).encode(), stdout=output, check=True, timeout=2600 if mode == 'base' else 300)


def receive(host, mode, known, path):
    with path.open('xb') as out, subprocess.Popen([SSL, 'cms', '-encrypt', '-binary', '-stream',
            '-aes-256-gcm', '-outform', 'DER', KEY / 'recipient.crt'], stdin=subprocess.PIPE, stdout=out) as enc:
        try:
            connect(host, mode, known, enc.stdin)
        finally:
            enc.stdin.close()
        check(enc.wait() == 0, 'encryption failed')
        out.flush()
        os.fsync(out.fileno())


def validate_base(tar):
    files = {}
    wal = set()
    manifest = None
    for member in tar:
        check('..' not in Path(member.name).parts and not member.name.startswith('/') and
              (member.isfile() or member.isdir()), 'unsafe base')
        if member.isdir():
            continue
        check(member.name not in files, 'duplicate member')
        if member.name == 'backup_manifest':
            check(manifest is None, 'duplicate manifest')
            manifest = tar.extractfile(member).read()
        elif re.fullmatch('pg_wal/' + RX, member.name):
            check(member.size == SEG, 'WAL truncated')
            wal.add(member.name[7:])
        else:
            files[member.name] = (member.size, digest(tar.extractfile(member)))
    meta = json.loads(manifest)
    check(hashlib.sha256(manifest[:manifest.rfind(b'\n"Manifest-Checksum"')+1]).hexdigest()
          == meta['Manifest-Checksum'], 'bad manifest')
    for row in meta['Files']:
        check(row['Checksum-Algorithm'] == 'SHA256' and files.pop(row['Path']) ==
              (row['Size'], row['Checksum']), 'file mismatch')
    check(not files and 'global/pg_control' in {r['Path'] for r in meta['Files']}, 'unexpected base')
    span, = meta['WAL-Ranges']
    def segment(lsn):
        hi, lo = lsn.split('/')
        return int(hi, 16)*256 + int(lo, 16)//SEG
    start, end = segment(span['Start-LSN']), segment(span['End-LSN'])
    check(0 <= end - start < 1024 and wal == {filename(span['Timeline'], i) for i in range(start, end+1)},
          'incomplete base WAL')
    return dict(timeline=span['Timeline'], end=end, files=len(meta['Files']))


def filename(timeline, n):
    return f'{timeline:08X}{n//256:08X}{n%256:08X}'


def validate_batch(tar):
    sums = json.load(tar.extractfile('checks.json'))
    check(len(tar.getmembers()) == len(sums)+1, 'unexpected batch entries')
    for name, sha in sums.items():
        check(re.fullmatch(RX + r'(?:\.partial)?', name) and tar.getmember(name).isfile()
              and tar.getmember(name).size == SEG and digest(tar.extractfile(name)) == sha, 'bad segment')
    return sums


def sequence(base, complete, partial):
    last = base['end']
    for name in sorted(complete):
        check(name == filename(base['timeline'], number(name)), 'timeline changed')
        if number(name) > base['end']:
            check(number(name) == last+1, 'WAL gap')
            last += 1
    if partial:
        check(partial == filename(base['timeline'], last+1) + '.partial', 'partial WAL gap')
    return last


def pull(host):
    now = int(time.time())
    check(shutil.disk_usage(STORE).free > 10*GIB, 'not enough disk')
    receipt = STORE / 'receipt.json'
    state = json.loads(receipt.read_text()) if receipt.exists() else {}
    stamp = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    if not state or age(state['base'], now) >= 4*86400 or (STORE / 'REBASE').exists():
        last_attempt = STORE/'last-attempt'
        if last_attempt.exists() and now - last_attempt.stat().st_mtime < 6*3600:
            check(state and not (STORE/'REBASE').exists(), 'base backup retry deferred')
        else:
            last_attempt.touch()
            return pull_base(host, stamp)
    pull_batch(host, stamp, state)


def pull_base(host, stamp):
    with tempfile.TemporaryDirectory(dir=STORE) as tmp:
        stage = Path(tmp)
        incoming = stage / 'base.cms'
        receive(host, 'base', [], incoming)
        with archive(incoming) as tar:
            state = validate_base(tar)
        state.update(base=stamp, sha=checksum(incoming), completed={}, batches={}, partial=None)
        atomic(stage/'manifest.json', state)
        stage.rename(STORE / stamp)
    pull_batch(host, stamp, state)


def pull_batch(host, stamp, state):
    receipt = STORE / 'receipt.json'
    root = STORE / state['base']
    check(re.fullmatch(STAMP, state['base']) and not root.is_symlink() and
          (root/'base.cms').is_file(), 'missing base')
    for name, info in state['batches'].items():
        check(re.fullmatch(STAMP, name) and (root/(name+'.cms')).stat().st_size == info['bytes'],
              'missing batch')
    with tempfile.TemporaryDirectory(dir=STORE) as tmp:
        incoming = Path(tmp)/'batch.cms'
        receive(host, 'pull', list(state['completed']), incoming)
        with archive(incoming) as tar:
            sums = validate_batch(tar)
        partials = [name for name in sums if name.endswith('.partial')]
        check(len(partials) <= 1, 'multiple incomplete files')
        complete = {k: v for k, v in sums.items() if not k.endswith('.partial')}
        state['completed'].update(complete)
        part = next(iter(partials), None)
        check(not state.get('pending') or state['pending'] == part
              or state['pending'][:24] in complete, 'lost partial WAL')
        state['last'] = sequence(state, state['completed'], part)
        old = state['partial']
        if complete or part:
            path = root / (stamp+'.cms')
            check(not path.exists(), 'timestamp collision')
            state['batches'][stamp] = dict(sha=checksum(incoming), bytes=incoming.stat().st_size,
                                           full=bool(complete))
            incoming.rename(path)
        state['partial'] = stamp if part else None
        stale = old if old and not state['batches'][old]['full'] else None
        if stale:
            del state['batches'][stale]
        state.update(time=int(time.time()), pending=part)
        atomic(root/'manifest.json', state)
        atomic(receipt, state)
        if stale:
            (root/(stale+'.cms')).unlink()
        if (STORE/'REBASE').exists():
            (STORE/'REBASE').unlink()
    connect(host, 'ack', state['completed'], subprocess.DEVNULL)
    rotate()


def rotate():
    if (STORE/'PAUSE').exists():
        return
    points = sorted(p for p in STORE.iterdir() if re.fullmatch(STAMP, p.name)
                    and not p.is_symlink() and (p/'manifest.json').is_file())
    valid = [p for p in points if json.loads((p/'manifest.json').read_text()).get('time')]
    for p in valid[:-2]:
        meta = json.loads((p/'manifest.json').read_text())
        allowed = {'manifest.json', 'base.cms'} | {s+'.cms' for s in meta['batches']}
        if not (STORE/'PAUSE').exists() and {f.name for f in p.iterdir()} == allowed:
            for newer in valid[-2:]:
                info = json.loads((newer/'manifest.json').read_text())
                check(checksum(newer/'base.cms') == info['sha'], 'base damaged')
                for stamp, batch in info['batches'].items():
                    check(checksum(newer/(stamp+'.cms')) == batch['sha'], 'batch damaged')
            shutil.rmtree(p)


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--host', required=True)
    os.umask(0o077)
    STORE.mkdir(mode=0o700, exist_ok=True)
    check(not STORE.is_symlink() and STORE.stat().st_mode & 0o077 == 0, 'unsafe destination')
    with (STORE/'.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        pull(args.parse_args().host)
