# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
"""Opportunistic encrypted mirror. No remote segment deletion or new physical backup."""
import argparse
import fcntl
import gzip
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time

from recovery_vault import valid
from recovery_wal import validate_base, STORE, sequence, receive, validate_batch
from recovery_watch import atomic
from offsite import archive, checksum, check, digest as hash_stream, GIB, KEY, SSL


def fetch(host, name, dest=None, receipt=None):
    check(re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9.@_-]*', host), 'invalid host')
    if receipt:
        command = 'python3 -B recovery_vault.py mirror'
    else:
        check(name == 'status.json' or valid(name), 'invalid filename')
        command = 'nice -n 16 ionice -c 3 cat vault/' + name
    return subprocess.run(['ssh', '-T', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes',
                           '-oConnectTimeout=15', '-oServerAliveInterval=20', '-oServerAliveCountMax=3',
                           host, 'cd ~/wowcool-prep/rc2/recovery && ' + command],
                          input=json.dumps(receipt).encode(), stdout=dest or subprocess.PIPE,
                          check=True, timeout=1200).stdout


def mirror(host):
    meta = json.loads(fetch(host, 'status.json'))
    check(not meta.get('error') and abs(time.time()-meta['checked']) < 1200, 'source stale')
    base = meta['bases'][-1]
    root = STORE/'mirror'
    root.mkdir(mode=0o700, exist_ok=True)
    check(not root.is_symlink() and root.stat().st_mode & 0o077 == 0, 'unsafe mirror')
    check(shutil.disk_usage(root).free > 10*GIB, 'low space')
    required = {b['file']: b['sha'] for b in meta['bases']}
    required.update({k+'.cms': v['sha'] for k,v in meta['wal'].items()})
    path = root/'verified.json'
    saved = json.loads(path.read_bytes()) if path.exists() else {}
    files = {}
    with tempfile.TemporaryDirectory(dir=root) as temp:
        for name, digest in required.items():
            check(valid(name), 'bad name')
            dest = root/name
            prior = saved.get('files', {}).get(name)
            check(not dest.is_symlink(), 'unsafe file')
            if dest.is_file() and prior == [digest, dest.stat().st_size, dest.stat().st_mtime_ns]:
                files[name] = prior
                continue
            staged = Path(temp)/name
            if dest.is_file() and checksum(dest) == digest:
                os.link(dest, staged)
            else:
                with staged.open('xb') as out:
                    fetch(host, name, out)
                    out.flush()
                    os.fsync(out.fileno())
                check(checksum(staged) == digest, 'checksum mismatch')
            if name.startswith('base-'):
                with archive(staged) as tar:
                    info = validate_base(tar)
                if name == base['file']:
                    meta['verified_base'] = info
            else:
                with tempfile.TemporaryFile(dir=root) as f:
                    subprocess.run([SSL, 'cms', '-decrypt', '-binary', '-inform', 'DER', '-recip',
                                    KEY/'recipient.crt', '-inkey', KEY/'recovery.key', '-in', staged],
                                   stdout=f, check=True)
                    f.seek(0)
                    with gzip.GzipFile(fileobj=f) as data:
                        check(hash_stream(data) == meta['wal'][name[:-4]]['raw'], 'bad WAL')
            staged.replace(dest)
            files[name] = [digest, dest.stat().st_size, dest.stat().st_mtime_ns]
        if 'verified_base' not in meta:
            check(saved['base'] == base['sha'], 'baseline changed')
            meta['verified_base'] = saved['verified_base']
        incoming = Path(temp)/'tail.cms'
        receive(host, 'pull', list(meta['wal']), incoming)
        with archive(incoming) as tar:
            sums = validate_batch(tar)
        parts = [n for n in sums if n.endswith('.partial')]
        check(len(parts) <= 1, 'multiple partials')
        full = set(meta['wal']) | (set(sums)-set(parts))
        sequence(meta['verified_base'], full, next(iter(parts), None))
        tail = 'tail-' + checksum(incoming) + '.cms'
        incoming.replace(root/tail)
        now = int(time.time())
        atomic(root/'manifest.json', dict(source=meta, tail=tail, time=now))
        atomic(path, dict(files=files, base=base['sha'], verified_base=meta['verified_base'], tail=tail))
        if not (root/'PAUSE').exists():
            for name in set(saved.get('files', {}))-set(files):
                if valid(name) and (root/name).is_file() and checksum(root/name) == saved['files'][name][0]:
                    (root/name).unlink()
            old = saved.get('tail', '')
            if old != tail and re.fullmatch('tail-[0-9a-f]{64}[.]cms', old):
                (root/old).unlink(missing_ok=True)
        fetch(host, '', receipt={'sha': base['sha']})
        print('mirrored', len(files), 'files,', len(sums), 'tail segments')


if __name__ == '__main__':
    os.umask(0o077)
    args = argparse.ArgumentParser()
    args.add_argument('--host', required=True)
    STORE.mkdir(mode=0o700, exist_ok=True)
    with (STORE/'mirror.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        mirror(args.parse_args().host)
