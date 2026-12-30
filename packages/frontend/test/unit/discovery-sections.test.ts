/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { globalEvents } from '@/events.js';
import { i18n } from '@/i18n.js';
import Catalogue from '@/pages/kuping.vue';
import Topics from '@/pages/explore.topics.vue';
import Tag from '@/pages/tag.vue';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { recentShelf } from '@/composables/use-work-interest.js';
import { readingScope, useReadingPosition } from '@/composables/use-reading-position.js';

const refreshFeed = vi.hoisted(() => vi.fn());
const compose = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const route = vi.hoisted(() => ({ path: '/works', tag: '' }));
vi.mock('@/i.js', () => ({ $i: { id: 'alice', policies: {} }, iAmAdmin: false }));
vi.mock('@/instance.js', () => ({ instance: { interestCategories: [{ id: 'game', name: 'Games', topics: [] }] } }));
vi.mock('@/router.js', () => ({ mainRouter: {}, useRouter: () => ({
	currentRoute: { value: route }, current: { props: { get: () => route.tag } }, replace,
}) }));
vi.mock('@/preferences.js', () => ({ prefer: { s: {} } }));
vi.mock('@/composables/use-interest-rooms.js', () => ({ useInterestRooms: () => ref([]) }));
vi.mock('@/composables/use-creator-suggestions.js', () => ({ useCreatorSuggestions: () => ({}) }));
vi.mock('@/pages/gallery/discovery.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/pages/watch-progress.vue', () => ({ default: {} }));
vi.mock('@/pages/kuping-cast.vue', () => ({ default: {} }));
vi.mock('@/components/MkPagination.vue', () => ({ default: {} }));
vi.mock('@/components/MkNote.vue', () => ({ default: { template: '<div data-testid="featured"/>' } }));
vi.mock('@/pages/search.results.vue', () => ({ __esModule: true, default: { props: ['session'], template: '<div data-testid="popular" :data-session="session"/>' } }));
vi.mock('@/components/MkGalleryPostPreview.vue', () => ({ default: {} }));
vi.mock('@/components/MkCreatorRow.vue', () => ({ default: {} }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/utility/paginator.js', () => ({ Paginator: class {
	items = { value: [] };
	init = refreshFeed;
} }));
vi.mock('@/os.js', () => ({ confirm: vi.fn(), post: compose }));
vi.mock('@/composables/use-reading-position.js', () => ({ useReadingPosition: vi.fn(), readingScope: vi.fn() }));
vi.mock('@/composables/use-topic-covers.js', () => ({ useTopicCovers: () => ref(new Map()) }));
vi.mock('@/composables/use-topic-subscriptions.js', () => ({ useTopicSubscriptions: vi.fn(() => ({ topics: ref([]) })) }));
vi.mock('@/composables/use-watchlist.js', () => ({ watchlist: { value: null }, progressLoading: ref(false), refreshProgress: vi.fn() }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkWorkInterest.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<span><slot/></span>' } }));
vi.mock('@/components/MkInput.vue', () => ({ default: { template: '<input/>' } }));
vi.mock('@/components/MkNotesTimeline.vue', () => ({ default: { template: '<div data-testid="timeline"><slot name="empty"/></div>' } }));
vi.mock('@/pages/discussion-updates.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/pages/explore.picks.vue', () => ({ default: {} }));
vi.mock('@/pages/discovery-cover.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-frame.vue', () => ({ default: { template: '<slot name="header"/><slot/>' } }));
vi.mock('@/pages/kuping-cover.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-alerts.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-recommendations.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-essays.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-lookup.vue', () => ({ default: {} }));

const global = { stubs: {
	PageWithHeader: { template: '<slot/>' },
	MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
	MkLoading: true, MkError: { template: '<button data-testid="retry" @click="$emit(\'retry\')"/>' }, MkUserName: true, MkTime: true, MkAvatar: true,
	MkResult: { props: ['text'], template: '<div><span>{{ text }}</span><slot/></div>' },
} };

afterEach(() => {
	cleanup();
	route.path = '/works';
	route.tag = '';
	recentShelf.value = [];
	vi.useRealTimers();
	vi.mocked(useTopicSubscriptions).mockClear();
	vi.mocked(readingScope).mockReset();
	api.mockReset();
	replace.mockReset();
});

test.each([
	['media', '摄影', 'media'],
	['creations', '摄影_ep3', 'latest'],
	['bad', '摄影', 'latest'],
	['mine', '别的话题', 'latest'],
])('a cold topic page restores only a valid %s scope for %s', async (key, tag, expected) => {
	const currentTag = key === 'mine' ? '摄影' : tag;
	api.mockResolvedValue(undefined);
	vi.mocked(readingScope).mockReturnValueOnce(JSON.stringify([key, [tag]]));
	render(Tag, { props: { tag: currentTag }, global });
	expect(vi.mocked(useReadingPosition).mock.lastCall?.[1]()).toEqual(JSON.stringify([expected, [currentTag]]));
});

test('popular posts own the restored reading session', async () => {
	api.mockResolvedValue(undefined);
	const session = JSON.stringify(['popular', ['摄影']]);
	vi.mocked(readingScope).mockReturnValueOnce(session);
	const view = render(Tag, { props: { tag: '摄影' }, global });
	expect((await view.findByTestId('popular')).dataset.session).toEqual(session);
	expect(vi.mocked(useReadingPosition).mock.lastCall?.[1]()).toBeUndefined();
});

test.each([true, false])('a deferred featured feed respects an intervening choice (%s)', async chooseLatest => {
	const overview = Promise.withResolvers<unknown>();
	api.mockReturnValue(overview.promise);
	vi.mocked(readingScope).mockReturnValueOnce(JSON.stringify(['featured', ['摄影']]));
	const view = render(Tag, { props: { tag: '摄影' }, global });
	if (chooseLatest) await fireEvent.click(view.getByRole('button', { name: i18n.ts._communitySearch.latest }));
	overview.resolve({ canonical: '摄影', featured: [{ id: 'picked' }] });
	await view.findByRole('button', { name: i18n.ts._community.govFeatured });
	expect(!!view.queryByTestId('featured')).toBe(!chooseLatest);
});

test.each(['电影', '已取消'])('subscription return waits for the registry and validates %s once', async savedTag => {
	const sharedSubscriptions = {
		topics: ref<string[]>([]), failed: ref(false), loading: ref(true), saving: ref(false), refresh: vi.fn(), toggle: vi.fn(),
	};
	vi.mocked(readingScope).mockReturnValueOnce(JSON.stringify(['subscriptions', savedTag]));
	const view = render(Topics, { props: { subscriptions: true, sharedSubscriptions }, global });
	expect(view.queryByTestId('timeline')).toBeNull();
	sharedSubscriptions.topics.value = ['摄影', '电影'];
	sharedSubscriptions.loading.value = false;
	await nextTick();
	const scope = vi.mocked(useReadingPosition).mock.lastCall![1];
	expect(scope()).toBe(JSON.stringify(['subscriptions', savedTag === '电影' ? savedTag : null]));
	await fireEvent.click(view.getByRole('button', { name: '#摄影' }));
	sharedSubscriptions.topics.value = ['电影', '摄影', '已取消'];
	await nextTick();
	expect(scope()).toBe(JSON.stringify(['subscriptions', '摄影']));
});

test('a single subscription reuses the topic draft and only refreshes for our matching public post', async () => {
	const sharedSubscriptions = {
		topics: ref(['摄影']), failed: ref(false), loading: ref(false), saving: ref(false), refresh: vi.fn(), toggle: vi.fn(),
	};
	const view = render(Topics, { props: { subscriptions: true, sharedSubscriptions }, global });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.topicPost }));
	expect(compose).toHaveBeenCalledWith(expect.objectContaining({ initialHashtags: '#摄影', localDraftKey: 'topic:' + encodeURIComponent('摄影') + ':alice' }));
	const note = { userId: 'alice', visibility: 'public', tags: ['摄影'] };
	for (const changes of [{ userId: 'other' }, { visibility: 'specified' }, { tags: ['电影'] }, { replyId: 'comment' }]) {
		globalEvents.emit('notePosted', { ...note, ...changes } as never);
	}
	expect(refreshFeed).not.toHaveBeenCalled();
	globalEvents.emit('notePosted', note as never);
	expect(refreshFeed).toHaveBeenCalledExactlyOnceWith({ keepUntilSuccess: true });
});

test('a late alias lookup never redirects another topic and applies on back only to the original page', async () => {
	const active = ref(true);
	const lookup = Promise.withResolvers<{ canonical: string }>();
	api.mockReturnValue(lookup.promise);
	route.path = '/tags/:tag';
	route.tag = '原话题';
	render(defineComponent({
		setup: () => () => h(KeepAlive, null, { default: () => active.value ? h(Tag, { tag: '原话题' }) : null }),
	}), { global });
	active.value = false;
	route.tag = '其他话题';
	await nextTick();
	lookup.resolve({ canonical: '合并话题' });
	await lookup.promise;
	await nextTick();
	expect(replace).not.toHaveBeenCalled();
	route.tag = '原话题';
	active.value = true;
	await nextTick();
	expect(replace).toHaveBeenCalledExactlyOnceWith('/tags/:tag', { params: { tag: '合并话题' } });
});

test('embedded topic search reuses the discovery board without reordering it or repeating the request', async () => {
	const recentTopics = ['摄影', '电影'].map((tag, latest) => ({ tag, latest, authors: 1, posts: 1, created: null, participated: false }));
	const view = render(Topics, { props: { subscriptions: false, recentTopics }, global });
	expect(view.getAllByRole('link').map(link => link.textContent)).toEqual(['电影', '摄影']);
	expect(recentTopics.map(item => item.tag)).toEqual(['摄影', '电影']);
	expect(api).not.toHaveBeenCalled();
	await view.rerender({ initialQuery: '新番' });
	api.mockResolvedValue([]);
	await view.findByText(i18n.ts._communitySearch.empty);
	expect(api).toHaveBeenCalledExactlyOnceWith('hashtags/discover', { query: '新番' }, undefined, expect.any(AbortSignal));
	await view.rerender({ initialQuery: '' });
	expect(view.getAllByRole('link')).toHaveLength(2);
	expect(api).toHaveBeenCalledOnce();
});

test('changing or closing a topic search cancels stale requests and a stalled query can retry', async () => {
	vi.useFakeTimers();
	const signals: AbortSignal[] = [];
	api.mockImplementation((_path, _params, _token, signal: AbortSignal) => new Promise((_, reject) => {
		signals.push(signal);
		signal.addEventListener('abort', () => reject(new Error('aborted')));
	}));
	const view = render(Topics, { props: { subscriptions: false }, global });
	await view.rerender({ initialQuery: '摄影' });
	expect(signals[0].aborted).toBe(true);
	await vi.advanceTimersByTimeAsync(250);
	expect(view.queryByTestId('retry')).toBeNull();
	await vi.advanceTimersByTimeAsync(10000);
	expect(signals[1].aborted).toBe(true);
	await fireEvent.click(view.getByTestId('retry'));
	expect(signals[2].aborted).toBe(false);
	view.unmount();
	expect(signals[2].aborted).toBe(true);
});

test('a subscription refresh or failure keeps the timeline mounted and dropping to one topic removes the redundant detail link', async () => {
	const sharedSubscriptions = {
		topics: ref(['摄影', '电影']), failed: ref(false), loading: ref(false), saving: ref(false), refresh: vi.fn(), toggle: vi.fn(),
	};
	const view = render(Topics, { props: { subscriptions: true, sharedSubscriptions }, global });
	await fireEvent.click(view.getByRole('button', { name: '#摄影' }));
	const timeline = view.getByTestId('timeline');
	sharedSubscriptions.loading.value = true;
	await nextTick();
	expect(view.getByTestId('timeline')).toBe(timeline);
	sharedSubscriptions.failed.value = true;
	sharedSubscriptions.loading.value = false;
	await nextTick();
	expect(view.getByTestId('timeline')).toBe(timeline);
	sharedSubscriptions.failed.value = false;
	sharedSubscriptions.topics.value = ['摄影'];
	await nextTick();
	expect(view.getByTestId('timeline')).toBe(timeline);
	expect(view.getAllByRole('link')).toHaveLength(1);
});

test('embedded search leaves the sync warning to its parent and places close before the results', async () => {
	api.mockResolvedValue([]);
	const sharedSubscriptions = {
		topics: ref<string[]>([]), failed: ref(true), loading: ref(false), saving: ref(false), refresh: vi.fn(), toggle: vi.fn(),
	};
	const view = render(Topics, { props: { subscriptions: false, sharedSubscriptions }, global });
	expect(useTopicSubscriptions).not.toHaveBeenCalled();
	const close = view.getByRole('button', { name: i18n.ts.close });
	expect(view.queryByRole('alert')).toBeNull();
	const heading = view.getByRole('heading');
	expect(close.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	await fireEvent.click(close);
	expect(view.emitted().close).toHaveLength(1);
});

test('book titles and balanced full-width tags find the same topic without merging free words', async () => {
	api.mockResolvedValue([{ tag: '迷宫饭第二季' }]);
	const view = render(Topics, { props: { subscriptions: false, initialQuery: '《迷宫饭 第二季》' }, global });
	const link = await view.findByRole('link');
	expect(link.getAttribute('href')).toBe('/tags/' + encodeURIComponent('迷宫饭第二季'));
	await view.rerender({ initialQuery: '＃迷宫饭 第二季＃' });
	await view.findByRole('link');
	expect(api.mock.calls.map(([, params]) => params.query)).toEqual(['迷宫饭第二季', '迷宫饭第二季']);
});

test('an empty topic query result gives different guidance from an empty directory', async () => {
	api.mockResolvedValue([]);
	const view = render(Topics, { props: { subscriptions: false }, global });
	await view.findByText(i18n.ts._community.topicsEmpty);
	expect(view.queryByRole('link')).toBeNull();
	await view.rerender({ initialQuery: '＃春日散步＃' });
	await view.findByText(i18n.ts._communitySearch.empty);
	expect(view.getByRole('link').getAttribute('href')).toBe('/tags/' + encodeURIComponent('春日散步'));
	expect(view.queryByText(i18n.ts._community.topicsEmpty)).toBeNull();
	await view.rerender({ initialQuery: 'two tags' });
	expect(view.queryByRole('link')).toBeNull();
});

const games = ['first', 'second', 'third'].map(id => ({ id, title: id, category: 'game', mediaInfo: '' }));

test('overlapping catalogue pages keep unique IDs and advance the raw offset across failures and same-title seasons', async () => {
	const pages = Array.from({ length: 41 }, (_, i) => ({ ...games[0], id: String(i), mediaInfo: '季：' + (i + 1), title: i < 2 ? '同名不同季' : '作品' + i }));
	const offsets: number[] = [];
	api.mockImplementation(async (path: string, params: { offset: number }) => {
		if (path !== 'works/search') return { items: [] };
		offsets.push(params.offset);
		if (offsets.length === 2) throw new Error('offline');
		const start = params.offset ? params.offset - 1 : 0;
		return pages.slice(start, start + 21);
	});
	const view = render(Catalogue, { props: { query: '作品' }, global });
	await fireEvent.click(await view.findByText(i18n.ts.more));
	await fireEvent.click(await view.findByTestId('retry'));
	await fireEvent.click(await view.findByText(i18n.ts.more));
	await view.findByText('作品40');
	expect(offsets).toEqual([0, 20, 20, 40]);
	expect(view.getAllByText('同名不同季')).toHaveLength(2);
	expect(view.container.querySelectorAll('[data-scroll-anchor]')).toHaveLength(41);
	for (const id of ['0', '1']) {
		const links = view.container.querySelectorAll('a[href="/works/' + id + '?section=discussion"]');
		expect(links).toHaveLength(1);
		expect(links[0].getAttribute('aria-label')).toContain(i18n.tsx._kuping.mediaSeasonNumber({ n: Number(id) + 1 }));
	}
	expect(view.queryByText(i18n.ts.more)).toBeNull();
});

test('returning to a cached catalogue after losing connection keeps its visible shelf', async () => {
	const active = ref(true);
	let called = 0;
	api.mockImplementation(async (path: string) => {
		if (path === 'works/library') return { items: [] };
		if (path !== 'works/discover') return games;
		if (++called > 1) throw new Error('offline');
		return { daily: games.slice(0, 2), hot: [], fresh: [], season: [], reviews: [], categories: [] };
	});
	const view = render(defineComponent({
		setup: () => () => h(KeepAlive, null, { default: () => active.value ? h(Catalogue, { initialCategory: 'game' }) : null }),
	}), { global });
	const shelf = await view.findByText(i18n.ts._kuping.dailyShelf);
	active.value = false;
	await nextTick();
	active.value = true;
	await nextTick();
	await nextTick();
	expect(called).toBe(2);
	expect(view.getByText(i18n.ts._kuping.dailyShelf)).toBe(shelf);
	expect(view.getByTestId('retry')).toBeTruthy();
});

test('a category miss can search across categories without losing the title or alias', async () => {
	api.mockImplementation(async (path: string, params: { category?: string }) => {
		if (path === 'works/library') return { items: [] };
		if (path !== 'works/search' || params.category) return [];
		return [{ ...games[0], title: '星际穿越', category: 'film', aliases: 'Interstellar', year: 2014 }];
	});
	const view = render(Catalogue, { props: { initialCategory: 'game', query: 'Interstellar' }, global });
	await fireEvent.click(await view.findByText(i18n.ts._communitySearch.moreScope));
	await view.findByText('星际穿越');
	expect(replace).toHaveBeenCalledWith('/works', { query: { q: 'Interstellar' } });
	expect(api).toHaveBeenLastCalledWith('works/search', expect.objectContaining({ query: 'Interstellar', category: undefined }), undefined, expect.any(AbortSignal));
	expect(view.getByText('Interstellar')).toBeTruthy();
	expect(view.getByRole('heading').textContent).toContain(i18n.ts._communitySearch.results);
	expect(view.queryByText(i18n.ts._kuping.ranking)).toBeNull();
});

test('clearing the search field keeps it focused when the URL catches up', async () => {
	api.mockResolvedValue([]);
	const view = render(Catalogue, { props: { query: 'unknown' }, global });
	const input = view.getByRole('searchbox');
	await fireEvent.click(await view.findByText(i18n.ts._communitySearch.clearInput));
	await view.rerender({ query: undefined });
	expect(view.getByRole('searchbox')).toBe(input);
	expect(document.activeElement).toBe(input);
});

test('catalogue anchors wait for the matching category and search URL before attaching', async () => {
	api.mockResolvedValue([]);
	const view = render(Catalogue, { props: { query: '电影', initialCategory: 'game' }, global });
	const scope = vi.mocked(useReadingPosition).mock.calls.at(-1)![1];
	expect(scope()).toBe(JSON.stringify(['电影', 'game', undefined]));
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.all }));
	expect(scope()).toBeUndefined();
	await view.rerender({ initialCategory: undefined });
	expect(scope()).toBe(JSON.stringify(['电影', '', undefined]));
	await fireEvent.update(view.getByRole('searchbox'), '动画');
	expect(scope()).toBeUndefined();
	await view.rerender({ query: '动画' });
	expect(scope()).toBe(JSON.stringify(['动画', '', undefined]));
});

function catalogue(daily: typeof games, hot: typeof games = [], initialCategory = 'game', season: typeof games = []) {
	api.mockImplementation(async (path: string) => path === 'works/discover'
		? { daily, hot, fresh: [], season, reviews: [], categories: [{ id: 'game', count: 3 }] }
		: games);
	return render(Catalogue, { props: { initialCategory }, global });
}

test('a daily shelf covering an entire category in another order leaves the catalogue and ranking link intact', async () => {
	const view = catalogue([...games].reverse());
	await view.findByText('first');
	expect(view.queryByText(i18n.ts._kuping.dailyShelf)).toBeNull();
	expect(view.container.querySelectorAll('a[href="/works/second"]')).toHaveLength(1);
	expect(view.container.querySelector('a[href="/works/second"]')?.textContent).toBe('second');
	expect(view.container.querySelector('a[href="/works/ranking?category=game"]')).not.toBeNull();
});

test('the daily selection remains when it covers only part of a category', async () => {
	await catalogue(games.slice(0, 2)).findByText(i18n.ts._kuping.dailyShelf);
});

test('the complete category keeps the seasonal feature without repeating the daily shelf', async () => {
	const view = catalogue(games.slice(0, 2), [], 'game', games.slice(2));
	await view.findByText('first');
	expect(view.queryByText(i18n.ts._kuping.dailyShelf)).toBeNull();
	expect(view.getByText(i18n.ts._kuping.featured)).toBeTruthy();
});

test('a seasonal pick already visible on the daily shelf is shown only once above the catalogue', async () => {
	const view = catalogue(games.slice(0, 2), [], 'game', games.slice(0, 1));
	await view.findByText(i18n.ts._kuping.dailyShelf);
	expect(view.queryByText(i18n.ts._kuping.featured)).toBeNull();
});

test('identical titles with different work IDs do not count as a duplicate category', async () => {
	const daily = games.map(game => ({ ...game, id: game.id + '-season-2' }));
	await catalogue(daily).findByText(i18n.ts._kuping.dailyShelf);
});

test('a small catalogue keeps rank positions without repeating covers', async () => {
	const view = catalogue([], [...games].reverse());
	await view.findByText(i18n.ts._kuping.hotWeek);
	expect(view.container.querySelectorAll('a[href="/works/first"]')).toHaveLength(1);
	expect(view.container.querySelector('a[href="/works/first"]')?.textContent).toContain('3');
	expect(view.container.querySelector('a[href="/works/third"]')!.compareDocumentPosition(view.container.querySelector('a[href="/works/first"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	expect(view.container.querySelector('a[href="/works/ranking?category=game&board=hot"]')).not.toBeNull();
});

test('the all-works landing page keeps the daily shelf', async () => {
	await catalogue(games, [], '').findByText(i18n.ts._kuping.dailyShelf);
});

test.each([false, true])('recent interests do not repeat as daily picks but genuine chart positions remain (ranked=%s)', async ranked => {
	recentShelf.value = [{ id: 'second', title: 'second', category: 'game', hasSubtitles: false }];
	const view = catalogue(games, ranked ? games : [], '');
	await view.findByText(ranked ? i18n.ts._kuping.hotWeek : i18n.ts._kuping.dailyShelf);
	expect(view.container.querySelector('[data-scroll-anchor="hot-second"]') != null).toBe(ranked);
	expect(view.container.querySelector('[data-scroll-anchor="hot-first"]')).not.toBeNull();
	expect(view.container.querySelector('[data-scroll-anchor="second"]')).not.toBeNull();
});
