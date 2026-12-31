# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
"""Independent cron process. Only send status categories to an explicitly configured address."""
import datetime as dt
from email.message import EmailMessage
import fcntl
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import subprocess
import sys
import time

from recovery_export import query
from recovery_watch import HERE, atomic


def credentials(now):
    # A short-lived RAM-only fallback lets the watchdog report a PostgreSQL outage.
    directory = Path('/dev/shm') / ('wowcool-alert-' + str(os.getuid()))
    directory.mkdir(exist_ok=True, mode=0o700)
    if directory.is_symlink() or directory.stat().st_uid != os.getuid() or directory.stat().st_mode & 0o077:
        raise PermissionError('unsafe runtime directory')
    path = directory/'smtp.json'
    try:
        return refresh(path, now)
    except (subprocess.SubprocessError, OSError, ValueError):
        if not path.is_file() or path.is_symlink() or not -1 <= now-path.stat().st_mtime < 24*3600:
            raise
        return json.loads(path.read_bytes())


def refresh(path, now):
    cfg = query("""SELECT json_build_object('enabled',"enableEmail",'server',"smtpHost",'port',"smtpPort",
        'secure',"smtpSecure",'user',"smtpUser",'password',"smtpPass",'sender',"email") FROM meta""")
    if not cfg['enabled']:
        path.unlink(missing_ok=True)
        return cfg
    if not path.exists() or now-path.stat().st_mtime >= 3600 or json.loads(path.read_bytes()) != cfg:
        atomic(path, cfg)
    return cfg


def deliver(target, categories, now, test=False):
    cfg = credentials(now)
    if not cfg['enabled'] or not re.fullmatch(r'[\w.+-]+@[\w.-]+', target):
        raise ValueError('check email configuration')
    msg = EmailMessage()
    status = '通道测试' if test else '运行异常' if categories else '运行恢复'
    msg['Subject'] = '哇酷运维 · ' + status
    msg['To'], msg['From'] = target, cfg['sender']
    stamp = dt.datetime.fromtimestamp(now, dt.timezone.utc).isoformat(timespec='seconds')
    msg.set_content(f'{stamp}\n{status}\n' + '、'.join(categories))
    context = ssl.create_default_context()
    init = smtplib.SMTP_SSL if cfg['secure'] else smtplib.SMTP
    with init(cfg['server'], int(cfg['port']), timeout=8,
              **({'context': context} if cfg['secure'] else {})) as smtp:
        if not cfg['secure']:
            smtp.starttls(context=context)
        smtp.login(cfg['user'], cfg['password'])
        smtp.send_message(msg)


def categories(now):
    issues = set()
    try:
        host = json.loads((HERE/'health.json').read_bytes())
        if not -60 <= now - host['samples'][-1]['time'] < 900:
            issues.add('heartbeat')
        for code in host['active']:
            issues.add(code if re.fullmatch('[a-z0-9@.-]{1,40}', code) else 'monitor')
    except (KeyError, ValueError, OSError, IndexError, TypeError):
        issues.add('heartbeat')
    if (HERE/'vault.enabled').exists():
        try:
            state = json.loads((HERE/'vault/status.json').read_bytes())
            if not -60 <= now - state['checked'] < 1200:
                issues.add('vault-heartbeat')
            if not -60 <= now - state['base_time'] < 6*86400:
                issues.add('vault-base')
            if state.get('error'):
                issues.add('vault-failure')
            if state.get('used_mib', 0) > 2150:
                issues.add('vault-capacity')
            if now - state.get('mirrored', state['base_time']) > 36*3600:
                issues.add('offsite-stale')
        except (OSError, KeyError, ValueError, TypeError):
            issues.add('vault-status')
    return sorted(issues)


def dispatch(now, active, target, state, send=deliver):
    last = state.get('delivered', [])
    changed = last != active
    if not changed and (not active or now - state.get('sent', 0) < 21600):
        state.pop('failure', None)
        return
    if now < state.get('retry', 0) or now - state.get('sent', 0) < 900:
        return
    try:
        send(target, active, now)
    except Exception as exc:
        failures = min(6, state.get('failure', 0)+1)
        state.update(failure=failures, retry=now + min(3600, 300*2**(failures-1)), error=type(exc).__name__)
        return
    state.pop('failure', None)
    state.pop('retry', None)
    state.pop('error', None)
    state.update(delivered=active, sent=now)


def run():
    os.umask(0o077)
    with (HERE/'alert.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        cfg = HERE/'alert.to'
        now = int(time.time())
        active = categories(now)
        path = HERE/'alert.json'
        state = json.loads(path.read_bytes()) if path.exists() else {}
        configured = cfg.is_file() and not cfg.is_symlink() and cfg.stat().st_mode & 0o077 == 0
        if configured:
            try:
                if not credentials(now)['enabled']:
                    active.append('smtp-disabled')
            except Exception:
                active.append('smtp-credentials')
            target = cfg.read_text().strip()
            if sys.argv[1:] == ['test']:
                deliver(target, [], now, test=True)
                return
            dispatch(now, active, target, state)
        elif sys.argv[1:]:
            raise ValueError('missing private alert target')
        last = state.get('active', [])
        if active != last or state.get('failure', 0) > 0 and state.get('retry', 0) <= now+300:
            subprocess.run(['logger', '-t', 'wowcool-watchdog', '-p', 'user.warning',
                            json.dumps(dict(active=active, mail_error=state.get('error')))], timeout=5)
        state.update(active=active, checked=now, configured=configured)
        atomic(path, state)


if __name__ == '__main__':
    run()
