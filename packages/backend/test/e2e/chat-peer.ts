/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { api, signup, successfulApiCall } from '../utils.js';

test('reply permission is directional, survives deleted messages and never bypasses a block', async () => {
	await signup({ username: 'root' });
	const alice = await signup();
	const bob = await signup();
	const other = await signup();
	const peer = (user: typeof alice) => successfulApiCall({ endpoint: 'chat/peer', parameters: { userId: alice.id }, user });
	await successfulApiCall({ endpoint: 'i/update', parameters: { chatScope: 'none' }, user: alice });
	await successfulApiCall({ endpoint: 'i/update', parameters: { chatScope: 'everyone' }, user: bob });
	expect((await api('chat/peer', { userId: alice.id }, alice)).status).toBe(400);
	expect((await api('chat/peer', { userId: alice.id })).status).not.toBe(200);
	expect(await peer(bob)).toMatchObject({ user: { id: alice.id, chatScope: 'none' }, hasReplyApproval: false });
	const msg = await successfulApiCall({ endpoint: 'chat/messages/create-to-user', parameters: { toUserId: bob.id, text: '一起看新番？' }, user: alice });
	await expect.poll(async () => (await peer(bob)).hasReplyApproval).toBe(true);
	expect((await peer(other)).hasReplyApproval).toBe(false);
	expect((await api('chat/peer', { userId: bob.id }, alice)).body.hasReplyApproval).toBe(false);
	expect((await api('chat/summary', {}, bob)).body.unreadConversations).toBe(1);
	await successfulApiCall({ endpoint: 'chat/messages/delete', parameters: { messageId: msg.id }, user: alice });
	expect((await peer(bob)).hasReplyApproval).toBe(true);
	await successfulApiCall({ endpoint: 'chat/messages/create-to-user', parameters: { toUserId: alice.id, text: '周日见' }, user: bob });
	await successfulApiCall({ endpoint: 'blocking/create', parameters: { userId: bob.id }, user: alice });
	expect((await peer(bob)).hasReplyApproval).toBe(false);
	expect((await api('chat/messages/create-to-user', { toUserId: bob.id, text: '！' }, alice)).status).toBe(400);
	expect((await api('chat/messages/create-to-user', { toUserId: alice.id, text: '！' }, bob)).status).toBe(400);
});

test('post mute keeps the chat discoverable, block clears only this conversation and keeps its history', async () => {
	const reader = await signup();
	const author = await signup();
	const other = await signup();
	const send = (user: typeof reader) => successfulApiCall({ endpoint: 'chat/messages/create-to-user', parameters: { toUserId: reader.id, text: '周末见' }, user });
	await successfulApiCall({ endpoint: 'i/update', parameters: { chatScope: 'everyone' }, user: reader });
	await successfulApiCall({ endpoint: 'mute/create', parameters: { userId: author.id }, user: reader });
	const message = await send(author);
	expect((await api('chat/history', {}, reader)).body).toMatchObject([{ id: message.id }]);
	await send(other);
	const unread = async () => (await api('chat/summary', {}, reader)).body.unreadDirectConversations;
	expect(await unread()).toBe(2);
	await successfulApiCall({ endpoint: 'blocking/create', parameters: { userId: author.id }, user: reader });
	expect(await unread()).toBe(1);
	expect((await api('chat/messages/react', { messageId: message.id, reaction: '🍓' }, reader)).status).toBe(400);
	expect((await api('chat/messages/user-timeline', { userId: author.id }, reader)).body).toMatchObject([{ id: message.id }]);
	expect(await unread()).toBe(1);
});
