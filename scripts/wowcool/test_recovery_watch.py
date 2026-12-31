# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
import hashlib
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import offsite
import recovery_watch as watch
import recovery_wal as wal
import wal_source as source


class MonitorTest(unittest.TestCase):
    def setUp(self):
        self.old = dict(samples=[], active=[], pending={}, sent=0)

    def record(self, t, *errors, **row):
        self.old, event = watch.advance(self.old, dict(time=t, **row), set(errors))
        return event

    def test_transient(self):
        self.assertIsNone(self.record(1, 'public'))
        self.assertIsNone(self.record(301))
        self.assertIsNone(self.record(601, 'public'))
        self.assertEqual(self.record(901, 'public'), '异常 public')
        self.assertIsNone(self.record(1201, 'public'))
        self.assertEqual(self.record(22501, 'public'), '异常 public')
        self.assertEqual(self.record(22801), '已恢复 public')
        self.assertIsNone(self.record(23101))

    def test_bounded(self):
        for t in range(500):
            self.record(t)
        self.assertEqual(len(self.old['samples']), 288)

    def test_persistence(self):
        with patch.object(watch, 'run', return_value='used_memory:10000\naof_enabled:0'):
            errors = set()
            watch.redis({}, errors)
            self.assertEqual(errors, {'redis-persistence'})

    def test_restart(self):
        self.assertIsNone(self.record(1, restarts=57))
        self.assertEqual(self.record(301, restarts=58), '异常 app-restart')
        self.assertIsNone(self.record(601, restarts=58))
        self.assertEqual(self.record(2401, restarts=58), '已恢复 app-restart')

    def test_capacity(self):
        self.assertEqual(self.record(1, 'free'), '异常 free')
        self.assertEqual(self.record(2), '已恢复 free')
        free = 8000*source.MIB
        self.assertEqual(source.limit([], 7400*source.MIB), 'capacity')
        self.assertEqual(source.limit([wal.filename(1, i) for i in range(40)], free), 'capacity')
        self.assertEqual(source.limit([wal.filename(1, i) for i in [255, 256]], free), 'streaming')
        self.assertEqual(source.limit([wal.filename(1, i) for i in [255, 257]], free), 'gap')
        self.assertEqual(source.limit([wal.filename(1, 2), wal.filename(2, 3)], free), 'gap')

    def test_no_gap(self):
        base = dict(end=255, timeline=1)
        self.assertEqual(wal.sequence(base, [wal.filename(1, 256)], wal.filename(1, 257)+'.partial'), 256)
        for name in [wal.filename(2, 256), wal.filename(1, 257), 'bogus']:
            with self.assertRaises(ValueError):
                wal.sequence(base, [name], None)
            with self.assertRaises(ValueError):
                wal.sequence(base, [], name+'.partial')

    def test_ack_only_matching_complete(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(source, 'WAL', Path(temp)):
            names = [wal.filename(1, 1), wal.filename(1, 2), wal.filename(1, 3)+'.partial']
            for name in names:
                (Path(temp)/name).write_bytes(b'data')
            source.acknowledge({names[0]: 'invalid'})
            self.assertEqual(source.segments(), names)
            source.acknowledge(dict.fromkeys(names, hashlib.sha256(b'data').hexdigest()))
            self.assertEqual(source.segments(), names[1:])

    def test_rotation_single_pass(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for i in range(1, 22):
                p = root / f'202612{i:02d}T000000Z'
                p.mkdir()
                (p/'ready.json').write_text('{}')
                (p/"media.cms").touch()
                (p/"snapshot.cms").touch()
            with patch.object(offsite, 'load', side_effect=lambda r,s: dict(parent=None)) as load:
                offsite.expire(root)
                self.assertEqual(load.call_count, 21)

    def test_notification_denied(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(watch, 'HERE', Path(tmp)), \
                patch.object(watch, 'receiver', side_effect=lambda host, row, faults: faults.add('offsite-job')), \
                patch.object(watch, 'ping', return_value=True), patch.object(watch, 'run', side_effect=OSError):
            watch.check('localhost')
            data = watch.json.loads((Path(tmp)/'outside.json').read_text())
            self.assertEqual(data['active'], ['offsite-job'])
            self.assertFalse(data['events'][0]['banner_requested'])
