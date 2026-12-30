/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Readable } from 'node:stream';
import Fastify from 'fastify';
import { expect, test, vi } from 'vitest';
import { AttachmentAccessService, parseAttachmentRange } from '@/server/file/AttachmentAccessService.js';

test('single ranges include suffix and open-ended requests, with no fallback to sharing the entire file', () => {
	expect(parseAttachmentRange('bytes=-5', 10)).toEqual({ start: 5, end: 9 });
	expect(parseAttachmentRange('bytes=1-10', 10)).toEqual({ start: 1, end: 9 });
	expect(parseAttachmentRange('bytes=9-', 10)).toEqual({ start: 9, end: 9 });
	for (const value of ['bytes=-0', 'bytes=-', 'bytes=2-1', 'bytes=10-', 'bytes=0-1,5-7', 'bad']) {
		expect(parseAttachmentRange(value, 10)).toBeNull();
	}
});

test('object storage is read via the server only after current access is confirmed, even when the ticket remains valid', async () => {
	const url = 'https://example.org';
	const file = { id: 'image', userId: 'author', name: 'image.mp4', type: 'video/mp4', userHost: null, accessKey: 'private.mp4', url: 'https://cdn.example.org/private.mp4' };
	const send = vi.fn(async () => ({ ContentRange: 'bytes 0-2/20', ContentLength: 3, Body: Readable.from([Buffer.from('abc')]) }));
	const sessions = new Map<string, string>();
	let active = true;
	const user = { id: 'reader', token: 'abcdefghijklmnop' };
	const service = new AttachmentAccessService(...[
		{ url }, { objectStorageBucket: 'bucket', objectStorageBaseUrl: 'https://cdn.example.org' },
		{ get: (k: string) => sessions.get(k), set: (k: string, v: string) => sessions.set(k, v) },
		{ findOne: async () => user, existsBy: async () => true }, { findOneBy: async () => file }, {}, {},
		{ findOneBy: async () => ({ toRoomId: 'room', fromUserId: 'author' }) },
		{ existsBy: async () => false }, {},
		{ getChatAvailability: async () => ({ read: true }), findRoomById: async () => ({}), hasPermissionToViewRoomTimeline: async () => active },
		{}, {}, {}, { getS3Client: () => ({ send }) },
	] as unknown as ConstructorParameters<typeof AttachmentAccessService>);
	const server = Fastify();
	service.register(server);
	try {
		const login = await server.inject({ url: '/media/session', method: 'POST', headers: { origin: url, authorization: 'Bearer ' + user.token } });
		const cookie = String(login.headers['set-cookie']).split(';')[0];
		expect(cookie).toMatch(/^__Host-wc-media=/);
		const read = () => server.inject({ url: '/media/attachment/chat/msg/image/view', headers: { cookie, range: 'bytes=0-2' } });
		const result = await read();
		expect(result.statusCode).toBe(206);
		expect(result.body).toBe('abc');
		expect(result.headers.location).toBeUndefined();
		expect(result.headers['cloudflare-cdn-cache-control']).toBe('no-store');
		expect(send).toHaveBeenCalledWith(expect.objectContaining({ input: { Key: file.accessKey, Bucket: 'bucket', Range: 'bytes=0-2' } }));
		active = false;
		expect((await read()).statusCode).toBe(404);
		active = true;
		user.token = 'changed';
		expect((await read()).statusCode).toBe(404);
		user.token = 'abcdefghijklmnop';
		sessions.clear();
		expect((await read()).statusCode).toBe(404);
		expect(send).toHaveBeenCalledTimes(1);
	} finally {
		await server.close();
	}
});
