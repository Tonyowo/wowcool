# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
"""Read-only SSH export. Send stdout ONLY to the encrypted offsite receiver."""
import concurrent.futures as futures
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tarfile
import tempfile

HOME = Path.home()
OPS = HOME / 'wowcool-prep/rc2'
DAILY = HOME / 'misskey-backups/daily'
STAMP = r'[0-9]{8}T[0-9]{6}Z'
NAMES = ['db.dump', 'runtime.tar.gz', 'redis.rdb', 'old-code']


def query(sql):
    import yaml
    db = yaml.safe_load((OPS / 'launch/production.yml').read_bytes())['db']
    if db['host'] not in ('localhost', '127.0.0.1', '::1') or int(db['port']) != 5432:
        raise ValueError('unexpected database')
    env = dict(os.environ, PGHOST=db['host'], PGPORT='5432', PGDATABASE=db['db'],
               PGUSER=db['user'], PGPASSWORD=db['pass'], PGCONNECT_TIMEOUT='5',
               PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=1500')
    return json.loads(subprocess.check_output(['psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', sql], env=env))


def put(tar, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = 0o600
    tar.addfile(info, io.BytesIO(data))


def inventory(client, bucket):
    records = {}
    for page in client.get_paginator('list_objects_v2').paginate(Bucket=bucket):
        for obj in page.get('Contents', []):
            row = [obj['Key'], obj['ETag'], obj['Size'], obj['LastModified'].isoformat()]
            key = hashlib.sha256(json.dumps(row).encode()).hexdigest()
            if key in records:
                raise ValueError('duplicate object')
            records[key] = row
    if not records:
        raise ValueError('empty bucket')
    return records


def media(known):
    import boto3
    from botocore.config import Config
    m = query('SELECT row_to_json(t) FROM (SELECT "objectStorageBucket" bucket, '
              '"objectStorageEndpoint" endpoint,"objectStorageAccessKey" ak,'
              '"objectStorageSecretKey" sk,"objectStorageRegion" region FROM meta) t')
    if not re.fullmatch('[a-f0-9]{32}[.]r2[.]cloudflarestorage[.]com', m['endpoint']):
        raise ValueError('unknown origin')
    client = boto3.client('s3', endpoint_url='https://' + m['endpoint'],
                          region_name=m['region'] or 'auto', aws_access_key_id=m['ak'],
                          aws_secret_access_key=m['sk'], config=Config(connect_timeout=8, read_timeout=60,
                          retries={'mode': 'standard', 'max_attempts': 4}, s3={'addressing_style': 'path'}))
    bucket = m['bucket']
    objects = inventory(client, bucket)

    def fetch(uid):
        key, etag, size, _ = objects[uid]
        res = client.get_object(Bucket=bucket, Key=key, IfMatch=etag)
        sha = hashlib.sha256()
        md = hashlib.md5(usedforsecurity=False)
        tmp = tempfile.SpooledTemporaryFile(max_size=2**20)
        with res['Body'] as body:
            for data in iter(lambda: body.read(262144), b''):
                tmp.write(data)
                sha.update(data)
                md.update(data)
        if tmp.tell() != size or (re.fullmatch('"[a-f0-9]{32}"', etag) and etag != '"' + md.hexdigest() + '"'):
            raise ValueError('object mismatch')
        headers = {k: res[k] for k in ('ContentType', 'ContentDisposition', 'Metadata', 'CacheControl',
                   'ContentEncoding', 'ContentLanguage') if k in res}
        tmp.seek(0)
        return tmp, sha.hexdigest(), headers

    todo = iter(sorted(objects.keys() - known))
    with tarfile.open(mode='w|', fileobj=sys.stdout.buffer, bufsize=262144) as tar, futures.ThreadPoolExecutor(4) as pool:
        pending = {}
        while True:
            while len(pending) < 4:
                uid = next(todo, None)
                if not uid:
                    break
                pending[pool.submit(fetch, uid)] = uid
            if not pending:
                break
            for job in futures.wait(pending, return_when=futures.FIRST_COMPLETED).done:
                uid = pending.pop(job)
                tmp, sha, headers = job.result()
                with tmp:
                    info = tarfile.TarInfo(uid)
                    info.size = objects[uid][2]
                    info.mode = 0o600
                    tar.addfile(info, tmp)
                objects[uid].extend([sha, headers])
        put(tar, 'inventory.json', json.dumps(objects).encode())


def latest():
    return max(d.name for d in DAILY.iterdir() if re.fullmatch(STAMP, d.name) and
               not d.is_symlink() and (d / '.rc2-managed').is_file())


def references(dump):
    # COPY text stores UUID object keys without escapes. Reject unexpected layouts.
    cols = None
    keys = set()
    with subprocess.Popen(['pg_restore', '--data-only', '-t', 'drive_file', '-f', '-', dump],
                          stdout=subprocess.PIPE) as proc:
        for line in proc.stdout:
            if line.startswith(b'COPY public.drive_file ('):
                cols = line.split(b'(', 1)[1].split(b')')[0].decode().replace('"', '').split(', ')
                host, internal, link, *indexes = [cols.index(col) for col in
                    ['userHost', 'storedInternal', 'isLink', 'accessKey', 'thumbnailAccessKey', 'webpublicAccessKey']]
            elif line.startswith(b'\\.'):
                cols = None
            elif cols:
                row = line.rstrip(b'\n').split(b'\t')
                if row[internal] == b't':
                    raise ValueError('additional local storage requires backup')
                if row[host] == b'\\N' and row[link] == b'f':
                    if row[indexes[0]] == b'\\N':
                        raise ValueError('missing original')
                    keys.update(row[i].decode() for i in indexes if row[i] != b'\\N')
        if proc.wait() or not keys:
            raise ValueError('drive inventory failed')
    return sorted(keys)


def snapshot(stamp):
    if not re.fullmatch(STAMP, stamp):
        raise ValueError('bad timestamp')
    root = DAILY / stamp
    if root.is_symlink() or not (root / '.rc2-managed').is_file():
        raise ValueError('unmanaged snapshot')
    revision = (root / 'old-code').read_text().strip()
    if not re.fullmatch('[0-9a-f]{40}', revision):
        raise ValueError('no release reference')
    pilot = HOME / '.local/share/wowcool-rss-pilot'
    with tempfile.TemporaryDirectory(dir=HOME / 'misskey-backups') as temp:
        work = Path(temp)
        with sqlite3.connect((pilot / 'inbox.sqlite3').as_uri() + '?mode=ro', uri=True) as src, \
                sqlite3.connect(work / 'inbox.sqlite3') as dst:
            src.backup(dst, pages=128)
            if dst.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                raise ValueError('inconsistent RSS backup')
        src.close()
        dst.close()
        subprocess.run(['git', '-C', HOME / 'misskey', 'archive', '--format=tar.gz',
                        '-o', work / 'source.tar.gz', revision], check=True)
        with tarfile.open(mode='w|', fileobj=sys.stdout.buffer, bufsize=262144) as tar:
            put(tar, 'required.json', json.dumps(references(root / 'db.dump')).encode())
            for name in NAMES + ['SHA256SUMS']:
                path = root / name
                if not path.is_file() or path.is_symlink():
                    raise ValueError('missing file')
                tar.add(path, name)
            tar.add(work / 'source.tar.gz', 'source.tar.gz')
            tar.add(work / 'inbox.sqlite3', 'rss/inbox.sqlite3')
            for name in ['supervisor.sh', 'sources.json', 'collect.py', 'extra_sources.py',
                         'official_sources.py', 'publisher/publish.py']:
                tar.add(pilot / name, 'rss/' + name)
            for srcfile in ['/etc/systemd/system/wowcool-origin.service', '/etc/wowcool-origin.nft',
                            OPS / 'daily.sh', OPS / 'retention/backup_retention.py', OPS / 'retention/disk_watch.py']:
                tar.add(srcfile, 'ops/' + Path(srcfile).name)
            put(tar, 'ops/crontab', subprocess.check_output(['crontab', '-l']))
            put(tar, 'complete', stamp.encode())


if __name__ == '__main__':
    os.umask(0o077)
    try:
        args = json.load(sys.stdin)
        if args['task'] == 'media':
            media(set(args['known']))
        elif args['task'] == 'latest':
            print(latest())
        elif args['task'] == 'snapshot':
            snapshot(args['stamp'])
        else:
            raise ValueError('invalid operation')
    except Exception as exc:
        print('export failed:', type(exc).__name__, getattr(exc, 'response', {}).get('Error', {}).get('Code', ''), file=sys.stderr)
        sys.exit(1)
