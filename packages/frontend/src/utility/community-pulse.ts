/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { $i } from '@/i.js';
import { misskeyApi } from '@/utility/misskey-api.js';

// Best-effort counters. A network failure must never interrupt the original action.
let day = '';
let opened = false;
let read = false;
let visitPending = false;
const seen = new Map<string, Set<string>>();
let batch: string[] = [];
const counters = { impressions: 0, memberImpressions: 0, officialImpressions: 0, overlaps: 0, hides: 0, reports: 0, authors: 0 };
let timer: number | undefined;

export function pulseDay() {
	return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

function ready() {
	const today = $i && !$i.isBot && window.navigator.doNotTrack !== '1' ? $i.id + pulseDay() : '';
	if (today !== day) {
		day = today;
		opened = read = visitPending = false;
		seen.clear();
		batch = [];
		reset();
	}
	return today !== '';
}

function reset() {
	window.clearTimeout(timer);
	timer = undefined;
	counters.memberImpressions = counters.officialImpressions = 0;
	counters.impressions = counters.overlaps = counters.hides = counters.reports = counters.authors = 0;
}

function flush(retryVisit = true) {
	window.clearTimeout(timer);
	timer = undefined;
	if (!ready() || window.navigator.onLine === false) return;
	if (!visitPending && !counters.impressions && !counters.overlaps && !counters.hides && !counters.reports) return;
	const sendingVisit = visitPending;
	const sentDay = day;
	const data = { ...counters, read };
	visitPending = false;
	reset();
	void misskeyApi('i/community-pulse', data, undefined, AbortSignal.timeout?.(10000)).catch(error => {
		// A lost response may already have committed. Only the visit/read flags
		// are idempotent. Never retry an explicit API rejection or replay increments.
		if (!sendingVisit || typeof error?.code === 'string' || !ready() || sentDay !== day || read !== data.read) return;
		visitPending = true;
		if (retryVisit && !window.document.hidden && window.navigator.onLine !== false) {
			timer ??= window.setTimeout(() => flush(false), 5000);
		}
	});
}

export function recordVisit(detail = false) {
	if (!ready() || window.document.hidden || (detail ? read : opened)) return;
	opened = visitPending = true;
	if (detail) read = true;
	flush();
}

export function recordExposure(id: string, author: string, matches: boolean, source?: 'member' | 'official') {
	// While offline keep at most one API payload in memory, scoped to the account/day.
	if (!ready() || seen.has(id) || counters.impressions >= 100) return;
	seen.set(id, new Set());
	if (seen.size > 5000) seen.delete(seen.keys().next().value!);
	batch.push(author);
	counters.impressions++;
	if (source === 'member') counters.memberImpressions++;
	if (source === 'official') counters.officialImpressions++;
	if (matches) recordSignal(id, 'overlaps');
	if (batch.length === 20) {
		counters.authors = new Set(batch).size;
		batch = [];
		flush();
	} else {
		timer ??= window.setTimeout(flush, 3000);
	}
}

export function recordSignal(id: string, signal: 'overlaps' | 'hides' | 'reports') {
	if (!ready()) return;
	const flags = seen.get(id);
	if (!flags || flags.has(signal) || counters[signal] >= 100) return;
	flags.add(signal);
	counters[signal]++;
	if (counters[signal] === 100 || signal === 'reports') flush();
	else timer ??= window.setTimeout(flush, 1000);
}

function visibilityChanged() {
	if (!window.document.hidden) recordVisit();
	flush();
}

function reconnect() {
	if (!window.document.hidden) flush();
}

export function startPulse() {
	if (!$i) return;
	recordVisit();
	window.document.addEventListener('visibilitychange', visibilityChanged);
	window.addEventListener('online', reconnect);
}
