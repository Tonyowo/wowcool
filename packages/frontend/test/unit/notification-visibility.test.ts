/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { nextTick } from 'vue';
import type { entities } from 'misskey-js';
import { groupNotifications, recentEventIds, unreadGroups, unreadSignals } from '@/utility/notification-groups.js';
import Timeline from '@/components/MkStreamingNotificationsTimeline.vue';
import { misskeyApi } from '@/utility/misskey-api.js';
import { updateCurrentAccount } from '@/accounts.js';

vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn().mockResolvedValue({ unreadCount: 1 }) }));
vi.mock('@/accounts.js', () => ({ updateCurrentAccount: vi.fn() }));
vi.mock('@/preferences.js', () => ({ prefer: { s: {} } }));
vi.mock('@/store.js', () => ({ store: { s: { realtimeMode: true } } }));
const resume = vi.hoisted(() => ({ removeItem: vi.fn(), channel: vi.fn(), fetchNewer: vi.fn(), releaseQueue: vi.fn(), on: vi.fn(), off: vi.fn() }));
vi.mock('@/stream.js', () => ({ useStream: () => ({ on: resume.on, off: resume.off, useChannel: () => ({ on: resume.channel, dispose: vi.fn() }) }) }));
vi.mock('@/components/MkNote.vue', () => ({ default: {} }));
vi.mock('@/components/MkPullToRefresh.vue', () => ({ default: {} }));
vi.mock('@/components/MkNotification.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/utility/paginator.js', async () => {
	const { ref } = await import('vue');
	return {
		Paginator: class {
			updateQueued = vi.fn();
			fetching = ref(false);
			fetchNewer = resume.fetchNewer;
			releaseQueue = resume.releaseQueue;
			error = ref(null);
			canFetchOlder = ref(false);
			fetchingOlder = ref(false);
			fetchingNewer = ref(false);
			removeItem = resume.removeItem;
			prepend(item: typeof this.items.value[number]) {
				this.items.value.unshift(item);
			}
			fetchOlderFailed = ref(false);
			items = ref<{ id: string; type: string; isRead: boolean; createdAt: string }[]>([]);
			init() {
				this.items.value = ['first', 'second', 'below'].map(id => ({ id, type: 'follow', isRead: false, createdAt: '2026-12-01T10:00:00Z' }));
			}
		},
	};
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

test.each([true, false])('only marks visible rows in the inbox, previewOnly=%s', async previewOnly => {
	vi.clearAllMocks();
	vi.useFakeTimers();
	const observed = new Set<Element>();
	let intersect: (entries: { target: Element; isIntersecting: boolean }[]) => void;
	vi.stubGlobal('IntersectionObserver', class {
		constructor(callback: typeof intersect) { intersect = callback; }
		observe(el: Element) { observed.add(el); }
		unobserve(el: Element) { observed.delete(el); }
		disconnect() { observed.clear(); }
	});
	render(Timeline, { props: { previewOnly }, global: { directives: { appear: {} }, stubs: { MkResult: true, MkLoading: true, MkError: true } } });
	await nextTick();
	expect(observed.size).toBe(3);
	intersect!([...observed].map(target => ({ target, isIntersecting: target.getAttribute('data-scroll-anchor') !== 'below' })));
	await vi.advanceTimersByTimeAsync(250);
	expect(misskeyApi).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(150);
	if (previewOnly) {
		expect(misskeyApi).not.toHaveBeenCalled();
		return;
	}
	expect(misskeyApi).toHaveBeenCalledExactlyOnceWith('notifications/read', { notificationIds: ['first', 'second'] });
	expect(updateCurrentAccount).toHaveBeenCalledWith({ hasUnreadNotification: true, unreadNotificationsCount: 1 });
});

test('recovers missing notifications once and releases them in ID order without marking unseen rows', async () => {
	vi.clearAllMocks();
	vi.useFakeTimers();
	vi.stubGlobal('IntersectionObserver', class {
		observe() {}
		unobserve() {}
		disconnect() {}
	});
	const view = render(Timeline, { global: { directives: { appear: {} }, stubs: { MkResult: true, MkLoading: true, MkError: true } } });
	await nextTick();
	window.dispatchEvent(new Event('online'));
	window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
	await vi.advanceTimersByTimeAsync(500);
	expect(resume.fetchNewer).toHaveBeenCalledExactlyOnceWith({ timeline: true, canContinue: expect.any(Function) });
	const { canContinue } = resume.fetchNewer.mock.calls[0][0];
	expect(canContinue()).toBe(true);
	expect(resume.releaseQueue).toHaveBeenCalledExactlyOnceWith(true);
	expect(misskeyApi).not.toHaveBeenCalled();
	view.unmount();
	expect(canContinue()).toBe(false);
	expect(resume.off).toHaveBeenCalledWith('_connected_', resume.on.mock.calls[0][1]);
});

test('recovering a missed withdrawal clears only the resolved request, even after a reconnect', async () => {
	vi.clearAllMocks();
	vi.useFakeTimers();
	vi.stubGlobal('IntersectionObserver', class {
		observe() {}
		unobserve() {}
		disconnect() {}
	});
	render(Timeline, { global: { directives: { appear: {} }, stubs: { MkResult: true, MkLoading: true, MkError: true } } });
	await nextTick();
	const receive = resume.channel.mock.calls.find(([name]) => name === 'notification')![1];
	for (const id of ['a', 'b']) receive({ id, type: 'receiveFollowRequest', user: { id }, createdAt: '2026-12-01T10:00:00Z', isRead: false });
	vi.mocked(misskeyApi).mockResolvedValueOnce([
		{ id: 'a', hasPendingFollowRequestToYou: false },
		{ id: 'b', hasPendingFollowRequestToYou: true },
	] as never);
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(500);
	expect(resume.removeItem).toHaveBeenCalledExactlyOnceWith('a');
});

const event = (id: string, user: string, type: 'reaction' | 'renote', target: string) => ({
	id, type, user: { id: user }, createdAt: '2026-12-01T12:00:00Z', isRead: id === 'new',
	note: type === 'renote' ? { id, renoteId: target } : { id: target }, reaction: id,
} as entities.Notification);

test.each(['reaction', 'renote'] as const)('groups %s by original subject while retaining every read ID', type => {
	const items = [event('new', 'a', type, 'post'), event('middle', 'b', type, 'post'), event('old', 'a', type, 'post'), event('other', 'b', type, 'comment')];
	const grouped = groupNotifications(items, true);
	expect(grouped).toHaveLength(2);
	expect(grouped[0].sourceIds).toEqual(['new', 'middle', 'old']);
	expect(grouped[0].notification).toMatchObject({ id: 'new', isRead: false, type: type + ':grouped', note: { id: type === 'reaction' ? 'post' : 'new' } });
	const first = grouped[0].notification;
	if (first.type === 'reaction:grouped') expect(first.reactions.map(entry => entry.reaction)).toEqual(['new', 'middle']);
	if (first.type === 'renote:grouped') expect(first.users.map(user => user.id)).toEqual(['a', 'b']);
	expect(groupNotifications(items, false)).toHaveLength(4);
	expect(items[0].isRead).toBe(true);
});

test('repeated reactions by one person keep the latest reaction without a duplicate avatar', () => {
	const [group] = groupNotifications([event('new', 'a', 'reaction', 'post'), event('old', 'a', 'reaction', 'post')], true);
	expect(group.notification).toMatchObject({ type: 'reaction', reaction: 'new', isRead: false });
	expect(group.sourceIds).toEqual(['new', 'old']);
});

test('keeps a single reply for a simultaneous mention and retains distinct read receipts', () => {
	const note = { id: 'reply' };
	const mention = { id: 'a', type: 'mention', note, isRead: false } as entities.Notification;
	const reply = { id: 'b', type: 'reply', note, isRead: true } as entities.Notification;
	const other = { ...mention, id: 'c', note: { id: 'other' } } as entities.Notification;
	const rows = groupNotifications([mention, other, reply, mention], false);
	expect(rows).toHaveLength(2);
	expect(rows[0]).toMatchObject({ notification: { type: 'reply', isRead: false }, sourceIds: ['a', 'b'] });
	expect(reply.isRead).toBe(true);
});

test('suppresses replay without accumulating IDs indefinitely', () => {
	const first = recentEventIds();
	expect(first('message')).toBe(true);
	expect(first('message')).toBe(false);
	for (let n = 0; n < 256; n++) first(String(n));
	expect(first('message')).toBe(true);
});

test('a partial receipt already counts pending unread events from the stream', () => {
	const signals = unreadSignals();
	signals.delivered('a');
	signals.delivered('b');
	signals.receipt(['a']);
	expect(signals.unread('b')).toBe(false);
	expect(signals.unread('a')).toBe(false);
	signals.delivered('c');
	expect(signals.unread('c')).toBe(true);
	expect(signals.unread('c')).toBe(false);
});

test('unread headers group within their own timeline and keep read separators', () => {
	const a = event('first', 'a', 'reaction', 'post');
	const b = event('last', 'b', 'reaction', 'post');
	const separator = { id: 'middle', type: 'follow', isRead: true } as entities.Notification;
	const login = { id: 'login', type: 'login', isRead: false } as entities.Notification;
	expect(unreadGroups([a, login, b], 3, true)).toEqual({ activity: 1, system: 1 });
	expect(unreadGroups([a, separator, b], 2, true)).toEqual({ activity: 2, system: 0 });
	expect(unreadGroups([a, b], 3, true)).toBeNull();
});

test('merges interleaved actions on one day without mixing dates or event types', () => {
	const rows = [event('a', '1', 'reaction', 'post'), event('b', '2', 'renote', 'post'),
		event('c', '3', 'reaction', 'post'), { ...event('d', '4', 'reaction', 'post'), createdAt: '2026-11-30T12:00:00Z' }];
	expect(groupNotifications(rows, true).map(row => row.sourceIds)).toEqual([['a', 'c'], ['b'], ['d']]);
	expect(groupNotifications(rows, false)).toHaveLength(4);
});

test('one pending follow request per sender, retaining all unread source IDs', () => {
	const request = (id: string, userId: string) => ({ id, type: 'receiveFollowRequest', user: { id: userId }, isRead: id === 'new' } as entities.Notification);
	const entries = [request('new', 'alice'), request('other', 'bob'), request('old', 'alice')];
	for (const enabled of [true, false]) {
		const rows = groupNotifications(entries, enabled);
		expect(rows.map(row => row.sourceIds)).toEqual([['new', 'old'], ['other']]);
		expect(rows[0].notification).toMatchObject({ id: 'new', isRead: false });
	}
});

test('same-day follows share one row and every read receipt, preserving distinct people, messages and dates', () => {
	const follow = (id: string, user: string, day: number, message?: string) => ({
		id, user: { id: user }, type: message == null ? 'follow' : 'followRequestAccepted',
		isRead: id === 'first', createdAt: new Date(2026, 11, day, 12).toISOString(), message,
	} as entities.Notification);
	const entries = [
		follow('first', 'a', 2), follow('second', 'b', 2), follow('third', 'a', 2),
		follow('fourth', 'a', 2, 'hello'), follow('fifth', 'a', 2, 'hello '),
		follow('sixth', 'a', 2, 'welcome'), follow('last', 'a', 1),
	];
	const rows = groupNotifications(entries, true);
	expect(rows.map(row => row.sourceIds)).toEqual([['first', 'third'], ['second'], ['fourth', 'fifth'], ['sixth'], ['last']]);
	expect(rows[0].notification).toMatchObject({ id: 'first', isRead: false });
	expect(unreadGroups(entries, 6, true)).toEqual({ activity: 5, system: 0 });
	expect(groupNotifications(entries, false)).toHaveLength(entries.length);
	const split = [entries[2], event('x', 'a', 'reaction', 'post'), entries[0], event('y', 'b', 'reaction', 'post')];
	expect(groupNotifications(split, true).map(row => row.sourceIds)).toEqual([['third', 'first'], ['x'], ['y']]);
});
