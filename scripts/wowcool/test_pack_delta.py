# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only

import gzip
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

import pack_delta
import retention as r


class Delta(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.prev = self.root / 'previous-manifest.json'
        self.prev.write_bytes(b'{}')
        self.c = self.root / 'candidate'
        self.c.mkdir()
        self.build = self.root / 'build'
        self.build.mkdir()
        self.out = self.root / 'new.xz'
        manifest = json.dumps({'src/_boot_.ts': {'file': 'scripts/a.js'}}).encode()
        (self.c / 'manifest.json').write_bytes(manifest)
        (self.build / 'manifest.json').write_bytes(manifest)
        self.new = {'manifest.json': r.digest(manifest)}
        for name in ('scripts/a.js', 'en/a.js', 'ja/a.js'):
            p = self.build / name
            p.parent.mkdir()
            p.write_bytes(b'ja' if name.startswith('ja/') else b'common')
            self.new[name] = r.digest(p.read_bytes())
        (self.c / 'new.json').write_text(json.dumps(self.new))

    def pack(self, base):
        (self.c / 'old.json').write_text(json.dumps(dict(base, **{'manifest.json': r.digest(self.prev.read_bytes())})))
        return pack_delta.pack(self.build, self.c, self.prev, self.out)

    def test_verified_links_and_distinct_language(self):
        self.assertEqual(self.pack({}), (3, 1))
        with tarfile.open(self.out) as archive:
            self.assertTrue(archive.getmember('scripts/a.js').islnk())
        self.assertEqual(r.archive_hashes(self.root), {k: v for k, v in self.new.items() if k.endswith('.js')})

    def test_reordered_equivalent_manifest(self):
        self.prev.write_text(json.dumps(json.loads((self.c / 'manifest.json').read_bytes()), indent=2))
        self.assertIsNone(self.pack(self.new))
        self.assertFalse(self.out.exists())

    def test_drop_only_optional_sidecar_is_noop(self):
        self.prev.write_bytes((self.c / 'manifest.json').read_bytes())
        self.assertIsNone(self.pack({**self.new, 'en/a.js.br': True}))
        self.assertFalse(self.out.exists())
        with self.assertRaises(RuntimeError):
            self.pack({**self.new, 'en/missing.js': r.digest(b'other')})

    def add_gzip(self, name):
        side = name + '.gz'
        (self.build / side).write_bytes(gzip.compress((self.build / name).read_bytes()))
        self.new[side] = True
        (self.c / 'new.json').write_text(json.dumps(self.new))

    def test_add_only_optional_sidecars_is_noop(self):
        self.prev.write_bytes((self.c / 'manifest.json').read_bytes())
        base = self.new.copy()
        self.add_gzip('scripts/a.js')
        self.assertIsNone(self.pack(base))
        self.assertIsNone(self.pack({**base, 'ja/a.js.br': True}))
        self.assertFalse(self.out.exists())

    def test_reused_js_and_css_only_pack_new_originals(self):
        css = 'en/a.css'
        (self.build / css).write_bytes(b'.a{}')
        self.new[css] = r.digest(b'.a{}')
        base = {name: self.new[name] for name in ('en/a.js', css)}
        for name in base:
            self.add_gzip(name)
        self.assertEqual(self.pack(base), (2, 0))
        with tarfile.open(self.out) as archive:
            self.assertCountEqual(archive.getnames(), ['scripts/a.js', 'ja/a.js'])

    def test_new_compression_still_checks_original_and_marker(self):
        name = 'scripts/a.js'
        base = self.new.copy()
        self.add_gzip(name)
        with self.assertRaisesRegex(RuntimeError, 'immutable URL collision'):
            self.pack({**base, name: r.digest(b'changed')})
        (self.build / name).write_bytes(b'tampered')
        with self.assertRaisesRegex(RuntimeError, 'build digest mismatch'):
            self.pack(base)
        (self.build / name).write_bytes(b'common')
        self.new[name + '.gz'] = r.digest((self.build / (name + '.gz')).read_bytes())
        (self.c / 'new.json').write_text(json.dumps(self.new))
        with self.assertRaisesRegex(RuntimeError, 'invalid compression'):
            self.pack(base)
        self.assertFalse(self.out.exists())

    def test_no_new_compression_for_reused_non_bundle(self):
        (self.build / 'logo.png').write_bytes(b'logo')
        self.new['logo.png'] = r.digest(b'logo')
        base = self.new.copy()
        self.add_gzip('logo.png')
        with self.assertRaisesRegex(RuntimeError, 'invalid compression'):
            self.pack(base)
        self.assertFalse(self.out.exists())

    def test_versioned_map(self):
        codes = ['scripts', 'zh-CN', 'zh-TW', 'ja-JP', 'en-US']
        aliases = {f'/vite/{code}/stub.js': f'/vite/{code}/a.js' for code in codes}
        aliases['/vite/scripts/a.css'] = '/vite/assets/a.css'
        files = {target[6:] for target in aliases.values()}
        boot = {'file': 'scripts/wc-123.js', 'wowcoolImports': aliases}
        pack_delta.check_import_map(boot, files)
        for missing in files:
            with self.assertRaises(RuntimeError):
                pack_delta.check_import_map(boot, files - {missing})
        with self.assertRaises(RuntimeError):
            pack_delta.check_import_map(boot, files | {'scripts/stub.js'})
        with self.assertRaises(RuntimeError):
            pack_delta.check_import_map({'file': boot['file']}, files)
        aliases.pop('/vite/ja-JP/stub.js')
        with self.assertRaises(RuntimeError):
            pack_delta.check_import_map(boot, files)

    def test_collision(self):
        with self.assertRaises(RuntimeError):
            self.pack({'scripts/a.js': 'other'})
        self.assertFalse(self.out.exists())

    def test_shared_language_inventory(self):
        locales = {'zh-CN', 'zh-TW', 'ja-JP', 'en-US'}
        files = {f'{code}/a.js': r.digest(b'entry') for code in locales | {'scripts', 'de-DE'}}
        data = b'example'
        key = 'dictionary-' + r.digest(data)[:20] + '.js'
        (self.build / 'de-DE').mkdir()
        stub = self.build / 'de-DE/a.js'
        stub.write_text(f"import './{key}';\nimport '../scripts/a.js';\n")
        with self.assertRaisesRegex(RuntimeError, 'missing or stale'):
            pack_delta.check_locales(self.build, files, 'scripts/a.js')
        files['de-DE/' + key] = r.digest(data)
        pack_delta.check_locales(self.build, files, 'scripts/a.js')
        del files['zh-TW/a.js']
        with self.assertRaisesRegex(RuntimeError, 'incomplete client'):
            pack_delta.check_locales(self.build, files, 'scripts/a.js')
