/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { defineComponent, h, KeepAlive, nextTick, ref, shallowRef } from 'vue';
import { DI } from '@/di.js';
import { globalEvents } from '@/events.js';
import { roomMatchesTopic, useInterestRooms } from '@/composables/use-interest-rooms.js';
import HomeSidebar from '@/ui/_common_/home-sidebar.vue';
import { i18n } from '@/i18n.js';

const { getUsers, getTrends } = vi.hoisted(() => ({ getUsers: vi.fn(), getTrends: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: getUsers, misskeyApiGet: getTrends }));
const route = ref({ route: { path: '/' }, props: new Map<string, string>() });
vi.mock('@/router.js', () => ({ useRouter: () => ({ currentRef: route, push: vi.fn() }) }));
vi.mock('@/i.js', () => ({ $i: { id: 'viewer', mutedWords: [], hardMutedWords: [] } }));
vi.mock('@/composables/use-note.js', () => ({ checkNoteWordMute: () => false }));
vi.mock('@/composables/use-note-capture.js', () => ({ useNoteCapture: () => ({ subscribe: vi.fn() }) }));
vi.mock('@/composables/use-watchlist.js', () => ({ useEpisodeWarning: () => false }));
vi.mock('@/pages/user/relationship-cache.js', () => ({ useRelationshipRefresh: vi.fn() }));
vi.mock('@/os.js', () => ({ alert: vi.fn() }));
vi.mock('@/utility/temporary-hide.js', () => ({ hideList: () => null, matchHiddenNote: () => null }));
vi.mock('@/instance.js', () => ({ instance: { repositoryUrl: 'https://example.org/source' } }));
vi.mock('@/components/MkFollowButton.vue', () => ({
	default: {
		props: ['user'],
		data: () => ({ following: false }),
		template: '<button :aria-label="user.username" :aria-pressed="following" @click="following = true"></button>',
	},
}));

const options = {
	global: {
		stubs: {
			MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
			MkAvatar: true,
			MkUserName: true,
			MkAcct: true,
		},
	},
};

function room(name: string, memberCount = 2) {
	return { id: name, name, memberCount, maxMembers: 200, ownerId: 'someone', discoverability: 'public', joinPolicy: 'request_required', allowJoinRequest: true };
}

afterEach(() => {
	cleanup();
	route.value = { route: { path: '/' }, props: new Map() };
	vi.resetAllMocks();
});

describe('topic room links', () => {
	test('matches the title, without treating a substring or a different season as a match', () => {
		expect(roomMatchesTopic('哇酷《间谍过家家》交流群', '间谍过家家')).toBe(true);
		expect(roomMatchesTopic('哇酷漫威影视交流群', '漫威')).toBe(true);
		expect(roomMatchesTopic('《ＦＡＴＥ》同好群', 'fate')).toBe(true);
		expect(roomMatchesTopic('哇酷《鬼灭之刃》交流群', '鬼灭之刃第二季')).toBe(false);
		expect(roomMatchesTopic('哇酷《鬼灭之刃无限城篇》交流群', '鬼灭之刃')).toBe(false);
		expect(roomMatchesTopic('哇酷《鬼灭之刃》交流群', '鬼灭')).toBe(false);
		expect(roomMatchesTopic('夏日摄影社', '摄影')).toBe(true);
		expect(roomMatchesTopic('夏日摄影社', '夏日')).toBe(false);
		expect(roomMatchesTopic('哇酷《鬼灭之刃第二季》交流群', '鬼灭之刃')).toBe(false);
		expect(roomMatchesTopic('哇酷《迷宫饭_ep12》交流群', '迷宫饭_ep12')).toBe(false);
		expect(roomMatchesTopic('讨论群', '')).toBe(false);
	});

	test('applies changes received during lookup before displaying any group', async () => {
		const pending = Promise.withResolvers<ReturnType<typeof room>[]>();
		getUsers.mockReturnValueOnce(pending.promise);
		const view = render({
			setup: () => ({ rooms: useInterestRooms(() => '作品') }),
			template: '<div v-for="r in rooms" :key="r.id">{{ r.name }} {{ r.memberCount }}</div>',
		});
		globalEvents.emit('chatHomeInvalidated', { roomId: '作品同好群', reason: 'room-deleted' });
		globalEvents.emit('chatRoomUpdated', { roomId: '作品交流群', patch: { isPaused: true } });
		globalEvents.emit('chatRoomUpdated', { roomId: '作品', patch: { isJoined: true } });
		pending.resolve([room('作品同好群'), room('作品交流群'), room('作品')]);
		await view.findByText('作品 3');
		expect(view.container.textContent).toBe('作品 3');
	});

	test('disables requests without permission, cancels previous topics and respects live membership and visibility', async () => {
		const source = ref<string | null>(null);
		const view = render({
			setup: () => ({ rooms: useInterestRooms(() => source.value) }),
			template: '<div v-for="r in rooms" :key="r.id">{{ r.name }}</div>',
		});
		expect(getUsers).not.toHaveBeenCalled();
		let release!: (rows: unknown[]) => void;
		getUsers.mockReturnValueOnce(new Promise(resolve => { release = resolve; })).mockResolvedValue([
			room('哇酷《作品》交流群', 25), { ...room('作品同好群', 3), isJoined: true },
			room('新作品'), { ...room('作品'), discoverability: 'private' },
			{ ...room('作品交流群'), isPaused: true }, room('作品讨论群', 200),
		]);
		source.value = '旧话题';
		await nextTick();
		source.value = '作品';
		await view.findByText('作品同好群');
		expect(getUsers).toHaveBeenCalledTimes(2);
		expect(getUsers.mock.calls[0][3].aborted).toBe(true);
		expect(getUsers.mock.calls[1].slice(0, 2)).toEqual(['chat/rooms/discover', { query: '作品', limit: 8 }]);
		release([room('旧话题')]);
		await nextTick();
		expect(view.container.textContent).toBe('作品同好群哇酷《作品》交流群');
		globalEvents.emit('chatHomeInvalidated', { roomId: '作品同好群', reason: 'room-deleted' });
		await nextTick();
		expect(view.container.textContent).toBe('哇酷《作品》交流群');
		source.value = null;
		await nextTick();
		expect(view.container.textContent).toBe('');
	});
});

describe('community home sidebar', () => {
	function emptyResult(endpoint: string) {
		return endpoint === 'i/registry/get-all' ? {} : [];
	}

	test('only the active topic removes its two visible rooms from the sidebar and other groups fill the gap', async () => {
		const rows = ['摄影', '摄影交流群', '摄影同好群', '动画', '游戏'].map((name, i) => room(name, 10 - i));
		getUsers.mockImplementation(async endpoint => endpoint === 'chat/rooms/discover' ? rows : emptyResult(endpoint));
		const showTopic = ref(true);
		const topic = defineComponent({
			setup() {
				const related = useInterestRooms(() => '摄影');
				return () => h('main', related.value.map(r => h('span', r.name)));
			},
		});
		const view = render(defineComponent({
			setup: () => () => h('div', [
				h(KeepAlive, () => showTopic.value ? h(topic) : null),
				h(HomeSidebar, { roomsEnabled: true }),
			]),
		}), { global: { ...options.global, provide: { [DI.relatedRoomIds]: shallowRef([]) } } });
		const sidebar = () => [...view.container.querySelectorAll('a[href^="/chat/room/"] strong')].map(el => el.textContent);
		await view.findByText('游戏');
		expect(sidebar()).toEqual(['摄影同好群', '动画', '游戏']);
		expect(view.getAllByText('摄影')).toHaveLength(1);
		showTopic.value = false;
		await nextTick();
		await nextTick();
		expect(sidebar()).toEqual(['摄影', '摄影交流群', '摄影同好群']);
		showTopic.value = true;
		await nextTick();
		await nextTick();
		expect(sidebar()).toEqual(['摄影同好群', '动画', '游戏']);
	});

	test('does not load or repeat search trends and reuses the home ranking when returning', async () => {
		route.value = { route: { path: '/search' }, props: new Map() };
		getUsers.mockImplementation(async endpoint => endpoint === 'hashtags/discover' ? [{ tag: 'art', authors: 3, posts: 5 }] : emptyResult(endpoint));
		const view = render(HomeSidebar, options);
		const queries = () => getUsers.mock.calls.filter(([name]) => name === 'hashtags/discover');
		await nextTick();
		expect(queries()).toHaveLength(0);
		for (let i = 0; i < 2; i++) {
			route.value = { route: { path: '/' }, props: new Map() };
			await view.findByText('art');
			route.value = { route: { path: '/search' }, props: new Map() };
			await nextTick();
			expect(view.queryByText('art')).toBeNull();
		}
		expect(queries()).toHaveLength(1);
	});

	test('the footer only links to the community, source and upstream credit', () => {
		getUsers.mockImplementation(async endpoint => emptyResult(endpoint));
		getTrends.mockResolvedValue([]);
		const view = render(HomeSidebar, options);
		const links = view.getByRole('contentinfo').querySelectorAll('a');
		expect(Array.from(links, link => link.getAttribute('href'))).toEqual(['/about', 'https://example.org/source', '/about-misskey']);
	});

	test('quick search opens in place and removes only the selected recent term', async () => {
		getUsers.mockImplementation(async endpoint => emptyResult(endpoint));
		const key = 'communityHistory:viewer:searches';
		localStorage.setItem(key, JSON.stringify({ enabled: true, items: ['first', 'second'].map(value => ({ value, time: 1 })) }));
		try {
			const view = render(HomeSidebar, options);
			const field = view.getByRole('searchbox');
			field.focus();
			await nextTick();
			await fireEvent.keyDown(field, { key: 'ArrowDown', isComposing: true });
			expect(document.activeElement).toBe(field);
			await fireEvent.keyDown(field, { key: 'ArrowDown' });
			expect(document.activeElement).toBe(view.getByText('first').closest('button'));
			await fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
			expect(document.activeElement).toBe(view.getByText('second').closest('button'));
			await fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
			expect(document.activeElement).toBe(view.getByText('first').closest('button'));
			await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
			expect(document.activeElement).toBe(field);
			await fireEvent.click(field);
			await fireEvent.click(view.getByRole('button', { name: i18n.ts.remove + ' first' }));
			expect(view.queryByText('first')).toBeNull();
			expect(view.getByText('second')).toBeTruthy();
			await fireEvent.keyDown(field, { key: 'Escape' });
			expect(view.queryByText('second')).toBeNull();
			expect(document.activeElement).toBe(field);
		} finally {
			localStorage.removeItem(key);
		}
	});

	test('retains follow state across batches, including the last incomplete batch', async () => {
		getUsers.mockImplementation(async endpoint => endpoint === 'hashtags/discover' ? [{ tag: '春の旅', authors: 4, posts: 6 }] : endpoint === 'i/registry/get-all' ? { 'tag:art': 'art' } : ['alice', 'bob', 'carol', 'dave', 'alice'].map(username => ({ user: { id: username, username, host: null }, tag: null, note: null })));
		getTrends.mockResolvedValue([{ tag: '春の旅', usersCount: 4 }]);
		const view = render(HomeSidebar, options);
		await nextTick();
		const next = await view.findByRole('button', { name: i18n.ts._communityGrowth.next });
		const alice = view.getByRole('button', { name: 'alice' });
		await fireEvent.click(alice);
		await fireEvent.click(next);
		expect(view.queryByRole('button', { name: 'alice' })).toBeNull();
		expect(view.getByRole('button', { name: 'dave' })).toBeTruthy();
		expect(view.queryByRole('button', { name: 'bob' })).toBeNull();
		expect(view.queryByRole('button', { name: 'carol' })).toBeNull();
		await fireEvent.click(next);
		expect(view.getByRole('button', { name: 'alice' }).getAttribute('aria-pressed')).toBe('true');
		expect(getUsers).toHaveBeenCalledTimes(3);
		expect(getUsers).toHaveBeenLastCalledWith('users/discovery', expect.objectContaining({ interests: ['art'] }), undefined, expect.anything());
		expect(view.getByText('春の旅').closest('a')?.getAttribute('href')).toBe('/tags/' + encodeURIComponent('春の旅'));
	});

	test('refreshes after topic changes and drops excluded creators and deleted previews', async () => {
		const user = { id: 'artist', username: 'artist', host: null };
		const note = { id: 'post1', user, userId: user.id, text: 'sketch', tags: ['art'] };
		getTrends.mockResolvedValue([]);
		getUsers.mockResolvedValueOnce([]).mockResolvedValueOnce({}).mockResolvedValueOnce([{ user, tag: null, note: null }])
			.mockResolvedValue([{ user, tag: 'art', note }]);
		const view = render(HomeSidebar, options);
		await view.findByRole('button', { name: 'artist' });
		globalEvents.emit('communityTopicsChanged', ['art']);
		const reason = await view.findByText(/#art/);
		expect(reason.closest('a')?.getAttribute('href')).toBe('/notes/post1');
		globalEvents.emit('noteDeleted', note.id);
		await nextTick();
		expect(view.queryByText(/#art/)).toBeNull();
		globalEvents.emit('communityTopicsChanged', ['art']);
		await view.findByText(/#art/);
		globalEvents.emit('authorExcluded', user.id);
		await nextTick();
		expect(view.queryByRole('button', { name: 'artist' })).toBeNull();
	});

	test('keeps ranked topics alongside eligible groups and respects chat permissions', async () => {
		getUsers.mockImplementation(async endpoint => {
			if (endpoint === 'hashtags/discover') return [{ tag: 'art', authors: 4, posts: 6 }];
			if (endpoint === 'chat/rooms/discover') return ['test', '测试群', 'Drawing', 'Films', 'Game', 'Books'].map((name, id) => ({ ...room(name), id: String(id) }));
			return emptyResult(endpoint);
		});
		const view = render(HomeSidebar, options);
		expect((await view.findByText('art')).closest('a')?.querySelector('b')?.textContent).toBe('1');
		expect(getUsers.mock.calls.some(([endpoint]) => endpoint.startsWith('chat/rooms/'))).toBe(false);
		await view.rerender({ roomsEnabled: true });
		expect((await view.findByText('Drawing')).closest('a')?.getAttribute('href')).toBe('/chat/room/2');
		expect(view.container.querySelectorAll('a[href^="/chat/room/"]')).toHaveLength(3);
		expect(view.queryByText('测试群')).toBeNull();
		expect(view.queryByText('test')).toBeNull();
		await view.rerender({ roomsEnabled: false });
		expect(view.queryByText('Drawing')).toBeNull();
		route.value = { route: { path: '/explore' }, props: new Map([['initialTab', 'topics']]) };
		await nextTick();
		expect(view.queryByText('art')).toBeNull();
		expect(view.queryByText(i18n.ts._community.myTopics)).toBeNull();
		route.value = { route: { path: '/' }, props: new Map() };
		await nextTick();
		expect(view.getByText('art')).toBeTruthy();
		expect(getUsers.mock.calls.filter(([endpoint]) => endpoint === 'hashtags/discover')).toHaveLength(1);
	});

	test('ranks accessible public rooms by size, including owned and joined rooms, with one request per source', async () => {
		getUsers.mockImplementation(async endpoint => {
			if (endpoint === 'chat/rooms/discover') return [
				room('Small'), { ...room('Member', 114), isJoined: true, maxMembers: 114 },
				{ ...room('Waiting', 16), joinRequestExists: true }, room('Apply', 13),
				{ ...room('Closed', 140), allowJoinRequest: false }, { ...room('Full', 200) },
				{ ...room('Paused', 160), isJoined: true, isPaused: true },
				{ ...room('Locked', 170), joinPolicy: 'invite_only' },
			];
			if (endpoint === 'chat/rooms/owned') return [
				{ ...room('Owner', 151), ownerId: 'viewer', isJoined: true },
				{ ...room('Private', 199), ownerId: 'viewer', discoverability: 'private' },
				{ ...room('Unlisted', 199), ownerId: 'viewer', discoverability: 'unlisted' },
				{ ...room('Archived', 199), ownerId: 'viewer', isPaused: true },
				{ ...room('Foreign', 199), ownerId: 'stranger' },
			];
			return emptyResult(endpoint);
		});
		const view = render(HomeSidebar, { ...options, props: { roomsEnabled: true } });
		const displayed = () => Array.from(view.container.querySelectorAll('a[href^="/chat/room/"] strong'), item => item.textContent);
		await view.findByText('Owner');
		expect(displayed()).toEqual(['Owner', 'Member', 'Waiting']);
		expect(view.getAllByText(i18n.ts._communityLayout.joinedRoom, { exact: false })).toHaveLength(2);
		expect(view.getByText(i18n.ts._communityLayout.pendingRoom, { exact: false }).closest('a')?.getAttribute('href')).toBe('/chat/room/Waiting');
		globalEvents.emit('chatJoinRequestResolved', { roomId: 'Waiting', accepted: true });
		await nextTick();
		expect(view.getAllByText(i18n.ts._communityLayout.joinedRoom, { exact: false })).toHaveLength(3);
		globalEvents.emit('chatRoomUpdated', { roomId: 'Owner', patch: { discoverability: 'private' } });
		await nextTick();
		expect(displayed()).toEqual(['Member', 'Waiting', 'Apply']);
		expect(view.getByText(i18n.ts._communityLayout.requestRoom, { exact: false }).closest('a')?.getAttribute('href')).toBe('/chat/room/Apply');
		globalEvents.emit('chatHomeInvalidated', { reason: 'room-deleted', roomId: 'Waiting' });
		await nextTick();
		expect(displayed()).toEqual(['Member', 'Apply', 'Small']);
		globalEvents.emit('authorExcluded', 'someone');
		await nextTick();
		expect(displayed()).toEqual([]);
		expect(getUsers.mock.calls.filter(([endpoint]) => endpoint.startsWith('chat/rooms/')).map(([endpoint, params]) => [endpoint, params])).toEqual([
			['chat/rooms/discover', { limit: 30 }], ['chat/rooms/owned', { limit: 12 }],
		]);
	});

	test('join and leave change the count once per transition, preferring explicit room totals', async () => {
		getUsers.mockImplementation(async endpoint => endpoint === 'chat/rooms/discover'
			? [{ ...room('Drawing', 16), isJoined: false, maxMembers: 17, joinRequestExists: true }]
			: emptyResult(endpoint));
		const view = render(HomeSidebar, { ...options, props: { roomsEnabled: true } });
		await view.findByText('Drawing');
		const count = (n: number) => view.getByText(i18n.tsx._groupChat.members({ n }), { exact: false });
		for (let i = 0; i < 2; i++) globalEvents.emit('chatJoinRequestResolved', { roomId: 'Drawing', accepted: true });
		await nextTick();
		expect(count(17)).toBeTruthy();
		for (let i = 0; i < 2; i++) globalEvents.emit('chatHomeInvalidated', { roomId: 'Drawing', reason: 'room-left' });
		await nextTick();
		expect(count(16)).toBeTruthy();
		globalEvents.emit('chatRoomUpdated', { roomId: 'Drawing', patch: { isJoined: true, memberCount: 14 } });
		await nextTick();
		expect(count(14)).toBeTruthy();
	});

	test('a failed owned-room request does not hide the public directory or expose link-only rooms', async () => {
		getUsers.mockImplementation(async endpoint => {
			if (endpoint === 'chat/rooms/owned') throw new Error('offline');
			if (endpoint === 'chat/rooms/discover') return [room('Public'), { ...room('Hidden'), discoverability: 'unlisted' }];
			return emptyResult(endpoint);
		});
		const view = render(HomeSidebar, { ...options, props: { roomsEnabled: true } });
		await view.findByText('Public');
		expect(view.queryByText('Hidden')).toBeNull();
	});

	test('a stalled room source times out without losing directory results or live changes', async () => {
		vi.useFakeTimers();
		try {
			getUsers.mockImplementation(async (endpoint, _, token, signal) => {
				if (endpoint === 'chat/rooms/owned') return new Promise((resolve, reject) => {
					signal.addEventListener('abort', () => reject(signal.reason), { once: true });
				});
				if (endpoint === 'chat/rooms/discover') return [room('Public'), room('Removed')];
				return emptyResult(endpoint);
			});
			const view = render(HomeSidebar, { ...options, props: { roomsEnabled: true } });
			globalEvents.emit('chatRoomUpdated', { roomId: 'Removed', patch: { discoverability: 'private' } });
			await vi.advanceTimersByTimeAsync(8000);
			expect(view.queryByText('Removed')).toBeNull();
			expect(view.getByText('Public')).toBeTruthy();
			globalEvents.emit('chatHomeInvalidated', { roomId: 'Public', reason: 'room-deleted' });
			await nextTick();
			expect(view.queryByText('Public')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	test('applies hidden topics and personalization on the mounted sidebar without refetching the chart', async () => {
		const key = 'topicPicks:viewer';
		getUsers.mockImplementation(async endpoint => {
			if (endpoint === 'hashtags/discover') return ['film', 'anime', 'art'].map(tag => ({ tag, authors: 2, posts: 3 }));
			if (endpoint === 'i/registry/get-all') return { 'tag:film': 'film', 'tag:art': 'art' };
			return [];
		});
		const apply = async (personal: boolean, hidden: string[]) => {
			localStorage.setItem(key, JSON.stringify({ personal, hidden }));
			globalEvents.emit('communityTopicPreferencesChanged');
			await nextTick();
		};
		try {
			const view = render(HomeSidebar, options);
			await view.findByText('film');
			await apply(true, ['film']);
			expect(view.queryByText('film')).toBeNull();
			expect(view.getByText('anime').closest('a')?.querySelector('b')?.textContent).toBe('1');
			await apply(true, ['anime', 'film']);
			expect(view.queryByText('anime')).toBeNull();
			await apply(false, []);
			expect(view.getByText('film')).toBeTruthy();
			expect(getUsers.mock.calls.filter(([endpoint]) => endpoint === 'hashtags/discover')).toHaveLength(1);
			expect(getUsers.mock.calls.filter(([endpoint]) => endpoint === 'users/discovery').map(([, params]) => params.interests))
				.toEqual([['film', 'art'], ['art'], []]);
		} finally {
			localStorage.removeItem(key);
		}
	});

	test('keeps the same suggestions and search box across reading and profile changes', async () => {
		const sidebarTopic = ref('art');
		const readingNote = ref(false);
		const sidebarProfile = ref<string>();
		getUsers.mockImplementation(async endpoint => endpoint === 'users/discovery' ? [{ user: { id: 'alice', username: 'alice', host: null }, tag: null, note: null }] : emptyResult(endpoint));
		const view = render(HomeSidebar, { global: { ...options.global, provide: { sidebarTopic, readingNote, sidebarProfile } } });
		const field = view.getByRole('searchbox');
		const person = await view.findByRole('button', { name: 'alice' });
		const requests = getUsers.mock.calls.length;
		sidebarTopic.value = 'movie';
		readingNote.value = true;
		await nextTick();
		readingNote.value = false;
		sidebarProfile.value = 'viewer';
		await nextTick();
		expect(view.getByRole('searchbox')).toBe(field);
		expect(view.getByRole('button', { name: 'alice' })).toBe(person);
		expect(getUsers).toHaveBeenCalledTimes(requests);
	});

	test('keeps discovery links when either request fails', async () => {
		getUsers.mockRejectedValue(new Error('offline'));
		getTrends.mockRejectedValue(new Error('offline'));
		const view = render(HomeSidebar, options);
		await nextTick();
		expect(view.queryByRole('button', { name: i18n.ts._communityGrowth.next })).toBeNull();
		expect(view.getByRole('searchbox')).toBeTruthy();
		for (const href of ['/explore#topics', '/explore#users']) {
			expect(view.container.querySelector('a[href="' + href + '"]')).toBeTruthy();
		}
	});
});

test('sidebar leads with matching members, retains the desk in rotation and respects hidden secondary tags', async () => {
	const key = 'topicPicks:viewer';
	localStorage.setItem(key, JSON.stringify({ personal: true, hidden: ['film'] }));
	const rows = ['one', 'two', 'desk', 'unrelated', 'hidden', 'three'].map(id => {
		const user = { username: id, id, host: null, verification: id === 'desk' ? { kind: 'official' } : null };
		const tag = id === 'unrelated' ? null : 'art';
		return { user, tag, note: tag ? { user, id, userId: id, text: id, tags: id === 'hidden' ? ['art', 'film_ep2'] : ['art'] } : null };
	});
	getUsers.mockImplementation(async endpoint => endpoint === 'i/registry/get-all' ? { art: 'art', film: 'film', ep: 'film_ep2' } :
		endpoint === 'users/discovery' ? rows : []);
	try {
		const view = render(HomeSidebar, options);
		await view.findByRole('button', { name: 'three' });
		expect(view.queryByRole('button', { name: 'desk' })).toBeNull();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityGrowth.next }));
		expect(view.getByRole('button', { name: 'desk' })).toBeTruthy();
		expect(view.queryByRole('button', { name: 'hidden' })).toBeNull();
		route.value = { route: { path: '/search' }, props: new Map() };
		await nextTick();
		expect(view.queryByText('#film')).toBeNull();
		expect(view.queryByText('#film_ep2')).toBeNull();
		expect(getUsers.mock.calls.find(([name]) => name === 'users/discovery')?.[1].interests).toEqual(['art']);
	} finally {
		localStorage.removeItem(key);
	}
});

test('rotates desks behind active members and avoids filling the topic list with tags from one post', async () => {
	const people = ['game', 'movie', 'anime', 'writer', 'artist', 'coser'].map(id => ({
		user: { username: id, id, host: null, notesCount: 1, verification: ['game', 'movie', 'anime'].includes(id) ? { kind: 'official' } : null },
		tag: null, note: null,
	}));
	getUsers.mockImplementation(async endpoint => endpoint === 'users/discovery' ? people : endpoint === 'hashtags/discover' ?
		['single', 'related', 'different'].map((tag, i) => ({ tag, authors: 1, posts: 1, latest: i === 2 ? 11 : 10 })) : endpoint === 'i/registry/get-all' ? {} : []);
	const view = render(HomeSidebar, options);
	await view.findByRole('button', { name: 'coser' });
	expect(view.getByText('single')).toBeTruthy();
	expect(view.queryByText('related')).toBeNull();
	expect(view.getByText('different')).toBeTruthy();
	expect(view.queryByRole('button', { name: 'game' })).toBeNull();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityGrowth.next }));
	expect(view.getByRole('button', { name: 'game' })).toBeTruthy();
});

test('a late family never repeats or overrides an exact group lookup', async () => {
	const family = ref<string | null>(null);
	const exact = room('《迷宫饭第二季》交流群');
	const parent = room('《迷宫饭》交流群');
	getUsers.mockResolvedValueOnce([exact]).mockResolvedValueOnce([
		room('《迷宫饭第一季》交流群'), { ...parent, discoverability: 'private' }, room('迷宫饭同好群'),
	]);
	const view = render({
		setup: () => ({ rooms: useInterestRooms(() => '迷宫饭第二季', undefined, () => family.value) }),
		template: '<div v-for="r in rooms" :key="r.id">{{ r.name }}</div>',
	});
	await view.findByText(exact.name);
	family.value = '迷宫饭';
	await nextTick();
	expect(getUsers).toHaveBeenCalledTimes(1);
	expect(view.container.textContent).toBe(exact.name);
	globalEvents.emit('chatHomeInvalidated', { roomId: exact.id, reason: 'room-deleted' });
	await nextTick();
	expect(getUsers.mock.calls[1][1]).toEqual({ query: '《迷宫饭》', limit: 8 });
	await nextTick();
	await nextTick();
	expect(view.container.textContent).toBe('');
});

test('a series fallback uses a public named group once, and stops when membership access changes', async () => {
	const parent = room('哇酷《迷宫饭》交流群');
	getUsers.mockResolvedValueOnce([]).mockResolvedValueOnce([parent, parent, room('《迷宫饭第一季》交流群')]);
	const view = render({
		setup: () => ({ rooms: useInterestRooms(() => '迷宫饭第二季', undefined, () => '迷宫饭') }),
		template: '<div v-for="r in rooms" :key="r.id">{{ r.name }}</div>',
	});
	await view.findByText(parent.name);
	expect(getUsers).toHaveBeenCalledTimes(2);
	expect(view.container.textContent).toBe(parent.name);
	globalEvents.emit('chatRoomUpdated', { roomId: parent.id, patch: { discoverability: 'private' } });
	await nextTick();
	expect(view.container.textContent).toBe('');
});

test('topic-only searches load the exact public season before suggesting its parent group', async () => {
	const loading = ref(false);
	const parent = room('《迷宫饭》同好群');
	const other = room('《迷宫饭第一季》同好群');
	const result = Promise.withResolvers<typeof parent[]>();
	getUsers.mockResolvedValueOnce([]).mockResolvedValueOnce([{ tag: '迷宫饭第二季', title: '迷宫饭 第二季', category: 'anime' }])
		.mockReturnValueOnce(result.promise);
	const view = render({
		setup: () => ({ rooms: useInterestRooms(() => '迷宫饭第二季', loading, () => undefined) }),
		template: '<div v-for="r in rooms" :key="r.id">{{ r.name }}</div>',
	});
	await vi.waitFor(() => expect(getUsers).toHaveBeenCalledTimes(3));
	expect(loading.value).toBe(true);
	expect(getUsers.mock.calls[1].slice(0, 2)).toEqual(['works/search', { query: '迷宫饭第二季', limit: 2 }]);
	result.resolve([parent, other]);
	await view.findByText(parent.name);
	expect(loading.value).toBe(false);
	expect(view.queryByText(other.name)).toBeNull();
});

test('ambiguous season names never suggest a guessed family', async () => {
	const name = '迷宫饭第二季';
	const work = { tag: name, title: name, category: 'anime' };
	const loading = ref(false);
	getUsers.mockResolvedValueOnce([]).mockResolvedValueOnce([work, { ...work, category: 'game' }]);
	render({
		setup: () => ({ rooms: useInterestRooms(() => name, loading, () => undefined) }),
		template: '<div v-for="r in rooms" :key="r.id">{{ r.name }}</div>',
	});
	await vi.waitFor(() => expect(getUsers).toHaveBeenCalledTimes(2));
	await nextTick();
	expect(loading.value).toBe(false);
	expect(getUsers).toHaveBeenCalledTimes(2);
});

test('unreadable topic preferences do not break room discovery', async () => {
	const key = 'topicPicks:viewer';
	localStorage.setItem(key, '{');
	try {
		const exact = room('《迷宫饭第二季》交流群');
		getUsers.mockResolvedValueOnce([exact]);
		const view = render({
			setup: () => ({ rooms: useInterestRooms(() => '迷宫饭第二季', undefined, () => undefined) }),
			template: '<div v-for="r in rooms" :key="r.id">{{ r.name }}</div>',
		});
		await view.findByText(exact.name);
		expect(getUsers).toHaveBeenCalledTimes(1);
	} finally {
		localStorage.removeItem(key);
	}
});
