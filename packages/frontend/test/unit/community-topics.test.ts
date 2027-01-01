/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import NewsTopic from '@/components/MkNoteDetailed.topic.vue';
import TopicLink from '@/pages/topic-link.vue';
import { roomTopic, seriesRoomTopic, suggestedTopics, topicBoards, topicName, topicNames, topicPath, topicQuery } from '@/utility/community-topics.js';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { misskeyApi } from '@/utility/misskey-api.js';

vi.mock('@/i.js', () => ({ $i: { id: 'user' } }));
vi.mock('@/os.js', () => ({ alert: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

describe('topic discovery', () => {
	test('normalizes suggestions and fills five slots after removing hidden, subscribed and trending topics', () => {
		const hot = [{ tag: '摄影', authors: 3, posts: 6, latest: 1, created: null, participated: false }];
		expect(suggestedTopics(['＃摄影', 'A', '音乐', '游戏', '#游戏', '映画', '猫', '鸟', '海', '山'], ['a'], ['音乐'], hot))
			.toEqual(['游戏', '映画', '猫', '鸟', '海']);
	});

	test('accepts Chinese hashtag pairs, normalizes full-width forms and deduplicates', () => {
		expect(topicNames([' ＃周末读书会＃ ', '#周末读书会', 'Ｍisskey', 'MISSKEY', '100％开心', null])).toEqual(['周末读书会', 'misskey', '100%开心']);
		expect(topicPath('100%开心')).toBe('/tags/100%25%E5%BC%80%E5%BF%83');
	});

	test('rejects a partial tag, a path and excessively long input', () => {
		for (const text of ['#', '##', '#城市 漫步', 'a/b', '#摄影 #读书', '书'.repeat(129)]) expect(topicName(text)).toBeNull();
		expect(topicName('书'.repeat(128))).toBe('书'.repeat(128));
	});

	test('uses OR across subscriptions', () => {
		expect(topicQuery(['读书', '摄影'])).toEqual([['读书'], ['摄影']]);
	});

	test('persists one key per topic and never silently removes a failed subscription', async () => {
		const api = vi.mocked(misskeyApi);
		api.mockResolvedValueOnce({ 'tag:读书': '读书' });
		let state!: ReturnType<typeof useTopicSubscriptions>;
		render(defineComponent({
			setup() {
				state = useTopicSubscriptions();
				return () => h('div');
			},
		}));
		await waitFor(() => expect(state.topics.value).toEqual(['读书']));
		const scope = ['client', 'community', 'topics'];
		expect(api).toHaveBeenCalledWith('i/registry/get-all', { scope }, undefined, expect.any(AbortSignal));
		await state.toggle('摄影');
		expect(api).toHaveBeenLastCalledWith('i/registry/set', { scope, key: 'tag:摄影', value: '摄影' }, undefined, expect.any(AbortSignal));
		expect(state.topics.value).toEqual(['摄影', '读书']);
		api.mockRejectedValueOnce(new Error('offline'));
		await state.toggle('摄影');
		expect(state.failed.value).toBe(true);
		expect(state.topics.value).toContain('摄影');
		api.mockResolvedValueOnce({ 'tag:摄影': '摄影', 'tag:读书': '读书' });
		await state.refresh();
		await state.toggle('摄影');
		expect(api).toHaveBeenLastCalledWith('i/registry/remove', { scope, key: 'tag:摄影' }, undefined, expect.any(AbortSignal));
		expect(state.topics.value).toEqual(['读书']);
	});
});

test('topic boards separate author count, new activity and creation, and respect hidden topics', () => {
	const row = { authors: 1, posts: 2, participated: false, created: null };
	const rows = [
		{ ...row, tag: '音乐', latest: 30 },
		{ ...row, tag: '动漫', latest: 10, authors: 2 },
		{ ...row, tag: '电影', latest: 20, created: 15 },
		{ ...row, tag: '隐藏', latest: 40, created: 40, authors: 8 },
	];
	const boards = topicBoards(rows, ['隐藏']);
	expect(boards.hot.map(item => item.tag)).toEqual(['动漫', '音乐', '电影']);
	expect(boards.active[0].tag).toBe('音乐');
	expect(boards.fresh.map(item => item.tag)).toEqual(['电影']);
	expect(rows[0].tag).toBe('音乐');
});

test('preserves server rotation across single-author topics even after hiding one', () => {
	const rows = [3, 1, 83].map(posts => ({ tag: String(posts), authors: 1, posts, latest: posts, created: null, participated: false }));
	expect(topicBoards(rows, ['3']).hot.map(row => row.tag)).toEqual(['1', '83']);
});

test('only single-author news labels yield to specific topics, keeping all in recent activity', () => {
	const rows = ['游戏资讯', '电影资讯', '番剧资讯', '动画电影', '我的摄影'].map((tag, i) => ({
		tag, authors: i === 1 ? 2 : 1, latest: 10 - i, posts: 7, created: null, participated: false,
	}));
	const board = topicBoards(rows, []);
	expect(board.hot.map(row => row.tag)).toEqual(['电影资讯', '动画电影', '我的摄影', '游戏资讯', '番剧资讯']);
	expect(board.active).toEqual(rows);
});

describe('news topic subscription', () => {
	async function mountTopic() {
		const view = render(NewsTopic, {
			props: { tag: '摄影' },
			global: { stubs: { MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' } } },
		});
		const btn = view.getByRole('button');
		await waitFor(() => expect(btn.hasAttribute('disabled')).toBe(false));
		await fireEvent.click(btn);
		return view;
	}

	test('resolves a merged topic and subscribes once without an extra tap', async () => {
		const api = vi.mocked(misskeyApi);
		api.mockResolvedValueOnce({}).mockResolvedValueOnce({ canonical: '相片' });
		const view = await mountTopic();
		await waitFor(() => expect(view.getByRole('button').getAttribute('aria-pressed')).toBe('true'));
		expect(api).toHaveBeenCalledTimes(3);
		expect(api).toHaveBeenLastCalledWith('i/registry/set', {
			scope: ['client', 'community', 'topics'], key: 'tag:相片', value: '相片',
		}, undefined, expect.any(AbortSignal));
	});

	test('never removes a pre-existing subscription through an alias', async () => {
		const api = vi.mocked(misskeyApi);
		api.mockResolvedValueOnce({ 'tag:相片': '相片' }).mockResolvedValueOnce({ canonical: '相片' });
		const view = await mountTopic();
		await waitFor(() => expect(view.getByRole('button').getAttribute('aria-pressed')).toBe('true'));
		expect(api).toHaveBeenCalledTimes(2);
	});

	test('leaving an article cancels its pending lookup without saving', async () => {
		const api = vi.mocked(misskeyApi);
		const pending = Promise.withResolvers<{ canonical: string }>();
		api.mockResolvedValueOnce({}).mockReturnValueOnce(pending.promise);
		const view = await mountTopic();
		view.unmount();
		pending.resolve({ canonical: '摄影' });
		await pending.promise;
		expect(api.mock.calls[1][3]?.aborted).toBe(true);
		expect(api).toHaveBeenCalledTimes(2);
	});
});

test('recognizes explicit title groups without inferring a series from a partial or episode name', () => {
	expect(roomTopic('哇酷《迷宫饭》交流群')).toBe('迷宫饭');
	expect(roomTopic('《迷宫饭第二季》同好群')).toBe('迷宫饭第二季');
	for (const name of ['迷宫饭', '其他《迷宫饭》交流群', '《迷宫饭》交流群2', '《迷宫饭_ep12》讨论群', '《迷宫饭》《动漫》交流群']) {
		expect(roomTopic(name)).toBeNull();
	}
});

describe('work discussion subscriptions', () => {
	function show() {
		return render(TopicLink, {
			props: { tag: '摄影', discussion: true },
			global: { stubs: { MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' } } },
		});
	}

	test('uses the merged name for the link, the existing subscription and its removal', async () => {
		const api = vi.mocked(misskeyApi);
		api.mockResolvedValueOnce({ canonical: '相片' }).mockResolvedValueOnce({ 'tag:相片': '相片' });
		const view = show();
		const button = await view.findByRole('button', { pressed: true });
		expect(view.getByRole('link').getAttribute('href')).toBe(topicPath('相片'));
		await fireEvent.click(button);
		expect(api).toHaveBeenLastCalledWith('i/registry/remove', expect.objectContaining({ key: 'tag:相片' }), undefined, expect.any(AbortSignal));
	});

	test('a delayed lookup after switching works cannot restore an alias or allow stale writes', async () => {
		const api = vi.mocked(misskeyApi);
		const slow = Promise.withResolvers<{ canonical: string }>();
		api.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'));
		const view = show();
		expect(view.queryByRole('button')).toBeNull();
		await view.rerender({ tag: '画展' });
		slow.resolve({ canonical: '相片' });
		await slow.promise;
		expect(view.getByRole('link').getAttribute('href')).toBe(topicPath('画展'));
		expect(view.queryByRole('button')).toBeNull();
		expect(api).toHaveBeenCalledTimes(3);
	});
});

test('only corroborated anime and TV seasons suggest a family room', () => {
	const show = { title: '迷宫饭 第二季', category: 'anime' };
	expect(seriesRoomTopic('迷宫饭第二季', show)).toBe('迷宫饭');
	expect(seriesRoomTopic('迷宫饭第二季', { ...show, category: 'tv' })).toBe('迷宫饭');
	expect(seriesRoomTopic('迷宫饭第二季', { ...show, category: 'game' })).toBeNull();
	expect(seriesRoomTopic('迷宫饭第二季', null)).toBeNull();
	for (const tag of ['迷宫饭第一季', '迷宫饭第二季_ep2', '迷宫饭第二季下篇', '迷宫饭']) {
		expect(seriesRoomTopic(tag, show)).toBeNull();
	}
});

test('inline news subscription shows a single visible target, including after alias resolution', async () => {
	vi.mocked(misskeyApi).mockResolvedValueOnce({}).mockResolvedValueOnce({ canonical: '相片' });
	const view = render(NewsTopic, {
		props: { tag: '摄影', compact: true },
		global: { stubs: { MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' } } },
	});
	expect(view.getByRole('link').textContent?.trim()).toBe('#摄影');
	await waitFor(() => expect(view.getByRole('button').hasAttribute('disabled')).toBe(false));
	await fireEvent.click(view.getByRole('button'));
	await view.findByText('#相片');
	expect(view.getByRole('link').getAttribute('href')).toBe(topicPath('相片'));
});
