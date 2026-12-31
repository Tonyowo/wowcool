/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { misskeyApi } from '@/utility/misskey-api.js';

vi.mock('@@/js/config.js', () => ({ apiUrl: '/api', lang: 'zh-CN' }));
vi.mock('@/i.js', () => ({ $i: null }));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

test('stalled favorite writes abort once without replay and allow a later manual request', async () => {
	vi.useFakeTimers();
	const fetch = vi.fn().mockImplementationOnce((_url, { signal }) =>
		new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('timeout')))),
	).mockResolvedValueOnce(new Response(null, { status: 204 }));
	vi.stubGlobal('fetch', fetch);
	const failed = expect(misskeyApi('notes/favorites/create', { noteId: 'first' })).rejects.toThrow('timeout');
	await vi.advanceTimersByTimeAsync(30000);
	await failed;
	expect(fetch).toHaveBeenCalledOnce();
	await misskeyApi('notes/favorites/create', { noteId: 'first' });
	expect(fetch).toHaveBeenCalledTimes(2);
	await vi.advanceTimersByTimeAsync(1);
	expect(vi.getTimerCount()).toBe(0);
});

test('rejects an unconfirmed scheduled post and respects an explicit cancellation signal', async () => {
	const controller = new AbortController();
	const fetch = vi.fn().mockResolvedValueOnce(Response.json({ createdDraft: { id: 'draft', revision: 1, isActuallyScheduled: false } }))
		.mockResolvedValueOnce(Response.json({ createdDraft: { id: 'draft', revision: 1, isActuallyScheduled: true } }));
	vi.stubGlobal('fetch', fetch);
	const payload = { text: 'test', isActuallyScheduled: true, scheduledAt: Date.now() + 3600000 };
	await expect(misskeyApi('notes/drafts/create', payload, undefined, controller.signal)).rejects.toThrow('Invalid draft response');
	expect(fetch.mock.calls[0][1].signal).toBe(controller.signal);
	expect(fetch).toHaveBeenCalledOnce();
	await expect(misskeyApi('notes/drafts/create', payload)).resolves.toMatchObject({ createdDraft: { id: 'draft' } });
});

test.each(['admin/meta', 'admin/update-meta', 'i/update', 'chat/messages/user-timeline', 'chat/messages/room-timeline'] as const)('times out %s without replay', async endpoint => {
	vi.useFakeTimers();
	const fetch = vi.fn((_url, { signal }) =>
		new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('timeout')))));
	vi.stubGlobal('fetch', fetch);
	const result = expect(misskeyApi(endpoint)).rejects.toThrow('timeout');
	await vi.advanceTimersByTimeAsync(30000);
	await result;
	expect(fetch).toHaveBeenCalledOnce();
	expect(vi.getTimerCount()).toBe(0);
});

test('rejects partial success responses before committing drafts or treating chat history as empty', async () => {
	const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({})));
	vi.stubGlobal('fetch', fetch);
	for (const endpoint of ['chat/messages/create-to-user', 'chat/messages/create-to-room', 'chat/messages/room-timeline', 'admin/meta', 'notes/create'] as const) {
		await expect(misskeyApi(endpoint)).rejects.toThrow();
	}
	fetch.mockImplementation(() => Promise.resolve(Response.json({ id: 'me' })));
	await expect(misskeyApi('i/update', { description: 'new' })).rejects.toThrow('Incomplete profile');
	await expect(misskeyApi('i/update', { fields: [] })).rejects.toThrow('Invalid profile');
	fetch.mockImplementation(() => Promise.resolve(Response.json({ id: 'me', fields: [], description: null })));
	await expect(misskeyApi('i/update', { description: null, fields: [] })).resolves.toMatchObject({ id: 'me' });
	fetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
	await expect(misskeyApi('admin/update-meta', {})).resolves.toBeUndefined();
	await expect(misskeyApi('notes/create', { text: 'post' })).rejects.toThrow('Invalid post response');
	await expect(misskeyApi('chat/messages/create-to-user')).rejects.toThrow('Missing confirmation');
});

test('only confirms settings with the endpoint-specific response', async () => {
	const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ id: 'me' })));
	vi.stubGlobal('fetch', fetch);
	await expect(misskeyApi('i/update', { hideOnlineStatus: true })).rejects.toThrow('Unconfirmed privacy');
	await expect(misskeyApi('admin/update-meta', {})).rejects.toThrow('Invalid settings confirmation');
	fetch.mockImplementation(() => Promise.resolve(Response.json({ id: 'me', hideOnlineStatus: false })));
	await expect(misskeyApi('i/update', { hideOnlineStatus: false })).resolves.toMatchObject({ hideOnlineStatus: false });
});

test.each(['makeNotesHiddenBefore', 'makeNotesFollowersOnlyBefore'] as const)('verifies %s before confirming a visibility change', async key => {
	const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ id: 'me' })));
	vi.stubGlobal('fetch', fetch);
	await expect(misskeyApi('i/update', { [key]: -3600 })).rejects.toThrow('Unconfirmed privacy');
	await expect(misskeyApi('i/update', { [key]: null })).resolves.toMatchObject({ id: 'me' });
	fetch.mockImplementation(() => Promise.resolve(Response.json({ id: 'me', [key]: -3600 })));
	await expect(misskeyApi('i/update', { [key]: null })).rejects.toThrow('Unconfirmed privacy');
	await expect(misskeyApi('i/update', { [key]: -3600 })).resolves.toMatchObject({ [key]: -3600 });
});

test('rejects partial chat acknowledgements and malformed timeline entries before rendering', async () => {
	const message = { id: 'one', type: 'message', fromUserId: 'alice', createdAt: new Date().toISOString(), reactions: [] };
	const fetch = vi.fn().mockResolvedValueOnce(Response.json({ id: 'one' }))
		.mockResolvedValueOnce(Response.json([message, {}]))
		.mockResolvedValueOnce(Response.json([{ ...message, reactions: [null] }]))
		.mockResolvedValueOnce(Response.json(message))
		.mockResolvedValueOnce(Response.json([message]));
	vi.stubGlobal('fetch', fetch);
	await expect(misskeyApi('chat/messages/create-to-room')).rejects.toThrow('Missing confirmation');
	await expect(misskeyApi('chat/messages/user-timeline')).rejects.toThrow('Invalid chat timeline');
	await expect(misskeyApi('chat/messages/room-timeline')).rejects.toThrow('Invalid chat timeline');
	await expect(misskeyApi('chat/messages/create-to-user')).resolves.toEqual(message);
	await expect(misskeyApi('chat/messages/room-timeline')).resolves.toEqual([message]);
});

test('invalid inbox responses cannot mark chats read or replace cached history', async () => {
	const summary = {
		unreadConversations: 1, unreadDirectConversations: 1, unreadGroupConversations: 0, unreadMentionConversations: 0,
		invitations: 0, myRequests: 0, joiningRooms: 1, ownedRooms: 0, pendingRequests: 0,
	};
	const fetch = vi.fn().mockResolvedValueOnce(Response.json({}))
		.mockResolvedValueOnce(Response.json({ ...summary, unreadConversations: -1 }))
		.mockResolvedValueOnce(Response.json(summary))
		.mockResolvedValueOnce(Response.json([{ id: 'partial' }]))
		.mockResolvedValueOnce(Response.json([]));
	vi.stubGlobal('fetch', fetch);
	await expect(misskeyApi('chat/summary', {})).rejects.toThrow('Invalid chat summary');
	await expect(misskeyApi('chat/summary', {})).rejects.toThrow('Invalid chat summary');
	await expect(misskeyApi('chat/summary', {})).resolves.toEqual(summary);
	await expect(misskeyApi('chat/history', { room: true })).rejects.toThrow('Invalid chat timeline');
	await expect(misskeyApi('chat/history', { room: false })).resolves.toEqual([]);
});

test.each(['i/read-announcement', 'i/report-feedback', 'users/report-abuse'] as const)('%s needs a real write confirmation', async endpoint => {
	const fetch = vi.fn().mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(new Response(null, { status: 204 }));
	vi.stubGlobal('fetch', fetch);
	const payload = { announcementId: 'a', reportId: 'r', helpful: true, reviewedAt: null, userId: 'u', comment: 'test' };
	await expect(misskeyApi(endpoint, payload)).rejects.toThrow('Missing confirmation');
	expect(fetch).toHaveBeenCalledOnce();
	await misskeyApi(endpoint, payload);
	expect(fetch).toHaveBeenCalledTimes(2);
});
