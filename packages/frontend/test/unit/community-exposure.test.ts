/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { observeVisibleCard } from '@/composables/use-discovery-exposure.js';
import { visibleModals } from '@/utility/feedback.js';
import { recordExposure } from '@/utility/community-pulse.js';
import { misskeyApi } from '@/utility/misskey-api.js';

vi.mock('@/i.js', () => ({ $i: { id: 'reader' } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn(async () => undefined) }));

let card: HTMLElement;
let intersect: (ratio: number) => void;
let stop: (() => void) | undefined;
let hidden = false;
let dnt = '0';

beforeEach(() => {
	vi.useFakeTimers();
	card = window.document.body.appendChild(window.document.createElement('article'));
	Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => hidden });
	Object.defineProperty(window.navigator, 'doNotTrack', { configurable: true, get: () => dnt });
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
	Reflect.deleteProperty(window.document, 'hidden');
	Reflect.deleteProperty(window.navigator, 'doNotTrack');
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
