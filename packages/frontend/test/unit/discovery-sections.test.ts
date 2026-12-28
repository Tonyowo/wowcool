/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { ref } from 'vue';
import { i18n } from '@/i18n.js';
import Catalogue from '@/pages/kuping.vue';
import Topics from '@/pages/explore.topics.vue';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';

const api = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock('@/i.js', () => ({ $i: { id: 'alice' } }));
vi.mock('@/instance.js', () => ({ instance: { interestCategories: [{ id: 'game', name: 'Games' }] } }));
vi.mock('@/router.js', () => ({ mainRouter: {}, useRouter: () => ({ currentRoute: { value: { path: '/works' } }, replace }) }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/utility/paginator.js', () => ({ Paginator: vi.fn() }));
vi.mock('@/os.js', () => ({ confirm: vi.fn() }));
vi.mock('@/composables/use-reading-position.js', () => ({ useReadingPosition: vi.fn() }));
vi.mock('@/composables/use-topic-covers.js', () => ({ useTopicCovers: () => new Map() }));
vi.mock('@/composables/use-topic-subscriptions.js', () => ({ useTopicSubscriptions: vi.fn(() => ({ topics: { value: [] } })) }));
vi.mock('@/composables/use-watchlist.js', () => ({ watchlist: { value: null }, refreshProgress: vi.fn() }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkWorkInterest.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<span><slot/></span>' } }));
vi.mock('@/components/MkInput.vue', () => ({ default: { template: '<input/>' } }));
vi.mock('@/components/MkNotesTimeline.vue', () => ({ default: {} }));
vi.mock('@/pages/discussion-updates.vue', () => ({ default: {} }));
vi.mock('@/pages/explore.picks.vue', () => ({ default: {} }));
vi.mock('@/pages/discovery-cover.vue', () => ({ default: {} }));
vi.mock('@/pages/kuping-frame.vue', () => ({ default: { template: '<slot name="header"/><slot/>' } }));
vi.mock('@/pages/kuping-cover.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-alerts.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-recommendations.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-essays.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-lookup.vue', () => ({ default: {} }));

const global = { stubs: {
	MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
	MkLoading: true, MkError: true, MkUserName: true, MkTime: true, MkAvatar: true,
	MkResult: { props: ['text'], template: '<div><span>{{ text }}</span><slot/></div>' },
} };

afterEach(() => {
	cleanup();
	vi.mocked(useTopicSubscriptions).mockClear();
	api.mockReset();
	replace.mockReset();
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
