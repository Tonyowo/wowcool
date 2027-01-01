/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { misskeyApi, misskeyApiGet } from '@/utility/misskey-api.js';

vi.mock('@/i.js', () => ({ $i: { token: 'session' } }));

afterEach(() => vi.restoreAllMocks());

test('does not attach credentials to caller-owned objects across requests', async () => {
	const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => new Response(null, { status: 204 }));
	const input = Object.freeze({ limit: 1 });
	await misskeyApi('notes/local-timeline', input);
	await misskeyApi('notes/local-timeline', input, null);
	await misskeyApi('notes/local-timeline', input, 'selected');
	expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).i)).toEqual(['session', null, 'selected']);
	expect(input).toEqual({ limit: 1 });
});

test('a malformed server error never resolves as a successful write or triggers a replay', async () => {
	const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => new Response('{}', { status: 503 }));
	await expect(misskeyApi('notes/create', { text: 'test' })).rejects.toThrow('HTTP 503');
	await expect(misskeyApiGet('emojis')).rejects.toThrow('HTTP 503');
	expect(fetch).toHaveBeenCalledTimes(2);
});

test('checks moderation acknowledgements before dismissing an editor', async () => {
	const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => Response.json({}));
	const resolution = { reportId: 'case', reason: 'test', resolvedAs: null };
	await expect(misskeyApi('admin/resolve-abuse-user-report', resolution)).rejects.toThrow('Missing confirmation');
	await expect(misskeyApi('admin/review-abuse-user-report', resolution)).rejects.toThrow('Missing confirmation');
	await expect(misskeyApi('admin/update-verification', { userId: 'target', revision: null, kind: 'revoke', description: '' })).rejects.toThrow('Missing confirmation');
	await expect(misskeyApi('admin/discipline', { action: 'pending' })).rejects.toThrow('Invalid discipline response');
	expect(fetch).toHaveBeenCalledTimes(4);
});

test.each(['notes/favorites/create', 'notes/favorites/delete', 'notes/reactions/create', 'notes/reactions/delete'] as const)(
	'%s needs a real acknowledgement before changing interaction state',
	async endpoint => {
		const fetch = vi.spyOn(window, 'fetch')
			.mockResolvedValueOnce(Response.json({}))
			.mockResolvedValueOnce(new Response(null, { status: 204 }));
		const data = { noteId: 'post', reaction: '❤' };
		await expect(misskeyApi(endpoint, data)).rejects.toThrow('Missing confirmation');
		await expect(misskeyApi(endpoint, data)).resolves.toBeUndefined();
		expect(fetch).toHaveBeenCalledTimes(2);
	},
);

test.each(['chat/messages/react', 'chat/messages/unreact', 'chat/messages/delete'] as const)(
	'%s must not accept an unrelated 200 page as confirmation',
	async endpoint => {
		const fetch = vi.spyOn(window, 'fetch')
			.mockResolvedValueOnce(Response.json({}))
			.mockResolvedValueOnce(new Response(null, { status: 204 }));
		const data = { messageId: 'message', reaction: '🌸' };
		await expect(misskeyApi(endpoint, data)).rejects.toThrow('Missing confirmation');
		await expect(misskeyApi(endpoint, data)).resolves.toBeUndefined();
		expect(fetch).toHaveBeenCalledTimes(2);
	},
);

test('a successful page body is not a confirmed deletion', async () => {
	const fetch = vi.spyOn(window, 'fetch')
		.mockResolvedValueOnce(Response.json({}))
		.mockResolvedValueOnce(new Response(null, { status: 204 }));
	await expect(misskeyApi('notes/delete', { noteId: 'post' })).rejects.toThrow('Missing confirmation');
	expect(fetch).toHaveBeenCalledOnce();
	await expect(misskeyApi('notes/delete', { noteId: 'post' })).resolves.toBeUndefined();
});

test('subtitle writes require a valid edition ID matching the edit and never replay a failed save', async () => {
	const id = '52fa530a-c843-45e9-a207-dd2cb47049ec';
	const workId = '88e9b100-eeb3-4229-b159-ef1eea9bafdc';
	const fetch = vi.spyOn(window, 'fetch')
		.mockResolvedValueOnce(new Response(null, { status: 204 }))
		.mockResolvedValueOnce(Response.json({ id: 'not-an-edition' }))
		.mockResolvedValueOnce(Response.json({ id: workId }))
		.mockResolvedValueOnce(Response.json({ id }))
		.mockResolvedValueOnce(Response.json({ id }));
	await expect(misskeyApi('works/save-subtitle', { workId, state: 'draft' })).rejects.toThrow('Invalid subtitle confirmation');
	await expect(misskeyApi('works/save-subtitle', { workId, state: 'public' })).rejects.toThrow('Invalid subtitle confirmation');
	await expect(misskeyApi('works/save-subtitle', { workId, id, state: 'hidden' })).rejects.toThrow('Invalid subtitle confirmation');
	expect(fetch).toHaveBeenCalledTimes(3);
	await expect(misskeyApi('works/save-subtitle', { workId, id: undefined, state: 'public' })).resolves.toEqual({ id });
	await expect(misskeyApi('works/save-subtitle', { workId, id, state: 'hidden' })).resolves.toEqual({ id });
});

test('authenticated reads use the header and never cache account data or put a token in the URL', async () => {
	const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => new Response('[]'));
	await misskeyApiGet('hashtags/trend');
	const [url, request] = fetch.mock.calls[0];
	expect(String(url)).not.toContain('session');
	expect(request).toMatchObject({ cache: 'no-store', headers: { Authorization: 'Bearer session' } });
});

test('only aggregate exposure counters may finish after leaving the page', async () => {
	const fetch = vi.spyOn(window, 'fetch')
		.mockResolvedValueOnce(new Response(null, { status: 204 }))
		.mockResolvedValueOnce(Response.json({ createdNote: { id: 'post' } }));
	await misskeyApi('i/community-pulse', { impressions: 1, memberImpressions: 1 });
	await misskeyApi('notes/create', { text: 'post' });
	expect(fetch.mock.calls.map(([, options]) => options?.keepalive)).toEqual([true, false]);
});

test('bounds stalled writes and reads without replaying them or overriding a caller deadline', async () => {
	vi.useFakeTimers();
	try {
		const fetch = vi.spyOn(window, 'fetch').mockImplementation(async (_url, options) => new Promise<Response>((_resolve, reject) => {
			options?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
		}));
		const custom = new AbortController();
		const requests = Promise.allSettled([
			misskeyApi('notes/reactions/create', { noteId: 'a', reaction: '❤' }),
			misskeyApi('notes/reactions/delete', { noteId: 'a' }),
			misskeyApi('notes/create', { renoteId: 'a' }),
			misskeyApi('notes/delete', { noteId: 'a' }),
			misskeyApi('notes/conversation', { noteId: 'a' }),
			misskeyApi('notes/replies-thread', { noteId: 'a' }),
			misskeyApi('notes/replies', { noteId: 'a' }),
			misskeyApi('works/save-subtitle', { workId: 'work', state: 'draft' }),
			misskeyApi('admin/resolve-abuse-user-report', { reportId: 'case', reason: 'test', resolvedAs: null }),
			misskeyApi('admin/discipline', { action: 'pending' }),
			misskeyApi('admin/update-verification', { userId: 'target', revision: null, kind: 'revoke', description: '' }),
		]);
		const composer = expect(misskeyApi('notes/create', { text: 'post' }, undefined, custom.signal)).rejects.toThrow('aborted');
		await vi.advanceTimersByTimeAsync(30000);
		expect((await requests).every(request => request.status === 'rejected')).toBe(true);
		expect(fetch).toHaveBeenCalledTimes(12);
		expect(fetch.mock.calls.at(-1)?.[1]?.signal).toBe(custom.signal);
		expect(custom.signal.aborted).toBe(false);
		custom.abort();
		await composer;
	} finally {
		vi.useRealTimers();
	}
});
