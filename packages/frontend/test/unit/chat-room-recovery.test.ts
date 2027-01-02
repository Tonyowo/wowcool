/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { EventEmitter } from 'eventemitter3';
import { cleanup, render } from '@testing-library/vue';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { globalEvents } from '@/events.js';
import ChatRoom from '@/pages/chat/room.vue';

const channel = Object.assign(new EventEmitter(), { id: 'active', send: vi.fn(), dispose: vi.fn() });
const main = Object.assign(new EventEmitter(), { id: 'main', dispose: vi.fn() });
const stream = Object.assign(new EventEmitter(), { state: 'connected', useChannel: (name: string) => name === 'main' ? main : channel });
const timeline = vi.fn();
const history = vi.fn(async (ids: string[]): Promise<unknown[]> => ids.map(id => message(id)));
const room = { id: 'room', isJoined: true, memberCount: 3, joinPolicy: 'invite_only' };
const showRoom = vi.fn(async () => ({ ...room }));

vi.mock('@/i.js', () => ({ ensureSignin: () => ({ id: 'me', policies: { chatAvailability: 'available' } }) }));
vi.mock('@/preferences.js', () => ({ prefer: { s: { animation: false } } }));
vi.mock('@/router.js', () => ({ mainRouter: {}, useRouter: vi.fn() }));
vi.mock('@/os.js', () => ({}));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/stream.js', () => ({ useStream: () => stream }));
vi.mock('@/utility/sound.js', () => ({ playMisskeySfx: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: async (endpoint: string, args: object) => {
		if (endpoint === 'chat/peer') return { user: { id: 'peer', username: 'peer', canChat: true, chatScope: 'everyone' } };
		if (endpoint === 'chat/rooms/show') return showRoom();
		if (endpoint.endsWith('-timeline') && 'messageIds' in args) return history(args.messageIds as string[]);
		if (endpoint.endsWith('-timeline')) return timeline(args);
		throw new Error(endpoint);
	},
}));
vi.mock('@/pages/chat/XMessage.vue', () => ({ default: { props: ['message'], template: '<span><span v-for="row in message.reactions">{{ row.user.id }}{{ row.reaction }}</span></span>' } }));
vi.mock('@/pages/chat/room.form.vue', () => ({ default: { template: '<span data-chat-form/>', methods: { refreshReply: vi.fn(), replyDeleted: vi.fn() } } }));
vi.mock('@/pages/chat/room.search.vue', () => ({ default: {} }));
vi.mock('@/pages/chat/room.members.vue', () => ({ default: {} }));
vi.mock('@/pages/chat/room.info.vue', () => ({ default: {} }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button/>' } }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/components/global/MkAcct.vue', () => ({ default: { template: '<span/>' } }));

const message = (id: string) => ({ id, createdAt: '2026-12-05T10:00:00.000Z', fromUserId: 'peer', reactions: [], mentions: [], type: 'message' });
const flush = () => vi.advanceTimersByTimeAsync(0);

function connect(connected: boolean) {
	stream.state = connected ? 'connected' : 'reconnecting';
	stream.emit(connected ? '_connected_' : '_disconnected_');
	if (connected) stream.emit('connected', { id: channel.id });
}

async function openConversation(props: { userId?: string; roomId?: string }) {
	timeline.mockResolvedValueOnce([message('a')]);
	const view = render(ChatRoom, { props, global: { stubs: {
		PageWithHeader: { template: '<section style="overflow-y: auto"><slot/><slot name="footer"/></section>' },
		MkA: true, MkAvatar: true, MkUserName: true, MkResult: true, MkLoading: true, MkError: true,
	} } });
	await flush();
	return view;
}

beforeEach(() => {
	vi.useFakeTimers();
	stream.state = 'connected';
	room.isJoined = true;
});

afterEach(() => {
	cleanup();
	channel.removeAllListeners();
	main.removeAllListeners();
	stream.removeAllListeners();
	timeline.mockReset();
	history.mockReset();
	showRoom.mockReset();
	vi.clearAllMocks();
	vi.useRealTimers();
});

test.each([{ userId: 'peer' }, { roomId: 'room' }])('retries a failed catch-up from the last contiguous message before acknowledging live events in %o', async props => {
	const view = await openConversation(props);
	timeline.mockRejectedValueOnce(new TypeError('Network error')).mockResolvedValueOnce([message('b'), message('c')]);
	connect(false);
	connect(true);
	channel.emit('message', message('c'));
	await flush();
	expect(channel.send).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1500);
	expect(timeline.mock.calls.map(([page]) => page.sinceId)).toEqual([undefined, 'a', 'a']);
	expect([...view.container.querySelectorAll('[data-message-id]')].map(row => row.getAttribute('data-message-id'))).toEqual(['a', 'b', 'c']);
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'c' });
});

test.each([{ userId: 'peer' }, { roomId: 'room' }])('closes the gap between the first page and the actual subscription in %o', async props => {
	const view = await openConversation(props);
	timeline.mockResolvedValueOnce([message('b'), message('c')]);
	stream.emit('connected', { id: 'unrelated' });
	channel.emit('message', message('c'));
	await flush();
	expect(timeline).toHaveBeenCalledTimes(1);
	expect(channel.send).not.toHaveBeenCalled();
	stream.emit('connected', { id: channel.id });
	await flush();
	expect(timeline.mock.calls.map(([page]) => page.sinceId)).toEqual([undefined, 'a']);
	expect([...view.container.querySelectorAll('[data-message-id]')].map(row => row.getAttribute('data-message-id'))).toEqual(['a', 'b', 'c']);
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'c' });
});

test('rechecks membership when the initial subscription is denied on an open socket', async () => {
	await openConversation({ roomId: 'room' });
	room.isJoined = false;
	await vi.advanceTimersByTimeAsync(2500);
	expect(channel.dispose).toHaveBeenCalledOnce();
	expect(timeline).toHaveBeenCalledOnce();
	expect(channel.send).not.toHaveBeenCalled();
});

test('closes an inaccessible private group after a reconnect without a subscription confirmation', async () => {
	const view = await openConversation({ roomId: 'room' });
	expect(view.container.querySelector('[data-chat-form]')).not.toBeNull();
	connect(false);
	showRoom.mockRejectedValueOnce({ code: 'NO_SUCH_ROOM' });
	stream.state = 'connected';
	stream.emit('_connected_');
	await vi.advanceTimersByTimeAsync(2500);
	expect(channel.dispose).toHaveBeenCalledOnce();
	expect(view.container.querySelector('[data-message-id]')).toBeNull();
	expect(view.container.querySelector('[data-chat-form]')).toBeNull();
	expect(view.container.querySelector('[type="notFound"]')).not.toBeNull();
	expect(timeline).toHaveBeenCalledOnce();
	expect(channel.send).not.toHaveBeenCalled();
});

test('keeps the conversation and retries after a transient room lookup failure', async () => {
	const view = await openConversation({ roomId: 'room' });
	showRoom.mockRejectedValueOnce(new TypeError('Network error'));
	timeline.mockRejectedValueOnce(new TypeError('Network error')).mockResolvedValueOnce([message('b')]);
	connect(false);
	connect(true);
	await vi.advanceTimersByTimeAsync(1500);
	expect(channel.dispose).not.toHaveBeenCalled();
	expect(view.container.querySelector('[data-message-id="a"]')).not.toBeNull();
	expect(view.container.querySelector('[data-message-id="b"]')).not.toBeNull();
	expect(view.container.querySelector('[data-chat-form]')).not.toBeNull();
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'b' });
});

test('rechecks room access when the catch-up timeline reports a lost membership', async () => {
	const view = await openConversation({ roomId: 'room' });
	showRoom.mockRejectedValueOnce(new TypeError('Network error')).mockRejectedValueOnce({ code: 'NO_SUCH_ROOM' });
	timeline.mockRejectedValueOnce({ code: 'NO_SUCH_ROOM' });
	connect(false);
	connect(true);
	await flush();
	expect(channel.dispose).toHaveBeenCalledOnce();
	expect(view.container.querySelector('[type="notFound"]')).not.toBeNull();
	expect(channel.send).not.toHaveBeenCalled();
});

test('ignores an obsolete private group denial after a second reconnect', async () => {
	const view = await openConversation({ roomId: 'room' });
	let rejectLookup!: (reason: unknown) => void;
	showRoom.mockReturnValueOnce(new Promise((_, reject) => { rejectLookup = reject; }));
	timeline.mockResolvedValueOnce([message('b')]);
	connect(false);
	connect(true);
	await flush();
	connect(false);
	connect(true);
	rejectLookup({ code: 'NO_SUCH_ROOM' });
	await flush();
	expect(channel.dispose).not.toHaveBeenCalled();
	expect(view.container.querySelector('[data-message-id="b"]')).not.toBeNull();
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'b' });
});

test('keeps the HTTP checkpoint until the room subscription is confirmed', async () => {
	const view = await openConversation({ roomId: 'room' });
	timeline.mockResolvedValueOnce([message('b')]).mockResolvedValueOnce([message('c')]);
	connect(false);
	stream.state = 'connected';
	stream.emit('_connected_');
	await vi.advanceTimersByTimeAsync(2600);
	expect(channel.send).not.toHaveBeenCalled();
	stream.emit('connected', { id: channel.id });
	await flush();
	expect(timeline.mock.calls.map(([page]) => page.sinceId)).toEqual([undefined, 'a', 'b']);
	expect(view.container.querySelector('[data-message-id="c"]')).not.toBeNull();
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'c' });
});

test('ignores the stale response if the socket disconnects again before catch-up completes', async () => {
	const view = await openConversation({ roomId: 'room' });
	let finish!: (items: unknown[]) => void;
	timeline.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce([message('b')]);
	connect(false);
	connect(true);
	await flush();
	connect(false);
	connect(true);
	channel.emit('message', message('c'));
	finish([message('stale')]);
	await flush();
	expect(timeline.mock.calls.map(([page]) => page.sinceId)).toEqual([undefined, 'a', 'a']);
	expect(view.container.querySelector('[data-message-id="stale"]')).toBeNull();
	expect(view.container.querySelector('[data-message-id="b"]')).not.toBeNull();
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'c' });
});

test('keeps a read receipt pending when HTTP recovers before the channel and stops retries on unmount', async () => {
	const view = await openConversation({ userId: 'peer' });
	timeline.mockResolvedValueOnce([message('b')]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'));
	connect(false);
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(180);
	expect(view.container.querySelector('[data-message-id="b"]')).not.toBeNull();
	expect(channel.send).not.toHaveBeenCalled();
	connect(true);
	await flush();
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'b' });
	connect(false);
	connect(true);
	await flush();
	view.unmount();
	await vi.advanceTimersByTimeAsync(60000);
	expect(timeline).toHaveBeenCalledTimes(4);
	expect(main.dispose).toHaveBeenCalledOnce();
	expect(stream.listenerCount('_connected_')).toBe(0);
	expect(stream.listenerCount('connected')).toBe(0);
	expect(stream.listenerCount('_disconnected_')).toBe(0);
	expect(channel.dispose).toHaveBeenCalledOnce();
});

test('does not advance the cursor from an HTTP snapshot taken before resubscription', async () => {
	const view = await openConversation({ userId: 'peer' });
	let finish!: (items: unknown[]) => void;
	timeline.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce([message('b'), message('c')]);
	connect(false);
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(180);
	connect(true);
	channel.emit('message', message('d'));
	finish([message('b')]);
	await flush();
	expect(timeline.mock.calls.map(([page]) => page.sinceId)).toEqual([undefined, 'a', 'a']);
	expect(view.container.querySelector('[data-message-id="c"]')).not.toBeNull();
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'd' });
});

test('keeps the last HTTP cursor if an outgoing receipt arrives before socket recovery', async () => {
	const view = await openConversation({ userId: 'peer' });
	timeline.mockResolvedValueOnce([message('b')]).mockResolvedValueOnce([message('c')]);
	connect(false);
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(180);
	channel.emit('message', { ...message('d'), fromUserId: 'me' });
	await flush();
	connect(true);
	await flush();
	expect(timeline.mock.calls.map(([page]) => page.sinceId)).toEqual([undefined, 'a', 'b']);
	expect(view.container.querySelector('[data-message-id="c"]')).not.toBeNull();
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'c' });
});

test('keeps the reading position on a send from another device', async () => {
	const view = await openConversation({ roomId: 'room' });
	const pane = view.container.querySelector('section')!;
	pane.scrollTop = -256;
	channel.emit('message', { ...message('b'), fromUserId: 'me' });
	await flush();
	expect(pane.scrollTop).toBe(-256);
	expect(view.container.querySelector('[data-message-id="b"]')).not.toBeNull();
});

test('does not acknowledge recovered messages until the reader returns to the latest message', async () => {
	const view = await openConversation({ roomId: 'room' });
	const pane = view.container.querySelector('section')!;
	pane.scrollTop = -200;
	timeline.mockResolvedValueOnce([message('b')]);
	connect(false);
	connect(true);
	await flush();
	expect(channel.send).not.toHaveBeenCalled();
	pane.scrollTop = 0;
	pane.dispatchEvent(new Event('scroll'));
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'b' });
});

test('stops retrying on lost membership and closes the old subscription', async () => {
	await openConversation({ roomId: 'room' });
	timeline.mockRejectedValueOnce(new TypeError('Network error'));
	connect(false);
	connect(true);
	await flush();
	room.isJoined = false;
	await vi.advanceTimersByTimeAsync(60000);
	expect(channel.dispose).toHaveBeenCalledOnce();
	expect(timeline).toHaveBeenCalledTimes(2);
	expect(channel.send).not.toHaveBeenCalled();
});

test.each([
	{ error: new Error('offline'), requests: 7 },
	{ error: { code: 'NO_SUCH_USER' }, requests: 2 },
])('bounds retries on persistent errors ($requests total requests)', async ({ error, requests }) => {
	await openConversation({ userId: 'peer' });
	timeline.mockRejectedValue(error);
	connect(false);
	connect(true);
	await vi.advanceTimersByTimeAsync(120000);
	expect(timeline).toHaveBeenCalledTimes(requests);
	expect(channel.send).not.toHaveBeenCalled();
});

test('returning from search retains the editor and does not acknowledge messages above the latest edge', async () => {
	const view = await openConversation({ userId: 'peer' });
	const pane = view.container.querySelector('section')!;
	const form = view.container.querySelector('[data-chat-form]');
	pane.scrollTop = -256;
	view.container.querySelector<HTMLButtonElement>('header button:has(.ti-search)')!.click();
	await flush();
	channel.emit('message', message('b'));
	await flush();
	expect(channel.send).not.toHaveBeenCalled();
	view.container.querySelector<HTMLButtonElement>('header button:has(.ti-arrow-left)')!.click();
	await flush();
	expect(pane.scrollTop).toBe(-256);
	expect(view.container.querySelector('[data-chat-form]')).toBe(form);
	expect(channel.send).not.toHaveBeenCalled();
});

test.each([{ userId: 'peer' }, { roomId: 'room' }])('delays reconnect feedback until needed and keeps it through catch-up in %o', async props => {
	const view = await openConversation(props);
	const status = () => view.container.querySelector('header [role="status"]');
	connect(false);
	await vi.advanceTimersByTimeAsync(1200);
	expect(status()).toBeNull();
	await vi.advanceTimersByTimeAsync(300);
	expect(status()).not.toBeNull();
	timeline.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce([message('b')]);
	connect(true);
	await flush();
	expect(status()).not.toBeNull();
	await vi.advanceTimersByTimeAsync(1500);
	expect(status()).toBeNull();
	expect(view.container.querySelector('[data-message-id="b"]')).not.toBeNull();
});

test('a missing channel confirmation offers resubscription without replacing the composer or the timeline', async () => {
	const view = await openConversation({ roomId: 'room' });
	const form = view.container.querySelector('[data-chat-form]');
	timeline.mockResolvedValueOnce([]).mockResolvedValueOnce([message('b')]);
	await vi.advanceTimersByTimeAsync(2500);
	const retry = view.container.querySelector<HTMLButtonElement>('[role="status"] button')!;
	retry.click();
	retry.click();
	await flush();
	expect(channel.dispose).toHaveBeenCalledOnce();
	stream.emit('connected', { id: channel.id });
	await flush();
	expect(view.container.querySelector('[role="status"] button')).toBeNull();
	expect(view.container.querySelector('[data-chat-form]')).toBe(form);
	expect(timeline.mock.calls.map(([page]) => page.sinceId)).toEqual([undefined, 'a', 'a']);
	expect(view.container.querySelector('[data-message-id="b"]')).not.toBeNull();
});

test('private reactions use the recipient when the event omits its actor and deduplicate replays', async () => {
	const view = await openConversation({ userId: 'peer' });
	channel.emit('message', { ...message('b'), fromUserId: 'me' });
	for (const [id, who] of [['a', 'me'], ['b', 'peer']]) {
		const event = { messageId: id, reaction: '🌸' };
		channel.emit('react', event);
		channel.emit('react', event);
		await flush();
		expect(view.container.textContent?.split(who + '🌸')).toHaveLength(2);
		channel.emit('unreact', event);
		await flush();
		expect(view.container.textContent).not.toContain('🌸');
	}
});

test.each([{ roomId: 'room' }, { userId: 'peer' }])('reconciles withdrawn messages and reactions after offline use in %o', async props => {
	const view = await openConversation(props);
	channel.emit('message', message('b'));
	connect(false);
	timeline.mockResolvedValueOnce([message('c')]);
	history.mockResolvedValueOnce([{ ...message('b'), reactions: [{ user: { id: 'me' }, reaction: '🌸' }] }]);
	connect(true);
	await flush();
	expect(history).toHaveBeenCalledExactlyOnceWith(['b', 'a']);
	expect(view.container.querySelector('[data-message-id="a"]')).toBeNull();
	expect(view.container.querySelector('[data-message-id="b"]')?.textContent).toContain('me🌸');
	expect(view.container.querySelector('[data-message-id="c"]')).not.toBeNull();
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'c' });
});

test('a late group snapshot cannot overwrite live reactions or a freshly deleted message', async () => {
	const view = await openConversation({ roomId: 'room' });
	const delayed = Promise.withResolvers<unknown[]>();
	channel.emit('message', message('b'));
	connect(false);
	timeline.mockResolvedValueOnce([]);
	history.mockReturnValueOnce(delayed.promise);
	connect(true);
	await flush();
	expect(history).toHaveBeenCalledOnce();
	channel.emit('deleted', 'a');
	for (const id of ['one', 'two']) channel.emit('react', { messageId: 'b', reaction: '🌸', user: { id } });
	channel.emit('unreact', { messageId: 'b', reaction: '🌸', user: { id: 'two' } });
	delayed.resolve([message('a'), message('b')]);
	await flush();
	expect(view.container.querySelector('[data-message-id="a"]')).toBeNull();
	expect(view.container.textContent).toContain('one🌸');
	expect(view.container.textContent).not.toContain('two🌸');
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'b' });
});

test('keeps existing rows if the history check is interrupted and retries read-only by ID', async () => {
	const view = await openConversation({ userId: 'peer' });
	connect(false);
	timeline.mockResolvedValue([]);
	history.mockRejectedValueOnce(new TypeError('Network error')).mockResolvedValueOnce([]);
	connect(true);
	await flush();
	expect(view.container.querySelector('[data-message-id="a"]')).not.toBeNull();
	await vi.advanceTimersByTimeAsync(1500);
	expect(history.mock.calls).toEqual([[['a']], [['a']]]);
	expect(view.container.querySelector('[data-message-id="a"]')).toBeNull();
	expect(channel.send).not.toHaveBeenCalled();
});

test('offers manual recovery after history retries fail without losing the open chat', async () => {
	const view = await openConversation({ userId: 'peer' });
	const form = view.container.querySelector('[data-chat-form]');
	timeline.mockResolvedValue([]);
	history.mockRejectedValue(new TypeError('Network error'));
	connect(false);
	connect(true);
	await vi.advanceTimersByTimeAsync(60000);
	expect(history).toHaveBeenCalledTimes(6);
	expect(view.container.querySelector('[data-message-id="a"]')).not.toBeNull();
	history.mockResolvedValueOnce([]);
	view.container.querySelector<HTMLButtonElement>('[role="status"] button')!.click();
	await flush();
	expect(view.container.querySelector('[role="status"] button')).toBeNull();
	expect(view.container.querySelector('[data-message-id="a"]')).toBeNull();
	expect(view.container.querySelector('[data-chat-form]')).toBe(form);
});

test('a late incoming message still gets a receipt after a newer local echo', async () => {
	const view = await openConversation({ userId: 'peer' });
	timeline.mockResolvedValueOnce([]);
	connect(true);
	await flush();
	channel.send.mockClear();
	channel.emit('message', { ...message('c'), fromUserId: 'me' });
	channel.emit('message', message('b'));
	await flush();
	expect(view.container.querySelectorAll('[data-message-id]')).toHaveLength(3);
	expect(channel.send).toHaveBeenCalledExactlyOnceWith('read', { id: 'b' });
});

test('losing membership on another device immediately removes history during a failed reload', async () => {
	const view = await openConversation({ roomId: 'room' });
	expect(view.container.querySelector('[data-message-id]')).not.toBeNull();
	showRoom.mockRejectedValueOnce(new TypeError('offline'));
	globalEvents.emit('chatHomeInvalidated', { reason: 'room-left', roomId: 'room' });
	await flush();
	expect(view.container.querySelector('[data-message-id]')).toBeNull();
	expect(view.container.querySelector('[data-chat-form]')).toBeNull();
	expect(channel.dispose).toHaveBeenCalled();
});
