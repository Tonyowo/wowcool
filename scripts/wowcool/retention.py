# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only

"""Retention for the wowcool rc2 incremental Vite deployment layout. Dry by default."""
import argparse
import fcntl
import hashlib
import json
import os
import re
import stat
import subprocess
import tarfile
import time
from pathlib import Path

DAY = 86400
GRACE = 7 * DAY
ANCHOR = '73b50769a408aa3ca6981c74f5dba933791896418eaccd2818e708557c61974c'
P = Path.home() / 'wowcool-prep/rc2'
V = Path.home() / 'wowcool-releases/home-local-20261219T204318Z/built/_frontend_vite_'
BATCH = 30000
TEMP_GRACE = 6 * 3600
COMPRESSED_GRACE = 2 * DAY
BASE_INVENTORY = 'c804ece12df1e238cddd85c7dcf2687d3544d22a83771a7d746541d5baffa188'
# Fixed snapshot of the previous release root, never collect or compact these.
LEGACY = frozenset('''
align-1218 archive-1217 auth-1219b cast-1218 compose-1217 creation-1218 daily-1218
ep-1218 feed-1218 feedback-1218 fine-1218 gate-1218 genre-1218 genre2-1218 govern-1218
groups-1218 icons-1218 limited-1218 nav-final-1218 polish-1217 post-tools-1218 prefs-1218
profile-1218 publictest-1219 quick-icons-1217 rest-1218 review-1218 review2-1218
sidebar-1218 simple-1218 skin-1218 social-1218 social2-1218 staticnav-1218 theme-1217
unified-b1061c198d65 welcome-1218
'''.split())
LEGACY_HASH = '43a28e4fc912d3f903c98c2d3ce0fb1d1ff780121b29aa71b561b5415d88b9e1'
CATALOG = 'catalog-' + ANCHOR + '.json'


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check(path):
    s = path.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid == os.getuid()
            and path.parent.resolve() == path.parent, f'unsafe file {path}')
    return s


def stamp(path):
    s = check(path)
    return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_nlink


def read(path):
    check(path)
    return path.read_bytes()


def indexes(root):
    files = [*root.glob('*/candidate/old.json'), *root.glob('*/candidate/new.json'), *root.glob('*/candidate/manifest.json'),
             *root.glob('*/previous-manifest.json'), *root.glob('*/activation.log')]
    return {p: stamp(p) for p in files}


def open_files():
    # A short-lived process can become unreadable during exec/exit. Always
    # repeat the full scan, and fail closed if access remains denied.
    for attempt in range(3):
        try:
            return scan_open_files()
        except PermissionError:
            if attempt == 2:
                raise
            time.sleep(0.2)


def scan_open_files():
    result = set()
    for proc in Path('/proc').glob('[0-9]*'):
        try:
            if proc.stat().st_uid != os.getuid():
                continue
            for fd in (proc / 'fd').iterdir():
                try:
                    result.add(os.readlink(fd))
                except FileNotFoundError:
                    pass
        except (FileNotFoundError, ProcessLookupError):
            pass
        except PermissionError:
            # Non-dumpable login helpers have user-owned /proc entries.
            # Never ignore an unreadable application process.
            if (proc / 'comm').read_text().strip() not in {'(sd-pam)', 'sshd'}:
                raise
    return result


def online(entry):
    pid = subprocess.check_output(['systemctl', 'show', 'misskey', '-p', 'MainPID',
                                   '--value'], timeout=5).strip()
    require(int(pid) > 1 and Path(f'/proc/{int(pid)}/cwd').resolve()
            == V.parents[1] / 'packages/backend', 'service root changed')
    page = subprocess.check_output(['curl', '-fsS', '--max-time', '6', '-H',
                                    'Host: wowcool.moe', 'http://127.0.0.1:3000/'])
    require(f'CLIENT_ENTRY = "{entry}"'.encode() in page, 'unexpected live entry')
    if entry.startswith('scripts/wc-'):
        verify_page_map(page, json.loads(read(V / 'manifest.json'))['src/_boot_.ts'])
    return pid


def verify_page_map(page, boot):
    # Never retire old resources while an old HTML renderer is still running.
    before = page.partition(b'CLIENT_ENTRY = ')[0]
    maps = re.findall(rb'<script type="importmap">(.+?)</script>', before, re.S)
    require(len(maps) == 1 and boot.get('wowcoolImports') and
            json.loads(maps[0]) == {'imports': boot['wowcoolImports']}, 'unexpected live import map')


def base(k):
    return k[:-3] if k.endswith(('.gz', '.br')) else k


def inventory(directory, previous=False):
    c = directory / 'candidate'
    data = read(c / ('old.json' if previous else 'new.json'))
    files = json.loads(data)
    manifest = read(directory / 'previous-manifest.json' if previous else c / 'manifest.json')
    require(files['manifest.json'] == digest(manifest), 'manifest mismatch')
    entry = json.loads(manifest)['src/_boot_.ts']['file']
    require(entry.startswith('scripts/') and entry in files, 'entry missing')
    for key, value in files.items():
        require(re.fullmatch(r'[\w.-]+(?:/[\w.-]+)?', key) and '..' not in key
                and base(key) in files and ((key != base(key) and value is True)
                or (isinstance(value, str) and re.fullmatch('[0-9a-f]{64}', value))),
                f'invalid inventory: {directory.name}')
    return files, entry, digest(data)


def archive_hashes(directory):
    archive = directory / 'new.xz'
    if not archive.exists():
        archive = directory / 'final/new.xz'
    check(archive)
    hashes = {}
    # Stream only. Never extract a path supplied by a tar header.
    with tarfile.open(archive, 'r|xz') as t:
        for item in t:
            if item.name.endswith(('.css', '.js')):
                require(item.name not in hashes, 'duplicate archive path')
                if item.isfile():
                    hashes[item.name] = digest(t.extractfile(item).read())
                elif item.islnk():
                    require(item.linkname in hashes, 'unknown archive link')
                    hashes[item.name] = hashes[item.linkname]
    return hashes


UPLOAD_FILES = frozenset({'candidate/manifest.json', 'candidate/new.json', 'candidate/old.json',
                          'previous-manifest.json', 'new.xz', 'runtime.tgz'})


def parts_match(directory, stamps):
    for archive in (directory / 'new.xz', directory / 'source.tar.gz'):
        if not archive.exists() or check(archive).st_size != sum(st[2] for _, st in stamps):
            continue
        with archive.open('rb') as full:
            for path, st in stamps:
                if stamp(path) != st:
                    return False
                with path.open('rb') as part:
                    if any(full.read(len(chunk)) != chunk for chunk in iter(lambda: part.read(1024 * 1024), b'')):
                        break
            else:
                return not full.read(1)
    return False


TRANSPORT = ('package.tar', 'upload.tar')
CONTROL_FILES = {'common', 'switch.sh', 'exchange.py', 'policies', 'RELEASE_SHA',
                 'files', 'newpolicies', 'backup-id', 'stage-measured.mjs'}


def control_member(name):
    # New deployments use one CONTROL index, including tools and localized assets.
    return (name in UPLOAD_FILES | CONTROL_FILES or
            name in {'documents.sha', 'guard', 'release.bundle', 'runtime-files', 'static-files',
                     'standby', 'verify.sh', 'bin.tgz', 'static/built/_sw_dist_/sw.js'} or
            re.fullmatch(r'tools/[a-z][a-z0-9_.-]*\.(?:py|sh|mjs)', name) or
            re.fullmatch(r'static/built/_frontend_dist_/locales/(?:zh-CN|zh-TW|ja-JP|en-US)\.[0-9.]+\.json', name) or
            re.fullmatch(r'static/packages/i18n/built/(?:locales/ja-JP\.yml|(?:autogen/locale|custom-locale-overrides)\.(?:d\.ts|js|js\.map))', name))


def redundant_upload(directory, filename='package.tar'):
    """Verify the full envelope, including deployment controls, without extraction."""
    if filename not in TRANSPORT:
        return False
    path = directory / filename
    expected = {}
    for index in ('CHECKSUMS', 'CONTROL'):
        if not (directory / index).exists():
            if index == 'CONTROL' or (filename == 'upload.tar' and (directory / 'CONTROL').is_file()):
                continue
            return False
        data = read(directory / index)
        for line in data.decode().splitlines():
            sha, sep, name = line.partition('  ')
            if (not sep or not control_member(name) or name in expected
                    or not re.fullmatch('[0-9a-f]{64}', sha)):
                return False
            expected[name] = sha
        expected[index] = digest(data)
    if not (UPLOAD_FILES - {'runtime.tgz'}).issubset(expected) or not all((directory / k).exists() for k in expected):
        return False
    # Some older Mac uploads include a separately extracted AppleDouble file.
    extras = {str(Path(k).with_name('._' + Path(k).name)) for k in expected}
    folders = {str(parent) for k in expected for parent in Path(k).parents}
    check(path)
    with tarfile.open(path, 'r:') as archive:
        for member in archive:
            name = member.name.removeprefix('./')
            if member.isdir() and name in folders and not member.size:
                continue
            if name in extras:
                extra = directory / name
                if not extra.exists() or member.size > 65536:
                    return False
                expected[name] = digest(read(extra))
                extras.remove(name)
            if name not in expected or not member.isfile() or member.issparse():
                return False
            local = directory / name
            if check(local).st_size != member.size:
                return False
            sha = hashlib.sha256()
            with local.open('rb') as source, archive.extractfile(member) as copy:
                while chunk := source.read(1024 * 1024):
                    if copy.read(len(chunk)) != chunk:
                        return False
                    sha.update(chunk)
            if sha.hexdigest() != expected.pop(name):
                return False
        # Do not drop a concatenated archive or any unknown trailer.
        with path.open('rb') as data:
            data.seek(archive.offset)
            if any(any(chunk) for chunk in iter(lambda: data.read(65536), b'')):
                return False
    return not expected


def probe_files(directory, backups, cutoff):
    """Only a verified, redundant trial extraction. Never touch the actual rollback tree."""
    probe = directory / 'restore-probe'
    receipt = directory / 'rollback.sha256'
    if not probe.is_dir() or probe.is_symlink() or not receipt.is_file():
        return {}
    if not re.fullmatch('[a-f0-9]{10}', directory.name) or probe.stat().st_mtime > cutoff:
        return {}
    archive = backups / f'rollback-{directory.name}.tgz'
    if not archive.is_file() or read(receipt) != f'{digest(read(archive))}  {archive}\n'.encode():
        return {}
    files = {}
    folders = set()
    # Compare every member with both the rollback bundle and the independent
    # retained file. Do not follow links or remove unexpected probe contents.
    with tarfile.open(archive, 'r:gz') as tar:
        for member in tar:
            name = member.name
            rel = Path(name)
            if (not rel.parts or rel.is_absolute() or '..' in rel.parts or str(rel) != name or
                    rel.parts[0] not in {'before', 'before.sha256', 'old-runtime.sha256',
                                         'previous-manifest.json', 'runtime-files', 'static-files',
                                         'candidate', 'compiled'}):
                return {}
            if member.isdir():
                folders.add(probe / rel)
                continue
            path = probe / rel
            original = directory / rel
            if (not member.isfile() or member.issparse() or path in files or
                    not path.is_file() or not original.is_file() or path.is_symlink() or
                    original.is_symlink() or path.resolve() != path or original.resolve() != original):
                return {}
            st = stamp(path)
            if st[4] != 1 or st[3] > cutoff * 1e9 or st[2] != member.size:
                return {}
            data = read(path)
            if data != read(original) or data != tar.extractfile(member).read():
                return {}
            files[path] = st
    if probe / 'before.sha256' not in files or not any(probe / 'before' in f.parents for f in files):
        return {}
    for path in probe.rglob('*'):
        if path.is_symlink() or (path not in files and (not path.is_dir() or
                (path not in folders and not any(path in f.parents for f in files)))):
            return {}
    return files


def clean_probe(directory, backups, cutoff, guard, apply):
    files = probe_files(directory, backups, cutoff)
    if not files:
        return
    size = sum(check(p).st_blocks for p in files) * 512
    if apply:
        guard()
        busy = open_files()
        if (os.path.lexists(directory / '.keep') or any(str(p) in busy for p in files)
                or files != probe_files(directory, backups, cutoff)):
            return
        guard()
        probe = directory / 'restore-probe'
        dirs = [p for p in probe.rglob('*') if p.is_dir() and not p.is_symlink()]
        for p, st in files.items():
            require(not os.path.lexists(directory / '.keep') and stamp(p) == st, 'changed probe')
            p.unlink()
        for path in sorted(dirs, key=lambda d: -len(d.parts)):
            path.rmdir()
        probe.rmdir()
    print('removed probe' if apply else 'redundant probe', directory.name, 'bytes', size, flush=True)


def trim_copies(vite, cold, hot, guard, apply):
    """Drop optional encodings only. Keep every original and rollback archive."""
    removed = count = blocks = 0
    seen = set(hot)
    for directory in cold:
        files, _, _ = inventory(directory)
        names = sorted(k for k in files if k not in seen and re.fullmatch(r'[\w-]+/[\w-]+\.(js|css)', k))
        seen.update(files)
        for offset in range(0, len(names), 1500):
            guard()
            pending = []
            for name in names[offset:offset + 1500]:
                raw = vite / name
                sides = []
                for ext in ('.gz', '.br'):
                    side = vite / (name + ext)
                    if files.get(name + ext) is True and os.path.lexists(side):
                        sides.append((side, stamp(side)))
                if sides and digest(read(raw)) == files[name]:
                    pending.append((raw, stamp(raw), sides))
            if pending:
                busy = open_files()
                guard()
                for raw, original, sides in pending:
                    if stamp(raw) != original or str(raw) in busy:
                        continue
                    for side, identity in sides:
                        if str(side) in busy or stamp(side)[:4] != identity[:4]:
                            continue
                        count += 1
                        if apply:
                            st = check(side)
                            side.unlink()
                            removed += 1
                            if st.st_nlink == 1:
                                blocks += st.st_blocks
                time.sleep(0.1)
        print('cold copies:', directory.name, count, 'removed:', removed, 'MiB:', blocks // 2048, flush=True)
    guard()
    return count


def run(root, vite, live, anchor, apply=False, now=None, *,
        baseline=None, legacy=(), legacy_hash=None, catalog_name='catalog.json', trim=False):
    now = time.time() if now is None else now
    state = root / 'retention'
    require(root.resolve() == root and vite.resolve() == vite
            and state.resolve() == state and not (state / 'PAUSE').exists(), 'paused or unsafe root')
    snapshot = indexes(root)
    current = digest(read(vite / 'manifest.json'))
    catalog = state / catalog_name
    if legacy:
        listing = ''.join(f'{digest(read(root / name / "candidate/new.json"))}  {name}/candidate/new.json\n'
                          for name in sorted(legacy))
        require(digest(listing.encode()) == legacy_hash, 'legacy inventory changed')
    known = json.loads(read(catalog)) if catalog.exists() else {}
    records = {}
    reuses = []
    identities = {}
    protected = set()
    for f in snapshot:
        if f.name != 'new.json':
            continue
        d = f.parent.parent
        if d.name in legacy:
            continue
        files, entry, fingerprint = inventory(d)
        log = d / 'activation.log'
        if log not in snapshot:
            # Never collect from a staged release. Protect pending assets too.
            protected.update(map(base, files))
            continue
        lines = read(log).decode().splitlines()
        require(lines.count('switched') == 1 and 'ActiveState=active' in lines
                and 'reverted' not in lines, f'ambiguous activation: {d.name}')
        prev = digest(read(d / 'previous-manifest.json'))
        key = files['manifest.json']
        activated = snapshot[log][3]
        identities[d.name] = [fingerprint, prev, key, activated]
        if prev == key:
            # A backend-only release can reuse the active build. It must not
            # consume one of the three distinct frontend rollback slots.
            reuses.append(d)
            continue
        require(key not in records, 'duplicate version')
        records[key] = (d, prev, activated / 1e9, entry)
    require(all(identities.get(k) == v for k, v in known.items()), 'deployment history changed')
    order = []
    key = current
    while True:
        require(key in records and key not in order, 'broken release chain')
        order.append(key)
        if key == anchor:
            break
        key = records[key][1]
    if baseline is not None:
        files, _, fingerprint = inventory(records[anchor][0], previous=True)
        require(fingerprint == baseline and files['manifest.json'] == records[anchor][1]
                and files['manifest.json'] not in records, 'unexpected baseline')
        protected.update(map(base, files))
        for name, expected in files.items():
            if name != base(name):
                check(vite / name)
            elif name != 'manifest.json':
                require(digest(read(vite / name)) == expected, f'baseline file mismatch: {name}')
    require(len(order) + int(baseline is not None) >= 3 and len(order) == len(records), 'unexpected rollback or branch')
    # A reuse is valid only inside the original activation interval, with
    # identical old and new inventories. Never infer history from timestamps alone.
    for d in reuses:
        fingerprint, _, key, activated = identities[d.name]
        require(key in records, 'missing reused version')
        original = identities[records[key][0].name]
        i = order.index(key)
        require(original[3] < activated <= now * 1e9 and
                (not i or activated < identities[records[order[i - 1]][0].name][3]),
                'invalid reuse order')
        require(fingerprint == original[0] == digest(read(d / 'candidate/old.json')),
                'reused inventory mismatch')
        if d.name not in known or os.path.lexists(d / '.keep'):
            protected.update(inventory(d)[0])
    entry = records[current][3]
    pid = live(entry)

    def guard():
        require(not (state / 'PAUSE').exists() and snapshot == indexes(root)
                and digest(read(vite / 'manifest.json')) == current and live(entry) == pid,
                'service or deployment changed')

    hot = set(protected) if trim else set()
    cold = []
    keep, expired = [], []
    for i, key in enumerate(order):
        d, _, activated, _ = records[key]
        replaced = records[order[i - 1]][2] if i else now
        require(activated <= replaced <= now, 'invalid activation order')
        pinned = os.path.lexists(d / '.keep')
        if i < 3 or replaced > now - GRACE or d.name not in known or pinned:
            keep.append(d)
            files, _, _ = inventory(d)
            protected.update(map(base, files))
            if trim:
                if i < 3 or replaced > now - COMPRESSED_GRACE or d.name not in known or pinned:
                    hot.update(files)
                else:
                    cold.append(d)
            for name, expected in files.items():
                if name == 'manifest.json' or base(name) != name:
                    continue
                if i < 3:
                    require(digest(read(vite / name)) == expected, f'rollback file mismatch: {name}')
                else:
                    check(vite / name)
            if i < 3:
                for name in files:
                    if name != base(name):
                        check(vite / name)
        else:
            expired.append(d)

    guard()
    print('protected:', ', '.join(d.name for d in keep), 'expired:', len(expired), flush=True)
    if apply:
        temp = state / f'catalog-{os.getpid()}.tmp'
        with temp.open('x') as out:
            json.dump(identities, out)
        temp.replace(catalog)

    if trim:
        return trim_copies(vite, cold, hot, guard, apply)

    # Every unlink must match the inode seen in the plan, including both hard links.
    plans = []
    for d in reversed(expired):
        files, _, _ = inventory(d)
        backup = None
        # Count only paths in this exact release, never assume extra links are ours.
        siblings = {}
        checked = {}
        for k, sha in files.items():
            if k.endswith(('.js', '.css')):
                siblings.setdefault(sha, []).append(k)

        def accounted(st, sha, ext):
            if st[4] == (1 if ext else 2):
                return True
            key = (sha, ext)
            if key not in checked:
                counts = {}
                for sibling in siblings[sha]:
                    if sibling + ext not in files:
                        continue
                    candidate = d / 'candidate' / sibling
                    public = vite / (sibling + ext)
                    if not candidate.exists() or not public.exists():
                        continue
                    inode = stamp(public)[:2]
                    if ext or stamp(candidate)[:2] == inode:
                        counts[inode] = counts.get(inode, 0) + (1 if ext else 2)
                checked[key] = counts
            return checked[key].get(st[:2]) == st[4]

        for name, expected in files.items():
            if len(plans) >= BATCH:
                break
            if name in protected or not re.fullmatch(r'[\w-]+/[\w-]+\.(js|css)', name):
                continue
            src, copy = vite / name, d / 'candidate' / name
            if not src.exists() or not copy.exists():
                continue
            pair = stamp(src)
            if pair != stamp(copy) or not accounted(pair, expected, '') or src.stat().st_mtime > now - GRACE:
                continue
            if backup is None:
                backup = archive_hashes(d)
            if backup.get(name) != expected or digest(read(src)) != expected:
                continue
            group = []
            for ext in ('.gz', '.br'):
                side = vite / (name + ext)
                if side.exists():
                    st = stamp(side)
                    if name + ext not in files or not accounted(st, expected, ext) or side.stat().st_mtime > now - GRACE:
                        break
                    group.append((side, st))
            else:
                plans.append((name, group + [(src, pair), (copy, pair)]))
        if len(plans) >= BATCH:
            break

    # Only the redundant transfer wrapper expires early. Keep the latest
    # three releases intact, plus all rollback payloads and public assets.
    for key in order[3:]:
        d, _, activated, _ = records[key]
        if d.name not in known or activated > now - TEMP_GRACE or os.path.lexists(d / '.keep'):
            continue
        clean_probe(d, root.parent.parent / 'misskey-backups', now - TEMP_GRACE, guard, apply)
        for filename in TRANSPORT:
            upload = d / filename
            modern = filename == 'upload.tar' and (d / 'CONTROL').is_file() and not (d / 'CHECKSUMS').exists()
            cutoff = now - (TEMP_GRACE if modern else 2 * DAY)
            if activated <= cutoff and upload.exists():
                st = stamp(upload)
                if st[4] == 1 and st[3] <= cutoff * 1e9 and redundant_upload(d, filename):
                    print('redundant transfer:', d.name, filename, st[2], flush=True)
                    plans.append((None, [(upload, st)]))

    # Only redundant sequential parts of a complete byte-identical archive.
    for d, _, activated, _ in records.values():
        probe = d / 'check.asset'
        if os.path.lexists(d / '.keep'):
            continue
        if activated <= now - 2 * DAY and probe.exists():
            st = stamp(probe)
            if st[4] == 1 and st[3] <= (now - 2 * DAY) * 1e9:
                files, _, _ = inventory(d)
                if digest(read(probe)) in files.values():
                    plans.append((None, [(probe, st)]))
        parts = sorted(d.glob('part[0-9]*'), key=lambda p: (len(p.name), p.name))
        if activated > now - 2 * DAY or not 2 <= len(parts) <= 64:
            continue
        if any(p.name != f'part{i}' for i, p in enumerate(parts)):
            continue
        stamps = [(p, stamp(p)) for p in parts]
        if not all(st[4] == 1 and st[3] <= (now - 2 * DAY) * 1e9 for _, st in stamps):
            continue
        if parts_match(d, stamps):
            plans.append((None, stamps))

    guard()
    full = sum(name is not None for name, _ in plans) >= BATCH
    print('planned groups:', len(plans), flush=True)
    if not apply:
        return len(plans)
    deleted = 0
    reclaimed = 0
    removed_links = {}
    for start in range(0, len(plans), 250):
        guard()
        busy = open_files()
        guard()
        for name, group in plans[start:start + 250]:
            if any(str(p) in busy or stamp(p) != (*st[:4], st[4] - removed_links.get(st[:2], 0))
                   for p, st in group):
                continue
            if name is None:
                path = group[0][0]
                if path.name in TRANSPORT and (os.path.lexists(path.parent / '.keep')
                                               or not redundant_upload(path.parent, path.name)):
                    continue
                if path.name == 'part0' and not parts_match(path.parent, group):
                    continue
            if name is not None:
                require(name not in protected, 'protected asset')
            for p, st in group:
                info = p.lstat()
                p.unlink()
                if info.st_nlink == 1:
                    reclaimed += info.st_blocks * 512
                removed_links[st[:2]] = removed_links.get(st[:2], 0) + 1
            deleted += 1
        time.sleep(0.1)
    guard()
    print('released bytes:', reclaimed, flush=True)
    if full:
        print('batch full', flush=True)
    print('removed groups:', deleted, flush=True)
    return deleted


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--trim-copies', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    with (P / 'retention/lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        run(P, V, online, ANCHOR, args.apply, baseline=BASE_INVENTORY,
            legacy=LEGACY, legacy_hash=LEGACY_HASH, catalog_name=CATALOG, trim=args.trim_copies)
