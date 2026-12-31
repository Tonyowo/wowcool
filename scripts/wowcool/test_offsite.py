# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
import hashlib
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

import offsite as dr
from recovery_export import put


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def bundle(self, n, parent):
        stamp = f'202612{n:02d}T203501Z'
        folder = self.root / stamp
        folder.mkdir()
        meta = {'parent': parent}
        for name in ('snapshot.cms', 'media.cms'):
            (folder / name).write_bytes(b'data')
            meta[name] = dr.checksum(folder / name)
        (folder / 'ready.json').write_text(json.dumps(meta))
        return stamp

    def test_missing_and_cyclic_dependencies(self):
        s = self.bundle(1, '20261201T203501Z')
        with self.assertRaises(ValueError):
            dr.chain(self.root, s)
        s = self.bundle(2, '../outside')
        with self.assertRaises(ValueError):
            dr.chain(self.root, s)

    def test_bad_copy_prevents_rotation(self):
        stamps = [self.bundle(n, None) for n in range(1, 10)]
        (self.root / stamps[-1] / 'media.cms').write_bytes(b'truncated')
        with self.assertRaises(ValueError):
            dr.expire(self.root)
        self.assertEqual(stamps, dr.points(self.root))

    def test_rotation_retains_dependencies_and_pins(self):
        seq = []
        for i in range(1, 23):
            seq.append(self.bundle(i, None if i % 7 == 1 else seq[-1]))
        (self.root / seq[2] / '.keep').touch()
        (self.root / 'PAUSE').touch()
        dr.expire(self.root)
        self.assertEqual(seq, dr.points(self.root))
        (self.root / 'PAUSE').unlink()
        dr.expire(self.root)
        self.assertEqual(seq[:3] + seq[14:], dr.points(self.root))
        for s in dr.points(self.root):
            dr.chain(self.root, s)

    def test_schedule(self):
        self.assertNotEqual(dr.backup_day('20261230T173912Z'), dr.backup_day('20261230T203501Z'))
        self.assertEqual(dr.backup_day('20261230T203501Z'), dr.backup_day('20261231T003501Z'))

    def test_increment_and_corruption(self):
        row = ['a', 'etag', 2, 'now']
        uid = hashlib.sha256(json.dumps(row).encode()).hexdigest()

        def read(previous, content=None):
            stream = io.BytesIO()
            item = row.copy()
            with tarfile.open(fileobj=stream, mode='w') as tar:
                if content is not None:
                    put(tar, uid, content)
                    item.extend([hashlib.sha256(b'ok').hexdigest(), {}])
                put(tar, 'inventory.json', json.dumps({uid: item}).encode())
            stream.seek(0)
            with tarfile.open(fileobj=stream) as tar:
                return dr.media_index(tar, previous, 'base')

        rows = read({}, b'ok')
        self.assertEqual(read(rows), rows)
        dr.coverage(['a'], rows)
        with self.assertRaises(ValueError):
            dr.coverage(['a', 'b'], rows)
        with self.assertRaises(ValueError):
            read({})
        with self.assertRaises(ValueError):
            read({}, b'no')
        with self.assertRaises(ValueError):
            read({}, b'x')
