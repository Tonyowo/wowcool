/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { h, KeepAlive, nextTick, ref } from 'vue';
import { i18n } from '@/i18n.js';
import { globalEvents } from '@/events.js';
import ExploreHot from '@/pages/explore.hot.vue';
import ExplorePicks from '@/pages/explore.picks.vue';
import { recommendationFeedback } from '@/utility/recommendation-feedback.js';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@/os.js', () => ({ toast }));
const returnOrder = vi.hoisted(() => vi.fn<() => string[]>(() => []));
vi.mock('@/composables/use-reading-position.js', () => ({ recommendationReturnOrder: returnOrder }));
const exposure = vi.hoisted(() => vi.fn());
vi.mock('@/composables/use-discovery-exposure.js', () => ({ recentDiscovery: () => new Set(['seen']), provideDiscovery: exposure }));
const api = vi.hoisted(() => vi.fn());
vi.mock('@/pages/gallery/discovery.vue', () => ({ default: { props: ['period'], template: '<div data-testid="art" :data-period="period"/>' } }));
vi.mock('@/i.js', () => ({ $i: { id: 'reader' } }));
vi.mock('@/composables/use-note.js', () => ({ checkNoteWordMute: () => false }));
vi.mock('@/utility/temporary-hide.js', () => ({ hideList: () => null, matchHiddenNote: () => null }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/components/MkNote.vue', () => ({ default: { props: ['note'], template: '<div>{{ note.id }}</div>' } }));
vi.mock('@/components/MkSwitch.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button/>' } }));

function show() {
	return render(ExploreHot, {
		props: { refresh: 0 },
		global: { stubs: { MkLoading: true, MkError: true, MkResult: true, MkA: true } },
	});
}

afterEach(() => {
	cleanup();
	api.mockReset();
	returnOrder.mockReset();
	toast.mockReset();
	vi.useRealTimers();
});

test('restores a viewed supplement only on return, after eligibility checks, and refresh uses current ranking', async () => {
	const base = { id: 'seen', userId: 'artist', tags: ['art'], text: '第一次去看画展，最喜欢的还是那些海边的夕阳。', visibility: 'public', createdAt: new Date().toISOString() };
	returnOrder.mockReturnValueOnce(['seen', 'gone', 'private', 'hidden-topic', 'original']);
	localStorage.setItem('topicPicks:reader', JSON.stringify({ personal: true, hidden: ['skip'] }));
	try {
		api.mockImplementation(async (name, params) => {
			if (name === 'notes/featured') return params.discussions ? [] : [{ id: 'original', userId: 'author' }];
			if (name === 'hashtags/discover') return [{ tag: 'art' }];
			if (name === 'notes/search-by-tag') return [base,
				{ ...base, id: 'gone', deletedAt: base.createdAt, text: '昨天逛了一天公园，还是这里的花开得最灿烂。' },
				{ ...base, id: 'private', visibility: 'home', text: '我想组织一个摄影小组，一起来记录春天的风景。' },
				{ ...base, id: 'hidden-topic', tags: ['skip'], text: '昨天刚买了一把吉他，希望今年能够学会弹奏。' }];
			return {};
		});
		const view = show();
		await view.findByText('seen');
		expect(view.container.textContent).toBe('seenoriginal');
		await view.rerender({ refresh: 1 });
		await waitFor(() => expect(view.container.textContent).toBe('original'));
	} finally {
		localStorage.removeItem('topicPicks:reader');
	}
});

test('restores the reading anchor before trimming a full recommendation pool and reranks on refresh', async () => {
	const chart = Array.from({ length: 50 }, (_, i) => ({ id: i ? 'chart' + i : 'seen', userId: 'author' + i }));
	const discussions = Array.from({ length: 24 }, (_, i) => ({ id: 'discussion' + i, userId: 'other' + i }));
	returnOrder.mockReturnValueOnce(['seen', 'chart1']);
	api.mockImplementation(async (name, params) => name === 'notes/featured' ? (params.discussions ? discussions : chart) : {});
	const view = show();
	await view.findByText('chart1');
	const anchors = () => view.container.querySelectorAll('[data-scroll-anchor]');
	expect(anchors()).toHaveLength(60);
	expect(anchors()[0].textContent).toBe('seen');
	await view.rerender({ refresh: 1 });
	await waitFor(() => expect(view.queryByText('seen')).toBeNull());
	expect(anchors()).toHaveLength(60);
});

test('a duplicate chart post from the topic source cannot displace a returning supplement', async () => {
	const chart = ['a', 'b', 'c', 'd', 'seen'].map(id => ({ id, userId: id, visibility: 'public', createdAt: new Date().toISOString() }));
	const extra = { ...chart[0], id: 'extra', userId: 'artist', text: '第一次去看画展，最喜欢的还是那些海边的夕阳。' };
	returnOrder.mockReturnValueOnce(['a', 'b', 'c', 'd', 'extra', 'seen']);
	api.mockResolvedValueOnce([]).mockResolvedValueOnce(chart).mockResolvedValueOnce({}).mockResolvedValueOnce({})
		.mockResolvedValueOnce([{ tag: 'art' }]).mockResolvedValueOnce([...chart, extra]);
	const view = show();
	await view.findByText('seen');
	expect(view.container.textContent).toBe('abcdextraseen');
});

test('mixes both lists, deduplicates and prioritizes subscriptions over viewed posts', async () => {
	api.mockResolvedValueOnce([{ id: 'new' }, { id: 'seen' }])
		.mockResolvedValueOnce([{ id: 'seen' }, { id: 'new' }, { id: 'music', tags: ['music'] }])
		.mockResolvedValueOnce({ music: 'music' });
	const view = show();
	await view.findByText('music');
	await waitFor(() => expect(view.emitted().busy?.at(-1)).toEqual([false]));
	expect(view.queryByText('seen')).toBeNull();
	expect(view.container.textContent).toBe('musicnew');
});

test('a failed source does not drop the other one, refresh can recover', async () => {
	api.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([{ id: 'daily' }]).mockResolvedValueOnce({});
	const view = show();
	await view.findByText('daily');
	api.mockResolvedValueOnce([{ id: 'new' }]).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({});
	await view.rerender({ refresh: 1 });
	await view.findByText('new');
	await waitFor(() => expect(view.emitted().busy?.at(-1)).toEqual([false]));
});

test.each([true, false])('respects the shared opt-out and exclusions (%s)', async personal => {
	localStorage.setItem('topicPicks:reader', JSON.stringify({ personal, hidden: ['skip'] }));
	try {
		api.mockResolvedValueOnce([{ id: 'seen' }, { id: 'hidden', tags: ['skip'] }, { id: 'fresh' }])
			.mockResolvedValueOnce([{ id: 'mine', userId: 'reader' }]).mockResolvedValueOnce({});
		const view = show();
		await view.findByText('seen');
		expect(api.mock.calls[0][1].personalize).toBe(personal);
		expect(api.mock.calls.filter(([name]) => name === 'i/registry/get-all')).toHaveLength(personal ? 2 : 0);
		expect(api.mock.calls.some(([name]) => name === 'hashtags/discover')).toBe(true);
		expect(view.container.textContent).toBe(personal ? 'freshseen' : 'seenfresh');
	} finally {
		localStorage.removeItem('topicPicks:reader');
	}
});

test('negative feedback is reversible, account-scoped and expires', () => {
	vi.useFakeTimers();
	const feedback = recommendationFeedback('test');
	try {
		const undo = feedback.add('post', 'movie');
		expect(recommendationFeedback('other').items.value).toEqual([]);
		expect(recommendationFeedback('test').items.value).toHaveLength(1);
		undo();
		expect(feedback.items.value).toEqual([]);
		feedback.add('next');
		vi.advanceTimersByTime(7 * 86400000);
		feedback.refresh();
		expect(feedback.items.value).toEqual([]);
	} finally {
		feedback.reset();
		vi.useRealTimers();
	}
});

test.each([true, false])('topic discussions use recent feed exposure only when personalization is enabled (%s)', async personal => {
	localStorage.setItem('topicPicks:reader', JSON.stringify({ personal, hidden: [] }));
	try {
		const post = { tags: ['film'], repliesCount: 0, createdAt: new Date().toISOString() };
		api.mockResolvedValueOnce([{ ...post, id: 'seen', userId: 'a' }, { ...post, id: 'unread', userId: 'b' }]);
		const view = render(ExplorePicks, {
			props: {
				subscribed: [], disabled: false, trends: [], preferred: [], searching: false, searchFailed: false,
				activity: [{ tag: 'film', authors: 2, posts: 2, latest: Date.now(), created: null, participated: false }],
			},
			global: { stubs: { MkLoading: true, MkError: true, MkResult: true, MkA: true } },
		});
		await view.findByText('seen');
		expect(view.container.textContent).toContain(personal ? 'unreadseen' : 'seenunread');
		expect(exposure.mock.calls.at(-1)?.[0]()).toBe(personal ? 'topics' : null);
	} finally {
		localStorage.removeItem('topicPicks:reader');
	}
});

test('subscribed posts supplement a sparse feed without exposing restricted or stale posts', async () => {
	const post = { id: 'fresh', tags: ['film'], visibility: 'public', createdAt: new Date().toISOString() };
	api.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce({ film: 'film' }).mockResolvedValueOnce({})
		.mockResolvedValueOnce([post, { ...post, id: 'old', createdAt: '2000-01-01' },
			{ ...post, id: 'private', visibility: 'followers' }, { ...post, id: 'spoiler', tags: ['film_ep2'] },
			{ ...post, id: 'cw', cw: 'warning' }, { ...post, id: 'sensitive', files: [{ isSensitive: true }] }]);
	const view = show();
	await view.findByText('fresh');
	expect(view.container.textContent).toBe('fresh');
	expect(api.mock.calls[4][1]).toMatchObject({ query: [['film']], discovery: true });
});

test('watchlist is independent of subscription failures and a full feed avoids the supplemental request', async () => {
	const post = { id: 'wanted', userId: 'fan', tags: ['film'], visibility: 'public', createdAt: new Date().toISOString() };
	api.mockResolvedValueOnce([]).mockResolvedValueOnce(Array.from({ length: 5 }, (_, id) => ({ id: String(id), userId: String(id) })))
		.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ film: { watched: 2 }, bogus: { watched: -1 } })
		.mockResolvedValueOnce([post]);
	const view = show();
	await view.findByText('wanted');
	expect(api.mock.calls[4][1]).toMatchObject({ query: [['film']], discovery: true });
	expect(api.mock.calls.some(([name]) => name === 'hashtags/discover')).toBe(false);
});

test('shows the chart before an optional discovery request, and supplements only safe unread originals', async () => {
	const base = { id: 'extra', userId: 'fan', tags: ['art'], text: '第一次去看画展，最喜欢的还是那些海边的夕阳。', visibility: 'public', createdAt: new Date().toISOString() };
	const pending = Promise.withResolvers<{ tag: string }[]>();
	api.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'initial', userId: 'artist' }])
		.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockReturnValueOnce(pending.promise)
		.mockResolvedValueOnce([base, { ...base, userId: 'friend', id: 'seen' }, { ...base, id: 'episode', tags: ['anime_ep3'] },
			{ ...base, id: 'private', visibility: 'home' }, { ...base, id: 'reply', replyId: 'any' },
			{ ...base, id: 'old', createdAt: '2020-01-01' }, { ...base, id: 'self', userId: 'reader' }]);
	const view = show();
	await view.findByText('initial');
	pending.resolve([{ tag: 'art' }]);
	await view.findByText('extra');
	expect(view.container.textContent).toBe('initialextra');
	expect(api.mock.calls[5][1]).toMatchObject({ query: [['art']], discovery: true, limit: 30 });
});

test('keeps cached scroll anchors mounted while loading optional suggestions on refresh', async () => {
	const existing = Array.from({ length: 9 }, (_, i) => ({ id: 'old-' + i, userId: 'author-' + i }));
	const pending = Promise.withResolvers<{ tag: string }[]>();
	api.mockResolvedValueOnce([]).mockResolvedValueOnce(existing)
		.mockResolvedValueOnce({}).mockResolvedValueOnce({});
	const view = show();
	const anchor = await view.findByText('old-8');
	api.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'new', userId: 'writer' }])
		.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockReturnValueOnce(pending.promise);
	await view.rerender({ refresh: 1 });
	await waitFor(() => expect(api.mock.calls.at(-1)?.[0]).toBe('hashtags/discover'));
	expect(anchor.isConnected).toBe(true);
	pending.resolve([]);
	await view.findByText('new');
});

test('failed refresh leaves the same cards mounted and retries only the current request', async () => {
	const rows = Array.from({ length: 9 }, (_, i) => ({ id: 'old-' + i, userId: 'author-' + i }));
	api.mockImplementation(async name => name === 'notes/featured' ? rows : {});
	const view = show();
	const anchor = await view.findByText('old-8');
	api.mockRejectedValue(new Error('offline'));
	await view.rerender({ refresh: 1 });
	await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
	expect(anchor.isConnected).toBe(true);
	expect(view.emitted().refreshed).toBeUndefined();
	const action = toast.mock.calls[0][1];
	expect(action.label).toBe(i18n.ts.retry);
	api.mockImplementation(async name => name === 'notes/featured' ? [{ id: 'fresh' }] : {});
	action.run();
	await view.findByText('fresh');
	expect(view.emitted().refreshed).toHaveLength(1);
	api.mockClear();
	action.run();
	expect(api).not.toHaveBeenCalled();
});

test('a failed request after hiding a topic never restores the old result', async () => {
	api.mockImplementation(async name => name === 'notes/featured' ? [{ id: 'post', tags: ['film'] }] : {});
	const view = show();
	await view.findByText('post');
	try {
		localStorage.setItem('topicPicks:reader', JSON.stringify({ hidden: ['film'] }));
		api.mockRejectedValue(new Error('offline'));
		await view.rerender({ refresh: 1 });
		await waitFor(() => expect(view.container.querySelector('mk-error-stub')).toBeTruthy());
		expect(view.queryByText('post')).toBeNull();
		expect(toast).not.toHaveBeenCalled();
	} finally {
		localStorage.removeItem('topicPicks:reader');
	}
});

function cachedFeed() {
	const active = ref(true);
	const refresh = ref(0);
	const view = render({
		render: () => h(KeepAlive, null, () => active.value ? h(ExploreHot, { refresh: refresh.value }) : null),
	}, { global: { stubs: { MkLoading: true, MkError: true, MkResult: true, MkA: true } } });
	return { active, refresh, view };
}

test('an expired cached feed keeps the reading order on return but reranks on manual refresh', async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	const posts = Array.from({ length: 7 }, (_, i) => ({ id: 'post-' + i, userId: 'author-' + i }));
	api.mockImplementation(async name => name === 'notes/featured' ? posts : {});
	const { active, refresh, view } = cachedFeed();
	const first = await view.findByText('post-0');
	active.value = false;
	await nextTick();
	returnOrder.mockReturnValue(posts.map(post => post.id));
	api.mockImplementation(async name => name === 'notes/featured' ? [...posts].reverse() : {});
	vi.setSystemTime(Date.now() + 6 * 60000);
	active.value = true;
	await waitFor(() => expect(returnOrder).toHaveBeenCalledTimes(2));
	await nextTick();
	expect(view.container.querySelector('[data-scroll-anchor]')).toBe(first);
	refresh.value++;
	await waitFor(() => expect(view.container.querySelector('[data-scroll-anchor]')?.textContent).toBe('post-6'));
});

test('changing exclusions while a cached request is pending cannot bring back the hidden topic', async () => {
	const pending = Promise.withResolvers<{ id: string; tags: string[] }[]>();
	api.mockImplementation(async name => name === 'notes/featured' ? pending.promise : {});
	const { active, view } = cachedFeed();
	active.value = false;
	await nextTick();
	try {
		localStorage.setItem('topicPicks:reader', JSON.stringify({ hidden: ['film'] }));
		api.mockImplementation(async name => name === 'notes/featured' ? [{ id: 'fresh' }] : {});
		active.value = true;
		await view.findByText('fresh');
		pending.resolve([{ id: 'old', tags: ['film'] }]);
		await pending.promise;
		await nextTick();
		expect(view.queryByText('old')).toBeNull();
		expect(view.getByText('fresh')).toBeTruthy();
	} finally {
		localStorage.removeItem('topicPicks:reader');
	}
});

test('topic search replaces the panel and restores focus without closing on IME escape', async () => {
	const view = render(ExplorePicks, {
		props: {
			subscribed: [], disabled: false, trends: [], preferred: [], searching: true, searchFailed: false,
			activity: [{ tag: 'film', authors: 2, posts: 2, latest: Date.now(), created: null, participated: false }],
		},
		slots: { default: `<template #default="{ closeSearch }"><input type="search"><button @click="closeSearch()">${i18n.ts.close}</button></template>` },
		global: { stubs: { MkLoading: true, MkError: true, MkResult: true, MkA: true } },
	});
	const labels = i18n.ts._community;
	const search = () => view.getByRole('button', { name: labels.topicSearchAction });
	await fireEvent.click(view.getByRole('button', { name: labels.followTopic + ' #film' }));
	expect(view.emitted().subscribe).toEqual([['film']]);
	await view.rerender({ subscribed: ['film'] });
	expect(view.getByRole('status').textContent).toBe(labels.followingTopic);
	expect(view.queryByRole('button', { name: labels.followTopic + ' #film' })).toBeNull();
	await fireEvent.click(search());
	expect(view.queryByText(labels.hotTopics)).toBeNull();
	const field = view.getByRole('searchbox');
	await fireEvent.keyDown(field, { key: 'Escape', isComposing: true });
	expect(field.isConnected).toBe(true);
	await fireEvent.keyDown(field, { key: 'Escape' });
	expect(document.activeElement).toBe(search());
	await fireEvent.click(search());
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.close }));
	expect(document.activeElement).toBe(search());
});

function showTopicFeed() {
	return render(ExplorePicks, {
		props: {
			subscribed: ['art'], disabled: false, trends: ['film'], preferred: ['art'], searching: false, searchFailed: false,
			activity: [{ tag: 'film', authors: 3, posts: 8, latest: 1, created: null, participated: false }],
		},
		global: { stubs: { MkLoading: true, MkError: true, MkResult: true, MkA: true } },
	});
}

test.each([
	{ personal: true, returning: false, expected: ['fresh', 'copy'] },
	{ personal: true, returning: true, expected: ['seen', 'fresh'] },
	{ personal: false, returning: false, expected: ['copy', 'fresh'] },
])('topic copies respect exposure and the original anchor (personal: $personal, returning: $returning)', async ({ personal, returning, expected }) => {
	const stored = 'topicPicks:reader';
	localStorage.setItem(stored, JSON.stringify({ personal }));
	try {
		const base = { tags: ['film'], createdAt: new Date().toISOString(), repliesCount: 0 };
		const text = '最近在练《天空之城》，听过很多版本，还是最喜欢最初的钢琴独奏。 #音乐';
		if (returning) returnOrder.mockReturnValueOnce(['seen', 'fresh']);
		api.mockResolvedValue([{ ...base, text, id: 'copy', userId: 'two' }, { ...base, text, id: 'seen', userId: 'one' },
			{ ...base, id: 'fresh', userId: 'three' }]);
		const view = showTopicFeed();
		await view.findByText('fresh');
		expect(Array.from(view.container.querySelectorAll<HTMLElement>('[data-scroll-anchor]'), item => item.dataset.scrollAnchor)).toEqual(expected);
	} finally {
		localStorage.removeItem(stored);
	}
});

test('a topic deletion while waiting for the second source cannot reappear from either response', async () => {
	const pending = Promise.withResolvers<unknown[]>();
	const gone = { id: 'gone', userId: 'one', createdAt: new Date().toISOString(), repliesCount: 0 };
	api.mockResolvedValueOnce([gone]).mockReturnValueOnce(pending.promise);
	const view = showTopicFeed();
	await nextTick();
	expect(api).toHaveBeenCalledTimes(2);
	globalEvents.emit('noteDeleted', 'gone');
	pending.resolve([gone, { ...gone, id: 'keep', userId: 'two' }]);
	await view.findByText('keep');
	expect(view.queryByText('gone')).toBeNull();
});

test('topic returns keep expanded rows in order, respecting removals and resetting after a preference change', async () => {
	const stored = 'topicPicks:reader';
	localStorage.setItem(stored, JSON.stringify({ personal: true, hidden: ['skip'] }));
	try {
		const base = { tags: ['film'], repliesCount: 0, createdAt: new Date().toISOString() };
		const rows = Array.from({ length: 18 }, (_, i) => ({ ...base, id: String(i), userId: 'author' + i }));
		const order = ['seen', 'gone', 'hidden', ...rows.slice(0, 13).reverse().map(note => note.id)];
		returnOrder.mockReturnValueOnce(order);
		api.mockResolvedValue([...rows, { ...base, id: 'seen', userId: 'friend' },
			{ ...base, id: 'gone', userId: 'a', deletedAt: base.createdAt },
			{ ...base, id: 'hidden', userId: 'b', tags: ['film', 'skip'] }]);
		const view = render(ExplorePicks, {
			props: {
				subscribed: ['film'], disabled: false, trends: ['film'], preferred: ['film'], searching: false, searchFailed: false,
				activity: [{ tag: 'film', authors: 3, posts: 8, latest: 1, created: null, participated: false }],
			},
			global: { stubs: { MkLoading: true, MkError: true, MkResult: true, MkA: true } },
		});
		const anchors = () => Array.from(view.container.querySelectorAll<HTMLElement>('[data-scroll-anchor]'), item => item.dataset.scrollAnchor);
		await view.findByText('seen');
		expect(returnOrder).toHaveBeenCalledWith('topics');
		expect(anchors().slice(0, 14)).toEqual(['seen', ...order.slice(3)]);
		expect(api).toHaveBeenCalledOnce();
		await view.rerender({ preferred: ['art'] });
		await waitFor(() => expect(anchors()).toHaveLength(12));
		expect(anchors()).not.toContain('seen');
	} finally {
		localStorage.removeItem(stored);
	}
});

test.each([false, true])('a topic return keeps expanded rows through late subscription and watchlist responses (cached: %s)', async cached => {
	const active = ref(true);
	const syncing = ref(!cached);
	const preferred = ref<string[]>([]);
	// Keep recency scores equal even when building the fixture crosses a millisecond.
	const createdAt = new Date().toISOString();
	const rows = Array.from({ length: 25 }, (_, i) => ({
		id: String(i), userId: 'author' + i, tags: ['film'], repliesCount: 0, createdAt,
	}));
	const saved = rows.slice(0, 24).map(note => note.id).reverse();
	if (!cached) returnOrder.mockReturnValueOnce(saved);
	api.mockResolvedValue(rows);
	const view = render({
		render: () => h(KeepAlive, null, () => active.value ? h(ExplorePicks, {
			subscribed: [], disabled: false, trends: ['film'], preferred: preferred.value, syncing: syncing.value, searching: false, searchFailed: false,
			activity: [{ tag: 'film', authors: 2, posts: 2, latest: 1, created: null, participated: false }],
		}) : null),
	}, { global: { stubs: { MkLoading: true, MkError: true, MkResult: true, MkA: true } } });
	const anchors = () => Array.from(view.container.querySelectorAll<HTMLElement>('[data-scroll-anchor]'), item => item.dataset.scrollAnchor);
	await view.findByText('0');
	if (cached) {
		active.value = false;
		await nextTick();
		returnOrder.mockReturnValueOnce(saved);
		syncing.value = true;
		active.value = true;
		await nextTick();
	} else {
		expect(anchors()).toEqual(saved);
	}
	preferred.value = ['art'];
	await waitFor(() => expect(anchors()).toEqual(saved));
	expect(api).toHaveBeenCalledTimes(3);
	const anchor = view.getByText(saved[14]);
	preferred.value = ['art', 'watching'];
	syncing.value = false;
	await waitFor(() => expect(api).toHaveBeenCalledTimes(5));
	await nextTick();
	expect(anchors()).toEqual(saved);
	expect(view.getByText(saved[14])).toBe(anchor);
	preferred.value = ['new-choice'];
	await waitFor(() => expect(anchors()).toHaveLength(12));
});

test('a viewed story cannot regain first place under a second ID, including a subscribed copy', async () => {
	const text = '最近在练《天空之城》，听过很多版本，还是最喜欢最初的钢琴独奏。 #音乐';
	const copy = { id: 'copy', userId: 'other', text, tags: ['music'] };
	api.mockResolvedValueOnce([{ ...copy, id: 'seen' }]).mockResolvedValueOnce([copy, { id: 'fresh', userId: 'peer' }])
		.mockResolvedValueOnce({ music: 'music' }).mockResolvedValueOnce({}).mockResolvedValueOnce([copy]);
	const view = show();
	await view.findByText('fresh');
	await waitFor(() => expect(view.container.textContent).toBe('freshcopy'));
});

test('deletion during a slow optional request removes a card and prevents it from returning', async () => {
	const pending = Promise.withResolvers<unknown[]>();
	api.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'gone' }, { id: 'keep' }])
		.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockReturnValueOnce(pending.promise);
	const view = show();
	await view.findByText('gone');
	globalEvents.emit('noteDeleted', 'gone');
	await nextTick();
	expect(view.queryByText('gone')).toBeNull();
	pending.resolve([]);
	await waitFor(() => expect(view.emitted().busy?.at(-1)).toEqual([false]));
	expect(view.container.textContent).toBe('keep');
});

test('a fresh visit avoids replaying home impressions with enough alternatives but preserves a return anchor', async () => {
	const rows = ['seen', 'a', 'b', 'c', 'd', 'e'].map(id => ({ id, userId: id }));
	api.mockImplementation(async name => name === 'notes/featured' ? rows : {});
	returnOrder.mockReturnValueOnce(['seen', 'c']);
	const view = show();
	await view.findByText('seen');
	expect(view.container.textContent).toBe('seencabde');
	await view.rerender({ refresh: 1 });
	await waitFor(() => expect(view.container.textContent).toBe('abcde'));
});
