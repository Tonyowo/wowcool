/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { api, signup, successfulApiCall, uploadFile } from '../utils.js';

test('discovery, approval, announcements, mute and history respect room membership', async () => {
	await signup({ username: 'root' });
	const owner = await signup();
	const viewer = await signup();
	const other = await signup();
	const room = await successfulApiCall({ endpoint: 'chat/rooms/create', parameters: { name: '冬日画室', description: '一起画水彩' }, user: owner });
	const roomId = room.id;
	const userId = viewer.id;
	const newer = await successfulApiCall({ endpoint: 'chat/rooms/create', parameters: { name: '音乐茶会' }, user: other });
	const suggest = async (topics: string[] = []) => successfulApiCall({ endpoint: 'chat/rooms/discover', parameters: { suggested: true, topics }, user: viewer });
	expect((await suggest())[0].id).toBe(newer.id);
	expect((await suggest(['水彩']))[0].id).toBe(roomId);
	const send = (text: string, user = owner) => successfulApiCall({ endpoint: 'chat/messages/create-to-room', parameters: { toRoomId: roomId, text }, user });
	const first = await send('水彩 100%');
	expect((await suggest())[0].id).toBe(roomId);
	expect((await api('chat/rooms/mute', { roomId, mute: true }, viewer)).status).toBe(400);
	await successfulApiCall({ endpoint: 'chat/rooms/requests/create', parameters: { roomId, message: '喜欢水彩' }, user: viewer });
	expect((await suggest(['水彩'])).map(r => r.id)).toEqual([newer.id]);
	expect((await api('chat/rooms/requests/list', { roomId }, owner)).body[0].message).toBe('喜欢水彩');
	const requestId = (await api('chat/rooms/requests/list', { roomId }, owner)).body[0].id;
	for (const endpoint of ['chat/rooms/requests/accept', 'chat/rooms/requests/reject'] as const) {
		expect((await api(endpoint, { roomId, userId, requestId: newer.id }, owner)).body).toMatchObject({ error: { code: 'NO_SUCH_REQUEST' } });
	}
	await successfulApiCall({ endpoint: 'chat/rooms/requests/accept', parameters: { roomId, userId, requestId }, user: owner });
	expect((await api('chat/rooms/discover', { excludeJoined: true }, viewer)).body.map(r => r.id)).toEqual([newer.id]);
	const notice = { roomId, announcement: '周六晚八点\n水彩练习' };
	await successfulApiCall({ endpoint: 'chat/rooms/update-announcement', parameters: notice, user: owner });
	expect((await api('chat/rooms/show', { roomId }, viewer)).body.announcement).toBe(notice.announcement);
	expect((await api('chat/rooms/show', { roomId }, other)).body.announcement).toBe('');
	expect((await api('chat/rooms/mute', { roomId, mute: true }, viewer)).status).toBe(204);
	await api('chat/read-all', {}, viewer);
	const mine = await send('水彩练习', viewer);
	await send('水彩 1000');
	expect((await api('chat/summary', {}, viewer)).body.unreadConversations).toBe(0);
	await send('@all 水彩');
	expect((await api('chat/summary', {}, viewer)).body.unreadMentionConversations).toBe(1);
	const search = { roomId, query: '水彩', limit: 2 };
	expect((await api('chat/messages/search', { roomId, query: '', onlyMine: true }, viewer)).body.map(m => m.id)).toEqual([mine.id]);
	expect((await api('chat/messages/search', { query: '', onlyMine: true }, viewer)).body).toEqual([]);
	expect((await api('chat/messages/search', { roomId, query: '', onlyMine: true }, other)).status).toBe(400);
	const page = await successfulApiCall({ endpoint: 'chat/messages/search', parameters: search, user: viewer });
	expect(page).toHaveLength(2);
	expect((await api('chat/messages/search', { ...search, untilId: page[1].id }, viewer)).body.map(m => m.id)).toEqual([mine.id, first.id]);
	expect((await api('chat/messages/search', { ...search, onlyMine: true }, viewer)).body.map(m => m.id)).toEqual([mine.id]);
	expect((await api('chat/messages/search', { ...search, withFiles: true }, viewer)).body).toEqual([]);
	expect((await api('chat/messages/search', { ...search, query: '100%' }, viewer)).body.map(m => m.id)).toEqual([first.id]);
	const file = (await uploadFile(owner, { path: '192.png' })).body!;
	const photo = await successfulApiCall({ endpoint: 'chat/messages/create-to-room', parameters: { toRoomId: roomId, fileId: file.id }, user: owner });
	expect((await api('chat/messages/search', { roomId, query: '', withFiles: true }, viewer)).body.map(m => m.id)).toEqual([photo.id]);
	await successfulApiCall({ endpoint: 'chat/rooms/leave', parameters: { roomId }, user: viewer });
	expect((await api('chat/messages/search', search, viewer)).status).toBe(400);
	expect((await api('chat/messages/search', { query: '水彩' }, viewer)).body).toEqual([]);
});

test('a rejoined member does not inherit old room mentions or unread state', async () => {
	const owner = await signup();
	const member = await signup();
	const { id: roomId } = await successfulApiCall({ endpoint: 'chat/rooms/create', parameters: { name: '摄影小组' }, user: owner });
	const userId = member.id;
	const join = async () => {
		await successfulApiCall({ endpoint: 'chat/rooms/invitations/create', parameters: { roomId, userId }, user: owner });
		await successfulApiCall({ endpoint: 'chat/rooms/join', parameters: { roomId }, user: member });
	};
	await join();
	await successfulApiCall({ endpoint: 'chat/rooms/mute', parameters: { roomId, mute: true }, user: member });
	await successfulApiCall({ endpoint: 'chat/messages/create-to-room', parameters: { toRoomId: roomId, text: '@全体成员 合照' }, user: owner });
	const history = async () => (await api('chat/history', { room: true }, member)).body;
	expect(await history()).toMatchObject([{ hasUnreadMention: true }]);
	await successfulApiCall({ endpoint: 'chat/rooms/members/kick', parameters: { roomId, userId }, user: owner });
	expect(await history()).toEqual([]);
	await join();
	expect(await history()).toMatchObject([{ hasUnreadMention: false, mentionMessageId: null }]);
	expect((await api('chat/summary', {}, member)).body).toMatchObject({ unreadGroupConversations: 0, unreadMentionConversations: 0 });
});

test('deletion only removes the affected unread messages and restores earlier mentions', async () => {
	const owner = await signup();
	const member = await signup();
	const { id: roomId } = await successfulApiCall({ endpoint: 'chat/rooms/create', parameters: { name: '夏日' }, user: owner });
	await successfulApiCall({ endpoint: 'chat/rooms/invitations/create', parameters: { roomId, userId: member.id }, user: owner });
	await successfulApiCall({ endpoint: 'chat/rooms/join', parameters: { roomId }, user: member });
	const send = (text: string) => successfulApiCall({ endpoint: 'chat/messages/create-to-room', parameters: { toRoomId: roomId, text }, user: owner });
	const remove = async (messageId: string) => expect((await api('chat/messages/delete', { messageId }, owner)).status).toBe(204);
	const summary = async () => (await api('chat/summary', {}, member)).body;
	await successfulApiCall({ endpoint: 'following/create', parameters: { userId: owner.id }, user: member });
	await successfulApiCall({ endpoint: 'following/create', parameters: { userId: member.id }, user: owner });
	const direct = await successfulApiCall({ endpoint: 'chat/messages/create-to-user', parameters: { toUserId: member.id, text: '你好' }, user: owner });
	const first = await send('@全员 晚上好');
	const last = await send('@' + member.username + ' 你好');
	expect(await summary()).toMatchObject({ unreadConversations: 2, unreadMentionConversations: 1 });
	await remove(last.id);
	expect((await api('chat/history', { room: true }, member)).body).toMatchObject([{ mentionMessageId: first.id }]);
	await remove(first.id);
	expect(await summary()).toMatchObject({ unreadConversations: 1, unreadMentionConversations: 0 });
	await remove(direct.id);
	expect(await summary()).toMatchObject({ unreadConversations: 0 });
});

test('personal mentions respect account and block boundaries, reactions respect moderation and retries', async () => {
	const owner = await signup();
	const member = await signup();
	const userId = member.id;
	const { id: roomId } = await successfulApiCall({ endpoint: 'chat/rooms/create', parameters: { name: '放映室' }, user: owner });
	await successfulApiCall({ endpoint: 'chat/rooms/invitations/create', parameters: { roomId, userId }, user: owner });
	await successfulApiCall({ endpoint: 'chat/rooms/join', parameters: { roomId }, user: member });
	await successfulApiCall({ endpoint: 'chat/rooms/mute', parameters: { roomId, mute: true }, user: member });
	const send = (text: string) => successfulApiCall({ endpoint: 'chat/messages/create-to-room', parameters: { toRoomId: roomId, text }, user: owner });
	const unread = async () => (await api('chat/summary', {}, member)).body.unreadMentionConversations;
	await api('chat/read-all', {}, member);
	const message = await send(`@${member.username}@example.org 晚上好`);
	expect(await unread()).toBe(0);
	await send(`@${member.username} 你好`);
	expect(await unread()).toBe(1);
	await api('chat/read-all', {}, member);
	const react = () => api('chat/messages/react', { messageId: message.id, reaction: '🍓' }, member);
	await successfulApiCall({ endpoint: 'chat/rooms/members/mute', parameters: { roomId, userId }, user: owner });
	expect((await react()).status).toBe(400);
	await successfulApiCall({ endpoint: 'chat/rooms/members/unmute', parameters: { roomId, userId }, user: owner });
	await successfulApiCall({ endpoint: 'blocking/create', parameters: { userId: owner.id }, user: member });
	await send(`@${member.username} 你好`);
	expect(await unread()).toBe(0);
	expect((await react()).status).toBe(400);
	expect((await api('chat/messages/create-to-room', { toRoomId: roomId, text: '回复', replyId: message.id }, member)).body)
		.toMatchObject({ error: { code: 'CHAT_REPLY_UNAVAILABLE' } });
	await send('@全体成员 开始放映');
	expect(await unread()).toBe(1);
	await successfulApiCall({ endpoint: 'blocking/delete', parameters: { userId: owner.id }, user: member });
	await Promise.all([react(), react()]);
	expect((await api('chat/messages/show', { messageId: message.id }, member)).body.reactions).toHaveLength(1);
});
