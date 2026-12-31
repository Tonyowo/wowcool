# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
import json
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

import recovery_alert as alerts
import recovery_vault as vault
from recovery_wal import filename


class RecoveryTests(unittest.TestCase):
    def test_mail_transitions(self):
        state = {}
        log = []
        def send(to, codes, now):
            log.append(codes)
        for at, codes in [(10000, []), (10300, ['wal']), (10600, ['wal']), (10900, []),
                          (11200, []), (11500, []), (11800, ['wal']), (12100, ['wal'])]:
            alerts.dispatch(at, codes, 'local', state, send)
        self.assertEqual(log, [['wal'], [], ['wal']])

    def test_retry(self):
        state = {}
        def fail(*_):
            raise OSError()
        alerts.dispatch(10000, ['wal'], 'local', state, fail)
        self.assertNotIn('sent', state)
        self.assertEqual(state['retry'], 10300)
        alerts.dispatch(10300, ['wal'], 'local', state, fail)
        self.assertEqual(state['retry'], 10900)
        alerts.dispatch(10900, ['wal'], 'local', state, lambda *_: None)
        self.assertNotIn('error', state)
        self.assertEqual(state['delivered'], ['wal'])

    def test_stale(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(alerts, 'HERE', Path(tmp)):
            self.assertEqual(alerts.categories(2000), ['heartbeat'])
            (Path(tmp)/'vault.enabled').touch()
            (Path(tmp)/'health.json').write_text(json.dumps(dict(samples=[dict(time=2000)],active=[])))
            self.assertEqual(alerts.categories(2000), ['vault-status'])

    def test_gap(self):
        state = dict(bases=[dict(start=filename(1,255))], wal={filename(1,255): {}})
        vault.continuity(state, [filename(1,256)+'.partial'])
        for bad in [filename(1,257),filename(2,256)]:
            with self.assertRaises(ValueError):
                vault.continuity(state,[bad])

    def test_integrity(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(vault,'ROOT',Path(tmp)):
            state = dict(bases=[dict(file=f'base-2026110{i}T000000Z.cms', sha='bad') for i in [1,2,3]])
            for item in state['bases']:
                (Path(tmp)/item['file']).write_bytes(b'bad')
            with self.assertRaises(ValueError):
                vault.rotate(state)
            self.assertEqual(len(list(Path(tmp).iterdir())),3)

    def test_capacity(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(vault,'ROOT',Path(tmp)):
            with self.assertRaises(ValueError):
                vault.seal(filename(1,2)+'.cms',['false'],0)
            self.assertFalse(list(Path(tmp).iterdir()))

    def test_rotation_retains_two_recoverable_generations(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            state = dict(bases=[], wal={})
            for i in range(1, 4):
                name = filename(1, i)
                base = root / f'base-2026110{i}T000000Z.cms'
                segment = root / (name+'.cms')
                base.write_bytes(bytes([i]))
                segment.write_bytes(bytes([i+3]))
                state['bases'].append(dict(file=base.name, sha=vault.sha(base), start=name, time=i))
                state['wal'][name] = dict(sha=vault.sha(segment))
            with patch.object(vault,'ROOT',root), patch.object(vault,'STATUS',root/'status.json'), \
                    patch.object(vault.source,'segments',return_value=[filename(1,4)+'.partial']):
                (root/'PAUSE').touch()
                vault.rotate(state)
                self.assertEqual(len(state['bases']),3)
                (root/'PAUSE').unlink()
                vault.rotate(state)
                saved = json.loads((root/'status.json').read_bytes())
                self.assertEqual([x['time'] for x in saved['bases']],[2,3])
                self.assertEqual(set(saved['wal']),{filename(1,2), filename(1,3)})
                self.assertEqual({p.name for p in root.glob('*.cms')},
                                 {b['file'] for b in saved['bases']} | {n+'.cms' for n in saved['wal']})

    def test_stale_mirror_and_base_age(self):
        now = 7*86400
        with tempfile.TemporaryDirectory() as tmp, patch.object(alerts,'HERE',Path(tmp)):
            root = Path(tmp)
            (root/'vault.enabled').touch()
            (root/'vault').mkdir()
            (root/'health.json').write_text(json.dumps(dict(samples=[dict(time=now)], active=[])))
            (root/'vault/status.json').write_text(json.dumps(dict(
                checked=now, base_time=0, mirrored=now-36*3600-1, used_mib=2200)))
            self.assertEqual(alerts.categories(now), ['offsite-stale', 'vault-base', 'vault-capacity'])
