/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { observeVisibleCard, recentDiscovery, vExposure } from '@/composables/use-discovery-exposure.js';
import { visibleModals } from '@/utility/feedback.js';
import { recordExposure, recordVisit, startPulse } from '@/utility/community-pulse.js';
import { misskeyApi } from '@/utility/misskey-api.js';

vi.mock('@/i.js', () => ({ $i: { id: 'reader' } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn(async () => undefined) }));

let card: HTMLElement;
let intersect: (ratio: number) => void;
let stop: (() => void) | undefined;
let hidden = false;
let dnt = '0';
let online = true;
let day = 0;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 0, ++day));
	card = window.document.body.appendChild(window.document.createElement('article'));
	Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => hidden });
	Object.defineProperty(window.navigator, 'doNotTrack', { configurable: true, get: () => dnt });
	Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
	vi.stubGlobal('IntersectionObserver', class {
		constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
			intersect = ratio => callback([{ intersectionRatio: ratio, isIntersecting: ratio > 0 }]);
		}

		observe() {}
		disconnect() {}
	});
});

afterEach(() => {
	stop?.();
	stop = undefined;
	card.remove();
	visibleModals.value = 0;
	hidden = false;
	dnt = '0';
	online = true;
	Reflect.deleteProperty(window.document, 'hidden');
	Reflect.deleteProperty(window.navigator, 'doNotTrack');
	Reflect.deleteProperty(window.navigator, 'onLine');
	vi.clearAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

test('a card needs a continuous 800 ms with at least a quarter on screen and counts once', () => {
	const read = vi.fn();
	stop = observeVisibleCard(card, read);
	intersect(0.25);
	vi.advanceTimersByTime(799);
	intersect(0.24);
	vi.advanceTimersByTime(1000);
	intersect(0.75);
	vi.advanceTimersByTime(799);
	expect(read).not.toHaveBeenCalled();
	vi.advanceTimersByTime(1);
	intersect(1);
	vi.advanceTimersByTime(800);
	expect(read).toHaveBeenCalledTimes(1);
});

test('dialogs and background tabs interrupt a view and cannot complete a stale timer', () => {
	const read = vi.fn();
	stop = observeVisibleCard(card, read);
	intersect(1);
	vi.advanceTimersByTime(760);
	visibleModals.value++;
	intersect(1);
	vi.advanceTimersByTime(900);
	visibleModals.value--;
	intersect(1);
	vi.advanceTimersByTime(500);
	hidden = true;
	window.document.dispatchEvent(new window.Event('visibilitychange'));
	vi.advanceTimersByTime(500);
	hidden = false;
	window.document.dispatchEvent(new window.Event('visibilitychange'));
	intersect(1);
	vi.advanceTimersByTime(799);
	expect(read).not.toHaveBeenCalled();
	vi.advanceTimersByTime(1);
	expect(read).toHaveBeenCalledTimes(1);
});

test('detached and disposed previews do not count', () => {
	const read = vi.fn();
	stop = observeVisibleCard(card, read);
	intersect(1);
	card.remove();
	vi.advanceTimersByTime(1000);
	window.document.body.appendChild(card);
	intersect(1);
	stop();
	vi.advanceTimersByTime(1000);
	expect(read).not.toHaveBeenCalled();
});

test('long detail views need 1500 uninterrupted milliseconds, excluding dialog time', () => {
	const read = vi.fn();
	stop = observeVisibleCard(card, read, 'detail');
	intersect(0.06);
	vi.advanceTimersByTime(1499);
	visibleModals.value++;
	vi.advanceTimersByTime(2000);
	visibleModals.value--;
	intersect(0.06);
	vi.advanceTimersByTime(1499);
	expect(read).not.toHaveBeenCalled();
	vi.advanceTimersByTime(1);
	expect(read).toHaveBeenCalledOnce();
});

test('exposure reports contain only counters by source with deduplication and opt-out', async () => {
	dnt = '1';
	recordExposure('ignored', 'private-author', false, 'member');
	await vi.advanceTimersByTimeAsync(3500);
	expect(misskeyApi).not.toHaveBeenCalled();
	dnt = '0';
	recordExposure('post-a', 'user-one', false, 'member');
	recordExposure('post-a', 'user-one', false, 'member');
	recordExposure('post-b', 'user-two', false, 'official');
	recordExposure('post-c', 'user-three', false);
	await vi.advanceTimersByTimeAsync(3100);
	expect(misskeyApi).toHaveBeenCalledTimes(1);
	expect(vi.mocked(misskeyApi).mock.calls[0].slice(0, 2)).toEqual(['i/community-pulse', {
		impressions: 3, memberImpressions: 1, officialImpressions: 1, overlaps: 0, hides: 0, reports: 0, authors: 0, read: false,
	}]);
});

test('recover a pending visit, read and unsent counts once when the network returns', async () => {
	online = false;
	startPulse();
	recordVisit(true);
	recordExposure('a', 'one', false, 'member');
	recordExposure('a', 'one', false, 'member');
	recordExposure('b', 'two', true, 'official');
	await vi.advanceTimersByTimeAsync(6000);
	expect(misskeyApi).not.toHaveBeenCalled();
	online = true;
	window.dispatchEvent(new window.Event('online'));
	window.dispatchEvent(new window.Event('online'));
	await vi.advanceTimersByTimeAsync(6000);
	expect(misskeyApi).toHaveBeenCalledOnce();
	expect(vi.mocked(misskeyApi).mock.calls[0][1]).toMatchObject({
		read: true, impressions: 2, memberImpressions: 1, officialImpressions: 1, overlaps: 1,
	});
});

test('a lost response retries only visit and read, never delivered increments', async () => {
	vi.mocked(misskeyApi).mockRejectedValueOnce(new TypeError('NetworkError')).mockRejectedValueOnce(new TypeError('NetworkError'));
	recordExposure('a', 'one', false, 'member');
	recordVisit(true);
	await vi.advanceTimersByTimeAsync(60000);
	expect(misskeyApi).toHaveBeenCalledTimes(2);
	expect(vi.mocked(misskeyApi).mock.calls[0][1]).toMatchObject({ read: true, impressions: 1, memberImpressions: 1 });
	expect(vi.mocked(misskeyApi).mock.calls[1][1]).toMatchObject({ read: true, impressions: 0, memberImpressions: 0 });
});

test('respect explicit API rejections without retrying', async () => {
	vi.mocked(misskeyApi).mockRejectedValueOnce({ code: 'RATE_LIMIT_EXCEEDED' });
	startPulse();
	await vi.advanceTimersByTimeAsync(60000);
	window.dispatchEvent(new window.Event('online'));
	expect(misskeyApi).toHaveBeenCalledOnce();
});

test('cap a prolonged offline batch and wait for the foreground before reconnecting', async () => {
	online = false;
	startPulse();
	for (let i = 0; i < 120; i++) recordExposure(String(i), String(i), true, 'official');
	hidden = true;
	window.document.dispatchEvent(new window.Event('visibilitychange'));
	online = true;
	window.dispatchEvent(new window.Event('online'));
	await vi.advanceTimersByTimeAsync(10000);
	expect(misskeyApi).not.toHaveBeenCalled();
	hidden = false;
	window.document.dispatchEvent(new window.Event('visibilitychange'));
	expect(misskeyApi).toHaveBeenCalledOnce();
	expect(vi.mocked(misskeyApi).mock.calls[0][1]).toMatchObject({ impressions: 100, officialImpressions: 100, overlaps: 100, authors: 20 });
});

test.each(['day', 'opt-out'])('never forward offline counters across a change of %s', async change => {
	online = false;
	startPulse();
	recordExposure('a', 'one', false, 'member');
	if (change === 'day') vi.setSystemTime(Date.UTC(2026, 0, day, 16));
	else dnt = '1';
	online = true;
	window.dispatchEvent(new window.Event('online'));
	await vi.advanceTimersByTimeAsync(6000);
	expect(misskeyApi).not.toHaveBeenCalled();
});

test('a plaza summary joins the recent set only after continuous visibility, without persisting IDs', () => {
	const note = { id: 'brief', userId: 'writer', user: { host: null }, visibility: 'public' };
	const mount = vExposure.mounted as unknown as (el: HTMLElement, binding: { value: typeof note }) => void;
	mount(card, { value: note });
	intersect(.5);
	vi.advanceTimersByTime(799);
	expect(recentDiscovery().has('brief')).toBe(false);
	vi.advanceTimersByTime(1);
	expect(recentDiscovery().has('brief')).toBe(true);
	expect(localStorage.getItem('feedSeen:reader')).toBeNull();
});
