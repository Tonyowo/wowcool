/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { ref } from 'vue';
import { i18n } from '@/i18n.js';
import Interests from '@/pages/explore.interests.vue';
import { discussionLabel } from '@/utility/discussion-post.js';
import { topicLimit } from '@/utility/community-topics.js';
import { globalEvents } from '@/events.js';

const { api, read, write, remove, findTags, findWorks, account } = vi.hoisted(() => ({
	api: vi.fn(), read: vi.fn(), write: vi.fn(), remove: vi.fn(), findTags: vi.fn(), findWorks: vi.fn(),
	account: { id: 'newcomer', notesCount: 0 },
}));

vi.mock('@/i.js', () => ({ $i: account }));
vi.mock('@/instance.js', () => ({ instance: { interestCategories: [
	{ id: 'anime', name: '动漫', topics: ['动漫', '晴空_ep6'], works: [{ tag: '晴空', title: '晴空', cover: '', characters: [] }] },
	{ id: 'game', name: '游戏', topics: ['游戏'], works: [{ tag: '冒险', title: '冒险', cover: '', characters: [] }, { tag: '星际远航' }] },
] } }));
vi.mock('@/os.js', () => ({ alert: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api, misskeyApiGet: async () => [{ tag: '摄影' }] }));
vi.mock('@/components/MkCreatorRow.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/components/MkInput.vue', () => ({ default: {
	props: ['modelValue'], emits: ['update:modelValue'],
	template: '<div><input type="search" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"/><slot name="suffix"/></div>',
	methods: { focus(this: { $el: HTMLElement }) { this.$el.querySelector('input')?.focus(); } },
} }));
vi.mock('@/composables/use-creator-suggestions.js', () => ({
	useCreatorSuggestions: () => ({ people: ref([]), busy: ref(false), error: ref(false), recommend: vi.fn() }),
}));

beforeEach(() => {
	read.mockResolvedValue({});
	findWorks.mockResolvedValue([]);
	findTags.mockResolvedValue([]);
	api.mockImplementation(async (path: string, params: { key: string; query: string }, _token, signal: AbortSignal) => {
		switch (path) {
			case 'i/registry/get-all': return read();
			case 'i/registry/set': return write(params.key);
			case 'i/registry/remove': return remove(params.key);
			case 'hashtags/search': return findTags(params.query, signal);
			case 'works/search': return findWorks(params.query, signal);
			default: return [];
		}
	});
});

afterEach(() => {
	cleanup();
	account.id = 'newcomer';
	vi.resetAllMocks();
});

async function mount(step: 'topics' | 'people' | 'explore' = 'topics') {
	const view = render(Interests, {
		props: step === 'explore' ? {} : { step, searchable: step === 'topics' },
		global: { stubs: { MkLoading: true, MkError: true } },
	});
	await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
	if (step === 'topics') await waitFor(() => expect(view.getByTitle('晴空').hasAttribute('disabled')).toBe(false));
	if (step === 'explore') await waitFor(() => expect(view.getByText('摄影').hasAttribute('disabled')).toBe(false));
	return view;
}

test('a full-width hash prompts for the topic name without searching', async () => {
	const view = await mount();
	await fireEvent.update(view.getByRole('searchbox'), '＃');
	expect(view.getByRole('status').textContent).toContain(i18n.ts._community.topicInput);
	expect(findTags).not.toHaveBeenCalled();
});

test('leaving local users during a slow save still submits all queued interests in order', async () => {
	const first = Promise.withResolvers<void>();
	write.mockReturnValueOnce(first.promise);
	const view = await mount('explore');
	for (const tag of ['动漫', '游戏', '摄影']) await fireEvent.click(view.getByText(tag));
	expect(write).toHaveBeenCalledTimes(1);
	view.unmount();
	first.resolve();
	await waitFor(() => expect(write.mock.calls).toEqual([['tag:动漫'], ['tag:游戏'], ['tag:摄影']]));
});

test('a detached picker cannot submit or announce changes to a different account', async () => {
	const first = Promise.withResolvers<void>();
	write.mockReturnValueOnce(first.promise);
	const view = await mount('explore');
	await fireEvent.click(view.getByText('动漫'));
	await fireEvent.click(view.getByText('游戏'));
	view.unmount();
	const changed = vi.fn();
	globalEvents.on('communityTopicsChanged', changed);
	try {
		account.id = 'other';
		first.resolve();
		await new Promise(resolve => setTimeout(resolve, 0));
		expect(write.mock.calls).toEqual([['tag:动漫']]);
		expect(changed).not.toHaveBeenCalled();
	} finally {
		globalEvents.off('communityTopicsChanged', changed);
	}
});

test('closing the setup wizard still aborts the pending batch', async () => {
	const first = Promise.withResolvers<void>();
	write.mockReturnValueOnce(first.promise);
	const view = await mount();
	await fireEvent.click(view.getByTitle('晴空'));
	await fireEvent.click(view.getByTitle('冒险'));
	const signal = api.mock.calls.find(([path]) => path === 'i/registry/set')?.[3];
	view.unmount();
	expect(signal.aborted).toBe(true);
	first.resolve();
	await new Promise(resolve => setTimeout(resolve, 0));
	expect(write.mock.calls).toEqual([['tag:晴空']]);
});

test('different taps queue behind a slow write, while tapping the same option twice cannot undo it', async () => {
	const first = Promise.withResolvers<void>();
	write.mockReturnValueOnce(first.promise);
	const view = await mount();
	const a = view.getByTitle('晴空');
	const b = view.getByTitle('冒险');
	await fireEvent.click(a);
	await fireEvent.click(a);
	expect(a.getAttribute('aria-busy')).toBe('true');
	expect(b.hasAttribute('disabled')).toBe(false);
	await fireEvent.click(b);
	expect(write).toHaveBeenCalledTimes(1);
	first.resolve();
	await waitFor(() => expect(b.getAttribute('aria-pressed')).toBe('true'));
	expect(a.getAttribute('aria-pressed')).toBe('true');
	expect(write.mock.calls).toEqual([['tag:晴空'], ['tag:冒险']]);
	expect(remove).not.toHaveBeenCalled();
	expect(view.emitted('selection').at(-1)).toEqual(['冒险', false]);
});

test('a failed subscription keeps previous picks visible and retry actually saves the failed choice', async () => {
	read.mockResolvedValue({ 'tag:冒险': '冒险' });
	write.mockRejectedValueOnce(new Error('offline'));
	const view = await mount();
	await fireEvent.click(view.getByTitle('晴空'));
	await view.findByRole('alert');
	expect(view.getByTitle('冒险').getAttribute('aria-pressed')).toBe('true');
	expect(view.getByTitle('晴空').getAttribute('aria-pressed')).toBe('false');
	expect(view.emitted('selection').at(-1)).toEqual(['冒险', false]);
	await fireEvent.click(view.getByText(i18n.ts.retry));
	await waitFor(() => expect(view.getByTitle('晴空').getAttribute('aria-pressed')).toBe('true'));
	expect(view.queryByRole('alert')).toBeNull();
	expect(read).toHaveBeenCalledTimes(2);
	expect(write.mock.calls).toEqual([['tag:晴空'], ['tag:晴空']]);
});

test('lost unsubscribe response and failed readback never re-subscribe on retry', async () => {
	read.mockResolvedValueOnce({ 'tag:晴空': '晴空' }).mockRejectedValueOnce(new Error('offline'));
	remove.mockRejectedValueOnce(new Error('lost response'));
	const view = await mount();
	await fireEvent.click(view.getByTitle('晴空'));
	await fireEvent.click(await view.findByText(i18n.ts.retry));
	await view.findByRole('alert');
	const updated = vi.fn();
	globalEvents.once('communityTopicsChanged', updated);
	await fireEvent.click(view.getByText(i18n.ts.retry));
	await waitFor(() => expect(view.getByTitle('晴空').getAttribute('aria-pressed')).toBe('false'));
	expect(updated).toHaveBeenCalledWith([]);
	expect(remove).toHaveBeenCalledTimes(1);
	expect(write).not.toHaveBeenCalled();
});

test('an addition blocked by a full registry on retry stays pending until a slot is freed', async () => {
	write.mockRejectedValueOnce(new Error('offline'));
	const view = await mount();
	await fireEvent.click(view.getByTitle('晴空'));
	const full = Object.fromEntries(Array.from({ length: topicLimit }, (_, i) => ['tag:摄影' + i, '摄影' + i]));
	read.mockResolvedValue(full);
	await fireEvent.click(await view.findByText(i18n.ts.retry));
	const warning = await view.findByRole('alert');
	expect(warning.textContent).toContain(i18n.tsx._community.topicLimit({ count: topicLimit }));
	expect(warning.textContent).toContain('#晴空');
	expect(write).toHaveBeenCalledTimes(1);
	expect(view.emitted('selection').at(-1)).toEqual(['摄影0', false]);
	await fireEvent.click(view.getByText('#摄影0'));
	await waitFor(() => expect(view.getByTitle('晴空').getAttribute('aria-pressed')).toBe('true'));
	expect(remove.mock.calls).toEqual([['tag:摄影0']]);
	expect(write.mock.calls).toEqual([['tag:晴空'], ['tag:晴空']]);
	expect(view.queryByRole('alert')).toBeNull();
});

test('legacy catalogue items without titles remain labelled and searchable by tag', async () => {
	const view = await mount();
	expect(view.getByTitle('星际远航').textContent).toContain('星际远航');
	await fireEvent.update(view.getByRole('searchbox'), '远航');
	await fireEvent.click(await view.findByTitle('星际远航'));
	expect(write.mock.calls).toEqual([['tag:星际远航']]);
	expect(view.queryByText(i18n.ts._communitySearch.searchFailed)).toBeNull();
});

test('topic loading errors in meet people can recover, episode labels compose the original tag', async () => {
	read.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ 'tag:晴空_ep6': '晴空_ep6' });
	const view = await mount('people');
	expect(view.getByTestId('setup-first-post')).toBeTruthy();
	await fireEvent.click(await view.findByText(i18n.ts.retry));
	const chip = await view.findByText('#' + discussionLabel('晴空_ep6'));
	expect(view.getByText(i18n.ts._communityLayout.firstTopicHint)).toBeTruthy();
	expect(view.queryByRole('alert')).toBeNull();
	await fireEvent.click(chip);
	expect(view.emitted('compose')).toEqual([['晴空_ep6']]);
});

test('book marks preserve catalogue intent and still match an offline starter title and its topic', async () => {
	findWorks.mockRejectedValueOnce(new Error('offline'));
	const view = await mount();
	await fireEvent.update(view.getByRole('searchbox'), '《晴空》');
	await view.findByText(i18n.ts._communitySearch.searchFailed);
	expect(findWorks).toHaveBeenCalledWith('《晴空》', expect.any(AbortSignal));
	expect(findTags).toHaveBeenCalledWith('晴空', expect.any(AbortSignal));
	expect(view.getAllByText('晴空')).toHaveLength(1);
});

test('Chinese wrapped searches use the plain title and preserve usable results on partial failure', async () => {
	findTags.mockResolvedValue(['晴空', '晴空_ep6']);
	findWorks.mockRejectedValueOnce(new Error('offline'));
	const view = await mount();
	await fireEvent.update(view.getByRole('searchbox'), '＃晴空＃');
	await view.findByText(i18n.ts._communitySearch.searchFailed);
	expect(findWorks).toHaveBeenCalledWith('晴空', expect.any(AbortSignal));
	expect(view.getByTitle('晴空')).toBeTruthy();
	expect(view.getByText('#' + discussionLabel('晴空_ep6'))).toBeTruthy();
	expect(view.getAllByText('晴空')).toHaveLength(1);
	await fireEvent.click(view.getByText(i18n.ts.retry));
	await waitFor(() => expect(findWorks).toHaveBeenCalledTimes(2));
	expect(view.queryByText(i18n.ts._communitySearch.searchFailed)).toBeNull();
});

test('an old search cannot overwrite a new query and an empty result can return to the picker', async () => {
	const stale = Promise.withResolvers<string[]>();
	findTags.mockReturnValueOnce(stale.promise);
	const view = await mount();
	const field = view.getByRole('searchbox');
	await fireEvent.update(field, '星');
	await waitFor(() => expect(findTags).toHaveBeenCalledTimes(1));
	await fireEvent.update(field, '不匹配');
	await view.findByText(i18n.ts._communitySearch.empty);
	stale.resolve(['星空']);
	await stale.promise;
	expect(findTags.mock.calls[0][1].aborted).toBe(true);
	expect(view.queryByText('#星空')).toBeNull();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._communitySearch.clearInput }));
	expect(view.getByTitle('晴空')).toBeTruthy();
	expect(document.activeElement).toBe(field);
});

test('a failed batch stays recoverable if another view updates topics, retry skips confirmed changes', async () => {
	const write1 = Promise.withResolvers<void>();
	write.mockReturnValueOnce(write1.promise);
	const view = await mount();
	await fireEvent.click(view.getByTitle('晴空'));
	await fireEvent.click(view.getByTitle('冒险'));
	write1.reject(new Error('connection closed'));
	await view.findByRole('alert');
	globalEvents.emit('communityTopicsChanged', ['摄影']);
	read.mockResolvedValue({ 'tag:摄影': '摄影', 'tag:晴空': '晴空' });
	await fireEvent.click(await view.findByText(i18n.ts.retry));
	await waitFor(() => expect(view.getByTitle('冒险').getAttribute('aria-pressed')).toBe('true'));
	expect(write.mock.calls).toEqual([['tag:晴空'], ['tag:冒险']]);
	expect(view.getByTitle('晴空').getAttribute('aria-pressed')).toBe('true');
	expect(view.getByText('#摄影')).toBeTruthy();
});

test('only the active shelf suppresses a duplicate topic, changing batch preserves selection', async () => {
	findTags.mockResolvedValue(['群星5']);
	findWorks.mockResolvedValue([1, 2, 3, 4, 5].map(n => ({ title: '群星 ' + n, tag: '群星' + n, cover: '' })));
	const view = await mount();
	await fireEvent.update(view.getByRole('searchbox'), '群星');
	await fireEvent.click(await view.findByText('#群星5'));
	await waitFor(() => expect(view.getByText('#群星5').getAttribute('aria-pressed')).toBe('true'));
	await fireEvent.click(view.getByText(i18n.ts._communityGrowth.next));
	expect(view.queryByText('#群星5')).toBeNull();
	expect(view.getByTitle('群星 5').getAttribute('aria-pressed')).toBe('true');
	await fireEvent.click(view.getByTitle('群星 5'));
	await waitFor(() => expect(remove).toHaveBeenCalledWith('tag:群星5'));
});

test('a stalled write times out once for the entire batch, permitting exit or retry', async () => {
	const view = await mount();
	api.mockImplementationOnce((_path, _params, _token, signal: AbortSignal) => new Promise((_, reject) => {
		signal.addEventListener('abort', () => reject(new Error('timeout')));
	}));
	vi.useFakeTimers();
	try {
		await fireEvent.click(view.getByTitle('晴空'));
		await fireEvent.click(view.getByTitle('冒险'));
		expect(view.emitted('selection').at(-1)).toEqual([undefined, true]);
		await vi.advanceTimersByTimeAsync(10000);
		expect(view.emitted('selection').at(-1)).toEqual([undefined, false]);
		expect(view.getByRole('alert').textContent).toContain('#晴空');
		expect(write).not.toHaveBeenCalled();
	} finally {
		vi.useRealTimers();
	}
	await fireEvent.click(view.getByText(i18n.ts.retry));
	await waitFor(() => expect(view.getByTitle('冒险').getAttribute('aria-pressed')).toBe('true'));
	expect(write.mock.calls).toEqual([['tag:晴空'], ['tag:冒险']]);
});
