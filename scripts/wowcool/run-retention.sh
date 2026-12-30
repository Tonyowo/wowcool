#!/bin/sh
# SPDX-FileCopyrightText: syuilo and misskey-project
# SPDX-License-Identifier: AGPL-3.0-only
set -eu
umask 077
export PATH=/usr/bin:/bin
cd "$HOME/wowcool-prep/rc2/retention"
[ ! -e PAUSE ] || exit 0
exec 9>runner.lock
flock -n 9 || exit 0
log="run-$(date -u +%u).log"
exec >"$log" 2>&1
date -u
# Only retry a full batch. Reacquire the deployment lock and recheck the
# manifest and grace period on every pass. Never delay the daily backup.
drain() {
    for pass in 1 2 3 4; do
        [ ! -e PAUSE ] || return 0
        timeout 7m nice -n 19 ionice -c 3 python3 -B retention.py --apply || return "$?"
        tail -n 2 "$log" | grep -qx 'batch full' || return 0
        if [ "$pass" = 4 ] || tail -n 1 "$log" | grep -qx 'removed groups: 0'; then
            echo "backlog: check remaining expired resources"
            logger -t wowcool-retention "Full cleanup batches, check backlog in $log"
            return 0
        fi
    done
}
if drain &&
   timeout 30m nice -n 19 ionice -c 3 python3 -B retention.py --trim-copies --apply &&
   timeout 12m nice -n 19 ionice -c 3 python3 -B compact.py --apply --limit 6; then
    date -u
    echo OK
else
    rc=$?
    echo "STOP $rc"
    logger -t wowcool-retention "Cleanup stopped ($rc), see $log"
    exit "$rc"
fi
