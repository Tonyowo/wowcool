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

test('bounds stalled note actions without replaying them or overriding a caller deadline', async () => {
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
		]);
		const composer = expect(misskeyApi('notes/create', { text: 'post' }, undefined, custom.signal)).rejects.toThrow('aborted');
		await vi.advanceTimersByTimeAsync(30000);
		expect((await requests).every(request => request.status === 'rejected')).toBe(true);
		expect(fetch).toHaveBeenCalledTimes(8);
		expect(fetch.mock.calls.at(-1)?.[1]?.signal).toBe(custom.signal);
		expect(custom.signal.aborted).toBe(false);
		custom.abort();
		await composer;
	} finally {
		vi.useRealTimers();
	}
});
