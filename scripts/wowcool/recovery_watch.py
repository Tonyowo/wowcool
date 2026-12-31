# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
"""Read-only production sampler and independent receiver-side watchdog."""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time
import urllib.request

from recovery_export import OPS, DAILY, NAMES, query, latest

HERE = Path(__file__).resolve().parent
MIB = 1024**2


def atomic(path, data):
    stage = path.with_suffix('.next')
    with stage.open('w') as f:
        json.dump(data, f, separators=(',', ':'))
        f.flush()
        os.fsync(f.fileno())
    stage.replace(path)


def age(stamp, now):
    return now - dt.datetime.strptime(stamp, '%Y%m%dT%H%M%SZ').replace(tzinfo=dt.timezone.utc).timestamp()


def ping(url):
    req = urllib.request.Request(url + '/api/ping', b'{}', {'Content-Type': 'application/json', 'User-Agent': 'wowcool-health/1.0'})
    with urllib.request.urlopen(req, timeout=6) as r:
        return r.status == 200 and isinstance(json.loads(r.read(2048))['pong'], int)


def run(*args, timeout=6):
    return subprocess.check_output(args, stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   text=True, timeout=timeout).strip()


def confirmed_switch(previous, row):
    """Only discount one restart tied to this live PID and a completed deployment."""
    if ('restarts' not in previous or row['restarts'] != previous['restarts'] + 1 or
            not 0 < row['time'] - previous['time'] <= 600):
        return False
    try:
        info = dict(x.split('=', 1) for x in run(
            'systemctl', 'show', 'misskey', '--timestamp=unix',
            '-p', 'MainPID,ActiveEnterTimestamp,WorkingDirectory,ActiveState,NRestarts').splitlines())
        started = int(info['ActiveEnterTimestamp'].removeprefix('@'))
        if (info['ActiveState'] != 'active' or int(info['MainPID']) <= 1 or
                int(info['NRestarts']) != row['restarts'] or not previous['time'] < started <= row['time']):
            return False
        sha = (Path(info['WorkingDirectory']) / 'RELEASE_SHA').read_text().strip()
        if not re.fullmatch('[0-9a-f]{40}', sha):
            return False
        release = OPS / sha[:10]
        log = release / 'activation.log'
        return (not (release / 'rollback.log').exists() and
                started <= log.stat().st_mtime <= min(started + 120, row['time'] + 1) and
                log.read_text().splitlines() == ['switched', 'ActiveState=active', f"live {info['MainPID']} {sha}"])
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return False


def inspect_host(row, faults):
    now = row['time']
    disk = os.statvfs(HERE)
    row.update(free=disk.f_bavail * disk.f_frsize // MIB, inodes=100*disk.f_favail // disk.f_files,
               load=round(os.getloadavg()[1], 2))
    row['ram'] = int(re.search(r'MemAvailable:\s+(\d+)', Path('/proc/meminfo').read_text())[1]) // 1024
    for key, threshold in [('free', 6200), ('inodes', 15), ('ram', 384)]:
        if row[key] < threshold:
            faults.add(key)
    if row['load'] > (os.cpu_count() or 1) * 2:
        faults.add('load')
    for unit in ['misskey', 'redis-server', 'postgresql@16-main', 'cron', 'caddy']:
        if run('systemctl', 'show', unit, '-p', 'ActiveState', '--value') != 'active':
            faults.add(unit)
    row['restarts'] = int(run('systemctl', 'show', 'misskey', '-p', 'NRestarts', '--value'))
    history = json.loads((OPS / 'retention/disk.json').read_text())
    previous = history[-1]
    if not -60 <= now - previous['time'] < 5400:
        faults.add('capacity-stale')
    faults.update(previous['alerts'])
    # Absolute thresholds always apply. Account for measured backup growth only.
    vault = HERE / 'vault'
    row['vault_mib'] = sum(p.stat().st_size for p in vault.glob('*')
                           if p.is_file() and not p.is_symlink()) // MIB
    path = HERE / 'health.json'
    prior = json.loads(path.read_bytes())['samples'] if path.exists() else []
    if prior and confirmed_switch(prior[-1], row):
        row['planned_restart'] = True

    def growth(start, end):
        def size(t):
            rows = [s for s in prior + [row] if abs(s['time'] - t) <= 330 and 'vault_mib' in s]
            return min(rows, key=lambda s: abs(s['time'] - t))['vault_mib'] if rows else 0
        return max(0, size(end) - size(start))
    if previous['free'] - row['free'] - growth(previous['time'], now) >= 512:
        faults.add('fast-growth')
    if 'growth-1h' in faults and len(history) >= 2:
        a, b = history[-2:]
        if 2700 <= b['time'] - a['time'] <= 4500 and a['free'] - b['free'] - growth(a['time'], b['time']) < 512:
            faults.remove('growth-1h')


def database(row, faults):
    row.update(query("""SELECT json_build_object('wal_bytes',wal_bytes,'wal_file',
        pg_walfile_name(pg_current_wal_lsn()),'conn_pct',
        (SELECT 100*count(*)/current_setting('max_connections')::int FROM pg_stat_activity
         WHERE backend_type='client backend'), 'receivers',
        (SELECT count(*) FROM pg_stat_replication WHERE usename='wowcool_archive'))
        FROM pg_stat_wal"""))
    if row['conn_pct'] >= 85:
        faults.add('connections')
    if (HERE / 'wal.enabled').exists():
        status = json.loads((HERE / 'wal.json').read_text())
        row['spool'] = status['mib']
        if (row['receivers'] < 1 or not -60 <= row['time'] - status['time'] < 180 or
                status['state'] != 'streaming' or status['mib'] >= 512):
            faults.add('wal')
        if status['last'] != row['wal_file']:
            faults.add('wal-lag')


def redis(row, faults):
    data = dict(line.split(':', 1) for line in run('redis-cli', '--raw', 'info').splitlines() if ':' in line)
    row['redis_mib'] = int(data['used_memory']) // MIB
    if data['aof_enabled'] != '1' or any(data[k] != 'ok' for k in
            ['aof_last_write_status', 'aof_last_bgrewrite_status', 'rdb_last_bgsave_status']):
        faults.add('redis-persistence')


def daily(row, faults):
    stamp = latest()
    row['daily'] = stamp
    if not 0 <= age(stamp, row['time']) < 30*3600 or any(
            not (DAILY / stamp / name).stat().st_size for name in NAMES + ['SHA256SUMS']):
        faults.add('daily')


def receiver(host, row, faults):
    from offsite import ROOT, points
    if not re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9.@_-]*', host):
        raise ValueError('invalid host')
    row['mac_free'] = shutil.disk_usage(ROOT).free // MIB
    if row['mac_free'] < 10240:
        faults.add('mac-space')
    stamps = points(ROOT)
    if not stamps or not 0 <= age(stamps[-1], row['time']) < 34*3600:
        faults.add('offsite-stale')
    else:
        row['copy'] = stamps[-1]
        for name in ['media.cms', 'snapshot.cms', 'ready.json']:
            if not (ROOT / stamps[-1] / name).stat().st_size:
                faults.add('offsite-incomplete')
    for job in ['offsite'] + (['wal'] if (HERE / 'wal.enabled').exists() else []):
        state = run('launchctl', 'print', f'gui/{os.getuid()}/moe.wowcool.{job}')
        if 'state = running' not in state and not re.search(r'last exit code = 0\s', state + '\n'):
            faults.add(job + '-job')
    if (HERE / 'wal.enabled').exists():
        receipt = json.loads((ROOT.parent / 'wal-v1/receipt.json').read_text())
        if not 0 <= row['time'] - receipt['time'] < 1200 or not 0 <= age(receipt['base'], row['time']) < 7*86400:
            faults.add('wal-stale')
    state = json.loads(run('ssh', '-T', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes',
                           '-oConnectTimeout=8', host, 'cat ~/wowcool-prep/rc2/recovery/health.json', timeout=16))
    sample = state['samples'][-1]
    row['source_time'] = sample['time']
    if not -90 <= row['time'] - sample['time'] < 900:
        faults.add('heartbeat')
    faults.update(state['active'])


def advance(old, row, faults):
    samples = old['samples']
    now = row['time']
    # Check each transition separately so a deployment cannot hide a nearby crash.
    recent = [s for s in samples[-6:] + [row] if 'restarts' in s and now - s['time'] < 1800]
    if 'restarts' in row:
        for previous, current in zip(recent, recent[1:]):
            if current['restarts'] - previous['restarts'] > int(current.get('planned_restart', False)):
                faults.add('app-restart')
                break
    # Remote check transitions are already debounced. Confirm network failures twice.
    pending = {k: old['pending'].get(k, 0) + 1 for k in sorted(faults)}
    active = sorted(k for k, n in pending.items() if n >= 2 or k not in
                    ('public', 'origin', 'remote', 'load', 'ram', 'wal-lag'))
    event = None
    changed = active != old['active']
    if changed or (active and now - old['sent'] >= 21600):
        event = ('异常 ' + ', '.join(active) if active else '已恢复 ' + ', '.join(old['active']))
    return dict(samples=(samples + [row])[-288:], pending=pending, active=active,
                sent=now if event else old['sent']), event


def check(host=None, dry=False):
    path = HERE / ('outside.json' if host else 'health.json')
    old = json.loads(path.read_text()) if path.exists() else dict(samples=[], pending={}, active=[], sent=0)
    row = {'time': int(time.time())}
    faults = set()
    checks = [('remote', lambda r, f: receiver(host, r, f))] if host else [
        ('host', inspect_host), ('postgres', database), ('persistence', redis), ('snapshot', daily)]
    for label, fn in checks:
        try:
            fn(row, faults)
        except Exception as e:
            faults.add(label)
            row[label + '_error'] = type(e).__name__
    key = 'public' if host else 'origin'
    try:
        t = time.monotonic()
        if not ping('https://wowcool.moe' if host else 'http://127.0.0.1:3000'):
            faults.add(key)
        row['ping_ms'] = round((time.monotonic() - t) * 1000)
    except Exception:
        faults.add(key)
    state, event = advance(old, row, faults)
    print(json.dumps([row, sorted(faults), event], ensure_ascii=False))
    if dry:
        return
    state['events'] = old.get('events', [])[-95:]
    if event:
        record = {'time': row['time'], 'message': event}
        state['events'].append(record)
        atomic(path, state)
        try:
            run('logger', '-t', 'wowcool-recovery', '-p', 'user.warning' if state['active']
                else 'user.notice', event)
            record['logged'] = True
        except Exception:
            record['logged'] = False
        if host:
            try:
                run('/opt/homebrew/bin/terminal-notifier', '-title', '哇酷运行监测',
                    '-group', 'moe.wowcool.health', '-message', event[:240], timeout=10)
                record['banner_requested'] = True
            except Exception:
                record['banner_requested'] = False
            atomic(HERE / 'last-event.json', record)
    atomic(path, state)


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument('--host')
    parser.add_argument('--dry', action='store_true')
    opts = parser.parse_args()
    check(opts.host, opts.dry)
