/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import Community from '@/pages/search.community.vue';
import { i18n } from '@/i18n.js';
import { stageSearch } from '@/utility/search-session.js';

const { router, api } = vi.hoisted(() => ({ router: { current: {} }, api: vi.fn() }));
vi.mock('@/router.js', () => ({ mainRouter: router, useRouter: () => router }));
vi.mock('@/i.js', () => ({ $i: { id: 'reader' } }));
vi.mock('@/instance.js', () => ({ instance: { federation: 'none' } }));
vi.mock('@/utility/check-permissions.js', async () => {
	const { ref } = await import('vue');
	return { notesSearchAvailable: ref(true), usersSearchAvailable: ref(true) };
});
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/os.js', () => ({}));
vi.mock('@/composables/use-reading-position.js', () => ({ useReadingPosition: vi.fn() }));
vi.mock('@/composables/use-topic-covers.js', () => ({ useTopicCovers: vi.fn() }));
vi.mock('@/composables/use-topic-subscriptions.js', async () => {
	const { ref } = await import('vue');
	return { useTopicSubscriptions: () => ({ topics: ref([]) }) };
});
vi.mock('@/composables/use-interest-rooms.js', async () => {
	const { ref } = await import('vue');
	return { useInterestRooms: () => ref([]) };
});
vi.mock('@/components/MkNote.vue', () => ({ default: { props: ['note'], template: '<div>{{ note.id }}</div>' } }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<div><slot/></div>' } }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkFollowButton.vue', () => ({ default: {} }));
vi.mock('@/components/MkSwitch.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/components/MkInput.vue', () => ({ default: {
	props: ['modelValue'], emits: ['update:modelValue', 'enter'],
	template: '<div><input type="search" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" @keydown.enter="$emit(\'enter\')"/><slot name="suffix"/></div>',
	methods: { focus: vi.fn(), blur: vi.fn() },
} }));
vi.mock('@/pages/kuping-cover.vue', () => ({ default: {} }));
vi.mock('@/utility/interest-directory.js', () => ({ catalogueName: (id: string) => id }));

function mount() {
	return render(Community, {
		global: { stubs: {
			PageWithHeader: { template: '<div><slot name="header"/><slot/></div>' },
			MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
			MkLoading: true, MkError: true, MkResult: true, MkAvatar: true, MkUserName: true, MkAcct: true,
		} },
	});
}

beforeEach(() => {
	window.history.replaceState({ fromApp: true }, '', '/search');
	api.mockResolvedValue([]);
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	api.mockReset();
	window.history.replaceState(null, '', '/');
	window.localStorage.clear();
});

test('quick search and a cold return retain the results tab without fetching a hidden trending board', async () => {
	api.mockImplementation(async path => path === 'notes/search' ? [{ id: 'post1' }] : []);
	stageSearch(router.current, '摄影');
	const first = mount();
	await first.findByText('post1');
	await fireEvent.click(first.getByText(i18n.ts.notes));
	await first.findByText('post1');
	first.unmount();
	const next = mount();
	await next.findByText('post1');
	expect(next.getByText(i18n.ts.notes).getAttribute('aria-pressed')).toBe('true');
	expect(api.mock.calls.filter(([path, params]) => path === 'hashtags/discover' && !params.query)).toHaveLength(0);
	await fireEvent.click(next.getByLabelText(i18n.ts.clear));
	expect(api.mock.calls.filter(([path, params]) => path === 'hashtags/discover' && !params.query)).toHaveLength(1);
});

test('pressing Enter again during a request or adding trailing whitespace keeps the original results', async () => {
	const posts = Promise.withResolvers<{ id: string }[]>();
	api.mockImplementation(async path => path === 'notes/search' ? posts.promise : []);
	const view = mount();
	await fireEvent.click(view.getByText(i18n.ts.notes));
	const field = view.getByRole('searchbox');
	await fireEvent.update(field, '摄影');
	await fireEvent.keyDown(field, { key: 'Enter' });
	await fireEvent.keyDown(field, { key: 'Enter' });
	expect(api.mock.calls.filter(([path]) => path === 'notes/search')).toHaveLength(1);
	posts.resolve([{ id: 'post1' }]);
	await view.findByText('post1');
	await fireEvent.update(field, '摄影　');
	expect(view.queryByText('post1')).not.toBeNull();
});

test.each(['＃', '＠', '＃ ＃', '＠＠'])('an incomplete %s prompts for input without replacing a search with empty results', async marker => {
	const view = mount();
	const field = view.getByRole('searchbox');
	await fireEvent.update(field, marker);
	await fireEvent.keyDown(field, { key: 'Enter' });
	expect(view.getByRole('status').textContent).toBe(marker.startsWith('＃') ? i18n.ts._community.topicInput : i18n.ts.enterUsername);
	expect(view.getByText(i18n.ts.search).hasAttribute('disabled')).toBe(true);
	expect(window.history.state.communitySearch).toBeUndefined();
	await fireEvent.update(field, marker + 'test');
	expect(view.getByText(i18n.ts.search).hasAttribute('disabled')).toBe(false);
});

test.each(['《', '《》', '《　》'])('an empty work title %s does not run a search or enter history', async marker => {
	vi.useFakeTimers();
	const view = mount();
	const field = view.getByRole('searchbox');
	await fireEvent.update(field, marker);
	await fireEvent.keyDown(field, { key: 'Enter' });
	await vi.advanceTimersByTimeAsync(400);
	expect(view.getByRole('status').textContent).toBe(i18n.ts._kuping.search);
	expect(api.mock.calls.filter(([path, params]) => path !== 'hashtags/discover' || params.query)).toHaveLength(0);
	expect(window.history.state.communitySearch).toBeUndefined();
	await fireEvent.update(field, '《迷宫饭》');
	await fireEvent.keyDown(field, { key: 'Enter' });
	expect(view.queryByRole('status')).toBeNull();
	expect(api).toHaveBeenCalledWith('works/search', expect.objectContaining({ query: '《迷宫饭》' }), undefined, expect.any(AbortSignal));
	await fireEvent.click(view.getByLabelText(i18n.ts.clear));
	expect(view.queryByText(marker)).toBeNull();
});

test('suggestions link directly to topics without a second submit action', async () => {
	vi.useFakeTimers();
	api.mockImplementation(async (path, params) => path === 'hashtags/discover' && params.query ? [{ tag: '摄影社' }] : []);
	const view = mount();
	await fireEvent.update(view.getByRole('searchbox'), '摄影');
	await vi.advanceTimersByTimeAsync(350);
	expect(view.getByText('摄影社').closest('a')?.getAttribute('href')).toBe('/tags/' + encodeURIComponent('摄影社'));
	expect(view.getAllByRole('button').filter(button => button.textContent?.includes(i18n.ts.search))).toHaveLength(1);
});

test('typing without suggestions keeps discovery usable and does not reload the trending board', async () => {
	vi.useFakeTimers();
	const view = mount();
	const field = view.getByRole('searchbox');
	await fireEvent.update(field, '星际');
	await vi.advanceTimersByTimeAsync(350);
	expect(view.getByText(i18n.ts._communitySearch.trending)).toBeTruthy();
	await fireEvent.click(view.getByText(i18n.ts._kuping.name));
	expect(view.getByText(i18n.ts._kuping.explore).closest('a')?.getAttribute('href')).toBe('/works');
	await fireEvent.click(view.getByText(i18n.ts.notes));
	expect(view.getByText(i18n.ts._communitySearch.trending)).toBeTruthy();
	expect(api.mock.calls.filter(([path, params]) => path === 'hashtags/discover' && !params.query)).toHaveLength(1);
});

test.each([1, 2])('combines an exact topic with a unique work only (%i works)', async count => {
	const works = Array.from({ length: count }, (_, i) => ({ id: 's' + i, title: '迷宫饭', tag: i ? '迷宫饭第二季' : '迷宫饭', category: 'anime', count: 0 }));
	api.mockImplementation(async (path, params) => {
		if (path === 'works/search') return works;
		if (path === 'hashtags/discover' && params.query) return [{ tag: '迷宫饭' }];
		return [];
	});
	stageSearch(router.current, '迷宫饭');
	const view = mount();
	await waitFor(() => expect(view.container.querySelectorAll('a[href^="/works/"]:not([href*="?"])')).toHaveLength(count));
	expect([...view.container.querySelectorAll('a[href$="?section=discussion"]')].map(a => a.getAttribute('href')))
		.toEqual(works.map(work => '/works/' + work.id + '?section=discussion'));
	expect(view.container.querySelectorAll('a[href^="/tags/"]')).toHaveLength(1);
	const link = view.container.querySelector('a[href="/works/s0"]');
	const topic = view.container.querySelector('a[href="/tags/' + encodeURIComponent('迷宫饭') + '"]');
	expect(topic).not.toBeNull();
	expect(link).not.toBeNull();
	expect(link?.closest('section') === topic?.closest('section')).toBe(count === 1);
});

test('a new title leaves a stale user filter but preserves an explicit post search', async () => {
	const view = mount();
	const field = view.getByRole('searchbox');
	await fireEvent.click(view.getByText(i18n.ts.users));
	await fireEvent.update(field, '＠bob');
	expect(view.getByText(i18n.ts.users).getAttribute('aria-pressed')).toBe('true');
	await fireEvent.update(field, '《迷宫饭》');
	expect(view.getByText(i18n.ts._communitySearch.all).getAttribute('aria-pressed')).toBe('true');
	await fireEvent.click(view.getByText(i18n.ts.notes));
	await fireEvent.update(field, '＃迷宫饭＃');
	expect(view.getByText(i18n.ts.notes).getAttribute('aria-pressed')).toBe('true');
});
