# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
"""Pull one daily recovery point over SSH. Keep the private key on the receiving host."""
import argparse
import base64
import contextlib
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
import tarfile
import tempfile
import time

from recovery_export import NAMES, STAMP

ROOT = Path.home() / 'WowCool-Backups/daily-v1'
KEY = ROOT.parent / 'keys'
SSL = '/opt/homebrew/bin/openssl'
HEX = '[a-f0-9]{64}'
GIB = 1024**3


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(stream, out=None):
    sha = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b''):
        sha.update(chunk)
        if out:
            out.write(chunk)
    return sha.hexdigest()


def checksum(path):
    check(path.is_file() and not path.is_symlink(), 'missing or unsafe file')
    with path.open('rb') as f:
        return digest(f)


def remote(host, payload, out):
    check(re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9.@_-]*', host), 'invalid host')
    script = base64.b64encode(Path(__file__).with_name('recovery_export.py').read_bytes()).decode()
    cmd = ['ssh', '-T', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=15',
           '-oServerAliveInterval=20', '-oServerAliveCountMax=3', host,
           f'''nice -n 16 ionice -c 3 python3 -B -c 'exec(__import__("base64").b64decode("{script}"))' ''']
    return subprocess.run(cmd, input=json.dumps(payload).encode(), stdout=out, check=True, timeout=3600).stdout


def receive(host, payload, dest):
    with dest.open('xb') as out, subprocess.Popen([
            SSL, 'cms', '-encrypt', '-binary', '-stream', '-aes-256-gcm', '-outform', 'DER',
            KEY / 'recipient.crt'], stdin=subprocess.PIPE, stdout=out) as enc:
        try:
            remote(host, payload, enc.stdin)
        finally:
            enc.stdin.close()
        check(enc.wait() == 0, 'encryption failed')
        out.flush()
        os.fsync(out.fileno())


@contextlib.contextmanager
def archive(path):
    # Never extract unauthenticated CMS output. Consume the entire envelope first.
    with tempfile.TemporaryFile(dir=path.parent) as f:
        subprocess.run([SSL, 'cms', '-decrypt', '-binary', '-inform', 'DER', '-recip',
                        KEY / 'recipient.crt', '-inkey', KEY / 'recovery.key', '-in', path],
                       stdin=subprocess.DEVNULL, stdout=f, check=True)
        f.seek(0)
        with tarfile.open(fileobj=f, mode='r:*') as tar:
            yield tar


def verify_snapshot(tar, stamp):
    names = tar.getnames()
    check(len(names) == len(set(names)) and all(i.isfile() and not i.name.startswith('/') and
          '..' not in Path(i.name).parts for i in tar), 'unsafe archive')
    check(tar.extractfile('complete').read() == stamp.encode(), 'wrong snapshot')
    sums = ''.join(digest(tar.extractfile(name)) + '  ' + name + '\n' for name in NAMES)
    check(sums.encode() == tar.extractfile('SHA256SUMS').read(), 'core checksum mismatch')
    for name in ['source.tar.gz', 'rss/inbox.sqlite3', 'ops/crontab']:
        check(tar.getmember(name).size > 0, 'missing recovery payload')
    return tar.extractfile('old-code').read().decode().strip()


def media_index(tar, previous, stamp):
    rows = json.load(tar.extractfile('inventory.json'))
    expected = {'inventory.json'}
    check(rows, 'empty inventory')
    for uid, row in rows.items():
        check(re.fullmatch(HEX, uid) and hashlib.sha256(json.dumps(row[:4]).encode()).hexdigest() == uid,
              'invalid object id')
        if len(row) == 4:
            check(uid in previous and previous[uid][:4] == row, 'missing base object')
            rows[uid] = previous[uid]
            continue
        check(len(row) == 6 and re.fullmatch(HEX, row[4]), 'invalid object metadata')
        info = tar.getmember(uid)
        check(info.isfile() and info.size == row[2], 'wrong object length')
        expected.add(uid)
        actual = digest(tar.extractfile(info))
        check(actual == row[4], 'object checksum mismatch')
        row.append(stamp)
    check(len(tar.getmembers()) == len(expected) and set(tar.getnames()) == expected, 'unexpected object')
    return rows


def points(root):
    return sorted(p.name for p in root.iterdir() if re.fullmatch(STAMP, p.name)
                  and not p.is_symlink() and (p / 'ready.json').is_file())


def load(root, stamp):
    check(re.fullmatch(STAMP, stamp), 'bad recovery point')
    path = root / stamp
    check(not path.is_symlink(), 'unsafe point')
    info = json.loads((path / 'ready.json').read_bytes())
    for name in ['snapshot.cms', 'media.cms']:
        check(checksum(path / name) == info[name], 'corrupt envelope')
    return info


def chain(root, stamp, verified=None):
    seq = []
    while stamp:
        check(len(seq) < 7 and stamp not in seq, 'invalid chain')
        seq.append(stamp)
        stamp = (verified[stamp] if verified is not None else load(root, stamp))['parent']
    return seq[::-1]


def verify(root, stamp, dest=None):
    seq = chain(root, stamp)
    with archive(root / stamp / 'snapshot.cms') as tar:
        revision = verify_snapshot(tar, stamp)
        required = json.load(tar.extractfile('required.json'))
        if dest:
            for member in tar:
                path = dest / member.name
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open('xb') as out:
                    digest(tar.extractfile(member), out)
    rows = {}
    for item in seq:
        with archive(root / item / 'media.cms') as tar:
            rows = media_index(tar, rows, item)
    coverage(required, rows)
    if dest:
        media = dest / 'objects'
        media.mkdir()
        for item in seq:
            with archive(root / item / 'media.cms') as tar:
                for uid, row in rows.items():
                    if row[6] == item:
                        with (media / uid).open('xb') as out:
                            check(digest(tar.extractfile(uid), out) == row[4], 'restore mismatch')
        (dest / 'objects.json').write_text(json.dumps(rows))
    print(stamp, revision[:10], 'objects', len(rows), 'bytes', sum(r[2] for r in rows.values()), 'layers', len(seq))
    return rows


def coverage(required, rows):
    keys = {row[0] for row in rows.values()}
    check(len(keys) == len(rows), 'duplicate bucket key')
    check(required and not set(required).difference(keys), 'snapshot references unavailable media')


def publish(root, stage, stamp, previous, parent):
    with archive(stage / 'snapshot.cms') as tar:
        revision = verify_snapshot(tar, stamp)
        required = json.load(tar.extractfile('required.json'))
    with archive(stage / 'media.cms') as tar:
        rows = media_index(tar, previous, stamp)
    coverage(required, rows)
    manifest = {name: checksum(stage / name) for name in ('snapshot.cms', 'media.cms')}
    manifest.update(parent=parent, revision=revision, objects=len(rows), required=len(required))
    with (stage / 'ready.json').open('x') as f:
        json.dump(manifest, f)
        f.flush()
        os.fsync(f.fileno())
    check(not (root / stamp).exists(), 'existing recovery point')
    stage.rename(root / stamp)
    print('verified', stamp, 'required', len(required), 'objects', len(rows),
          'new', len(rows.keys() - previous.keys()))


def expire(root):
    # Only prune complete generations, retaining at least seven points and two full bases.
    stamps = points(root)
    verified = {s: load(root, s) for s in stamps}
    bases = [s for s in stamps if verified[s]['parent'] is None]
    if len(stamps) <= 7 or len(bases) <= 2 or (root / 'PAUSE').exists():
        return
    boundary = min(bases[-2], chain(root, stamps[-7], verified)[0])
    keep = {s for s in stamps if s >= boundary or (root / s / '.keep').exists()}
    for s in list(keep):
        keep.update(chain(root, s, verified))
    for s in reversed(stamps):
        if s in keep:
            continue
        path = root / s
        check({p.name for p in path.iterdir()} == {'media.cms', 'snapshot.cms', 'ready.json'},
              'unexpected files; rotation stopped')
        if (root / 'PAUSE').exists() or (path / '.keep').exists():
            break
        shutil.rmtree(path)


def backup_day(stamp):
    return (dt.datetime.strptime(stamp, '%Y%m%dT%H%M%SZ') + dt.timedelta(hours=4)).date()


def pull(root, host):
    stamps = points(root)
    stamp = remote(host, {'task': 'latest'}, subprocess.PIPE).decode().strip()
    check(re.fullmatch(STAMP, stamp), 'bad timestamp')
    age = time.time() - dt.datetime.strptime(stamp, '%Y%m%dT%H%M%SZ').replace(tzinfo=dt.timezone.utc).timestamp()
    check(0 <= age < 30 * 3600, 'server backup stale')
    parent = stamps[-1] if stamps else None
    if parent:
        check(stamp >= parent, 'server clock or backup regressed')
        if backup_day(stamp) == backup_day(parent):
            chain(root, parent)
            print('verified current chain', parent, 'UTC check', dt.datetime.now(dt.timezone.utc).isoformat())
            return
        if len(chain(root, parent)) >= 7:
            parent = None
    check(shutil.disk_usage(root).free > 8 * GIB, 'insufficient offsite storage')
    previous = verify(root, parent) if parent else {}
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        stage = Path(tmp)
        receive(host, {'task': 'snapshot', 'stamp': stamp}, stage / 'snapshot.cms')
        receive(host, {'task': 'media', 'known': list(previous)}, stage / 'media.cms')
        publish(root, stage, stamp, previous, parent)
    expire(root)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--host')
    parser.add_argument('--verify', metavar='STAMP')
    parser.add_argument('--restore', type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    ROOT.mkdir(parents=True, exist_ok=True)
    check(not ROOT.is_symlink() and ROOT.stat().st_mode & 0o077 == 0, 'unsafe directory')
    with (ROOT / '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.verify:
            check(re.fullmatch(STAMP, args.verify), 'invalid stamp')
            if args.restore:
                check(not args.restore.exists() and not args.restore.is_symlink(), 'destination already exists')
                with tempfile.TemporaryDirectory(dir=args.restore.parent) as tmp:
                    verify(ROOT, args.verify, Path(tmp))
                    Path(tmp).rename(args.restore)
            else:
                verify(ROOT, args.verify)
        else:
            check(args.host and not args.restore, 'need --host or --verify')
            pull(ROOT, args.host)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Offsite check failed:', type(error).__name__, str(error) if isinstance(error, ValueError) else '',
              file=sys.stderr)
        sys.exit(1)
