/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { matchingDirectChats, directoryRooms, showChatFilter, collectChatHistory, filterChatHistoryItems, type ChatHistoryItem } from '@/pages/chat/history-items.js';

const baseItems = [{
	id: 'direct-unread',
	isMe: false,
	other: {} as any,
	message: {
		id: 'direct-unread',
		toRoomId: null,
		isRead: false,
	} as any,
}, {
	id: 'direct-read',
	isMe: false,
	other: {} as any,
	message: {
		id: 'direct-read',
		toRoomId: null,
		isRead: true,
	} as any,
}, {
	id: 'group-unread',
	isMe: false,
	other: null,
	message: {
		id: 'group-unread',
		toRoomId: 'room-a',
		isRead: false,
	} as any,
}, {
	id: 'mine',
	isMe: true,
	other: {} as any,
	message: {
		id: 'mine',
		toRoomId: null,
		isRead: false,
	} as any,
}] satisfies ChatHistoryItem[];

describe('chat history filters', () => {
	test('returns all items for the all filter', () => {
		expect(filterChatHistoryItems(baseItems, 'all').map(item => item.id)).toEqual([
			'direct-unread',
			'direct-read',
			'group-unread',
			'mine',
		]);
	});

	test('returns only direct conversations for the direct filter', () => {
		expect(filterChatHistoryItems(baseItems, 'direct').map(item => item.id)).toEqual([
			'direct-unread',
			'direct-read',
			'mine',
		]);
	});

	test('returns only group conversations for the group filter', () => {
		expect(filterChatHistoryItems(baseItems, 'group').map(item => item.id)).toEqual([
			'group-unread',
		]);
	});

	test('uses the server marker even if the latest message is mine', () => {
		expect(filterChatHistoryItems(baseItems, 'unread').map(item => item.id)).toEqual([
			'direct-unread',
			'group-unread',
			'mine',
		]);
	});
});

test.each([false, true])('loads the 101st conversation and ignores repeated older messages (room %s)', async room => {
	const item = (i: number) => ({
		id: String(999 - i), fromUserId: 'user' + i, toRoomId: room ? 'room' + i : null, isRead: i !== 100,
	}) as ChatHistoryItem['message'];
	const first = Array.from({ length: 100 }, (_, i) => item(i));
	const pages = await collectChatHistory(async cursor => {
		if (!cursor) return first;
		expect(cursor).toBe('900');
		return [item(100), { ...item(1), id: '800' }];
	}, 'me', () => true);
	expect(pages).toHaveLength(101);
	expect(pages.at(-1)?.isRead).toBe(false);
	expect(pages[1].id).toBe('998');
});

test('a legacy server ignoring the history cursor cannot cause a loop', async () => {
	let calls = 0;
	const rows = Array.from({ length: 100 }, (_, i) => ({
		id: String(999 - i), fromUserId: 'user' + i,
	}) as ChatHistoryItem['message']);
	await collectChatHistory(async () => {
		calls++;
		return rows;
	}, 'me', () => calls < 4);
	expect(calls).toBe(2);
});

test('only offers meaningful chat filters while preserving a selected empty view and its exit', () => {
	const stats = { all: 3, direct: 3, unread: 0, group: 0 };
	expect(showChatFilter('direct', 'all', stats)).toBe(false);
	expect(showChatFilter('group', 'all', stats)).toBe(false);
	expect(showChatFilter('unread', 'all', stats)).toBe(false);
	expect(showChatFilter('unread', 'unread', stats)).toBe(true);
	expect(showChatFilter('all', 'unread')).toBe(true);
	expect(showChatFilter('unread', 'all', { ...stats, unread: 1 })).toBe(true);
});

test('direct conversation search accepts full-width accounts and nicknames, excluding rooms', () => {
	const direct = { ...baseItems[0], other: { name: '小夏', username: 'Bob' } } as ChatHistoryItem;
	const list = [direct, { ...direct, message: { ...direct.message, toRoomId: 'room' } }];
	for (const query of ['＠ｂＯｂ', '小夏', ' @Bob ']) expect(matchingDirectChats(list, query)).toEqual([direct]);
	expect(matchingDirectChats(list, '＠')).toEqual([]);
});

test('explicit interest group searches include existing groups exactly once, while discovery skips them', () => {
	const room = (id: string, isJoined: boolean) => ({ id, name: '夏日摄影社', description: 'ＡＣＧ', isJoined } as Parameters<typeof directoryRooms>[0][number]);
	const mine = [room('own', true), room('joined', true)];
	const results = [room('joined', true), room('new', false), room('other', false)];
	expect(directoryRooms(mine, results, [results[1]], '').map(r => r.id)).toEqual(['other']);
	expect(directoryRooms(mine, results, [], 'acg').map(r => r.id)).toEqual(['own', 'joined', 'new', 'other']);
	expect(directoryRooms(mine, [], [], '不存在')).toEqual([]);
});

test('short mixed inboxes keep unread and active filters without redundant type tabs', () => {
	const stats = { all: 5, direct: 3, group: 2, unread: 1 };
	expect(showChatFilter('group', 'all', stats)).toBe(false);
	expect(showChatFilter('direct', 'all', stats)).toBe(false);
	expect(showChatFilter('group', 'group', stats)).toBe(true);
	expect(showChatFilter('unread', 'all', stats)).toBe(true);
	expect(showChatFilter('direct', 'all', { ...stats, all: 6, group: 3 })).toBe(true);
});
