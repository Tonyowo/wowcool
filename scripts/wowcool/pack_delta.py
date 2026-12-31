# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only

"""Pack a clean Vite build against the confirmed live inventory, without touching production."""
import argparse
import io
import os
import json
from pathlib import Path
import re
import tarfile
import tempfile

import retention as r


def check_locales(build, new, entry, previous=()):
    # A release with the main client must include every loader target. The
    # shared runtime only needs one dictionary per legacy language.
    scripts = {Path(k).name for k in new if k.startswith('scripts/') and k.endswith('.js')}
    primary = {'zh-CN', 'zh-TW', 'ja-JP', 'en-US'}
    for lang in primary:
        r.require(all(f'{lang}/{script}' in new for script in scripts), f'incomplete client: {lang}')
    languages = {p.name for p in build.iterdir()}
    languages.update(k.split('/')[0] for k in previous)
    for lang in sorted(languages):
        if not re.fullmatch('[a-z]{2,3}-[A-Z]{2,3}', lang):
            continue
        if lang in primary:
            continue
        target = lang + '/' + Path(entry).name
        r.require(target in new, f'missing language entry: {lang}')
        stub = r.read(build / target).decode()
        match = re.fullmatch(r"import '\./(dictionary-([a-f0-9]{20})\.js)';\nimport '\.\./" + re.escape(entry) + r"';\n", stub)
        r.require(match is not None, f'invalid language entry: {lang}')
        key = lang + '/' + match[1]
        r.require(new.get(key, '')[:20] == match[2], f'missing or stale dictionary: {lang}')


def check_import_map(boot, files):
    imports = boot.get('wowcoolImports')
    if imports is None and not boot['file'].startswith('scripts/wc-'):
        return  # pre-migration or emergency build
    r.require(isinstance(imports, dict) and imports, 'missing import map')
    for alias, target in imports.items():
        match = re.fullmatch(r'/vite/scripts/([\w-]+)\.js', alias)
        if match:
            r.require(re.fullmatch(r'/vite/scripts/[\w-]+\.js', target), 'invalid JS mapping')
            for code in ('zh-CN', 'zh-TW', 'en-US', 'ja-JP'):
                r.require(imports.get(alias.replace('/scripts/', f'/{code}/')) ==
                          target.replace('/scripts/', f'/{code}/'), 'missing localized mapping')
        elif alias.endswith('.css'):
            r.require(re.fullmatch(r'/vite/scripts/[\w-]+\.css', alias) and
                      re.fullmatch(r'/vite/assets/[\w-]+\.css', target), 'invalid CSS mapping')
        else:
            shared = re.sub(r'^/vite/(zh-CN|zh-TW|en-US|ja-JP)/', '/vite/scripts/', alias)
            r.require(shared != alias and shared in imports and alias.endswith('.js'), 'invalid JS alias')
        r.require(alias[6:] not in files and target[6:] in files, 'invalid import map target')
    r.require(any(k.startswith('/vite/scripts/') and k.endswith('.js') for k in imports), 'missing JS mapping')


def pack(build, candidate, previous, output):
    old = json.loads(r.read(candidate / 'old.json'))
    new, entry, _ = r.inventory(candidate.parent)
    before = r.read(previous)
    after = r.read(candidate / 'manifest.json')
    r.require(r.digest(before) == old['manifest.json'], 'stale base manifest')
    r.require(r.read(build / 'manifest.json') == after, 'wrong build')
    manifest = json.loads(after)
    check_import_map(manifest['src/_boot_.ts'], new)
    if 'src/i18n.ts' in manifest:
        check_locales(build, new, entry, old)
    paths = sorted(k for k in new if k != 'manifest.json')
    members = []
    for name in paths:
        value = new[name]
        if value is True:
            r.check(build / name)
        else:
            r.require(r.digest(r.read(build / name)) == value, 'build digest mismatch')
        if name in old:
            r.require(old[name] == value, 'immutable URL collision')
        elif r.base(name) in old:
            # Stage regenerates sidecars from the verified live original.
            # Never put the reused URL or its compressed bytes in the archive.
            original = r.base(name)
            r.require(value is True and original.endswith(('.js', '.css'))
                      and isinstance(new[original], str) and new[original] == old[original],
                      'invalid compression for reused URL')
        elif value is not True:
            members.append(name)
    # Never switch manifests just to add or remove optional encodings.
    # A no-op keeps the running release's full inventory as the next base.
    omitted = old.keys() - new.keys()
    if not members and json.loads(before) == json.loads(after) and all(
            old[k] is True and r.base(k) != k and r.base(k) in new for k in omitted):
        print('no frontend change')
        return None
    r.require(old['manifest.json'] != new['manifest.json'], 'unchanged manifest, different inventory')
    sources = {}
    aliases = 0
    with tempfile.NamedTemporaryFile(dir=output.parent) as tmp:
        with tarfile.open(fileobj=tmp, mode='w:xz', preset=3) as archive:
            for name in sorted(members, key=lambda k: (Path(k).name, k)):
                item = tarfile.TarInfo(name)
                item.mode = 0o600
                sha = new[name]
                if sha in sources and re.fullmatch(r'[\w-]+/[\w-]+\.(js|css)', name):
                    item.type = tarfile.LNKTYPE
                    item.linkname = sources[sha]
                    archive.addfile(item)
                    aliases += 1
                else:
                    data = r.read(build / name)
                    r.require(r.digest(data) == sha, 'build changed')
                    item.size = len(data)
                    archive.addfile(item, io.BytesIO(data))
                    if re.fullmatch(r'[\w-]+/[\w-]+\.(js|css)', name):
                        sources[sha] = name
        tmp.flush()
        os.link(tmp.name, output)
    print('new paths', len(members), 'stored', len(members) - aliases, 'aliases', aliases)
    return len(members), aliases


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('build', type=Path)
    parser.add_argument('release', type=Path)
    args = parser.parse_args()
    root = args.release.resolve()
    r.require(not (root / 'new.xz').exists(), 'use a fresh release directory')
    pack(args.build.resolve(), root / 'candidate', root / 'previous-manifest.json', root / 'new.xz')
