/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ReplyError } from 'ioredis';
import { expect, test, vi } from 'vitest';
import { NotificationService } from '@/core/NotificationService.js';
import { NotificationEntityService } from '@/core/entities/NotificationEntityService.js';
import { allSettled } from '@/misc/promise-tracker.js';

const cache = {
	userMutingsCache: { fetch: async () => new Set() },
	userProfileCache: { fetch: async () => ({ hardMutedWords: [['secret']], mutedInstances: [] }) },
};

test('a pending request for another recipient cannot revive an approved request', async () => {
	const user = { id: 'sender', host: null };
	const service = new NotificationEntityService(
		{ get: () => ({ packMany: async (rows: unknown[]) => rows }) } as never,
		{} as never,
		{ find: async () => [user] } as never,
		{ find: async ({ where }: { where: { followeeId?: string } }) =>
			where.followeeId === 'approved' ? [] : [{ id: 'current', followerId: user.id, followeeId: 'pending' }] } as never,
		cache as never,
	);
	service.onModuleInit();
	const request = { id: 'request', type: 'receiveFollowRequest', notifierId: user.id, createdAt: new Date().toISOString() } as const;
	expect(await service.packMany([request], 'approved')).toEqual([]);
	expect(await service.packGroupedMany([request], 'approved')).toEqual([]);
	expect(await service.packMany([request], 'pending')).toHaveLength(1);
	const stale = { ...request, followRequestId: 'withdrawn' };
	const latest = { ...request, id: 'latest', followRequestId: 'current' };
	expect(await service.packMany([latest, stale], 'pending')).toMatchObject([{ id: 'latest' }]);
});

async function notify(type: 'reply' | 'mention' | 'quote' | 'note' | 'pollEnded', fields: object, retry = false) {
	let id = 0;
	const note = { userId: 'author', text: 'hello', ...fields };
	const pack = vi.fn(async (item: object) => ({ ...item, note }));
	const xadd = vi.fn().mockResolvedValue('1-1');
	if (retry) xadd.mockRejectedValueOnce(new ReplyError('stream ID conflict'));
	const publish = vi.fn();
	const service = new NotificationService(
		{ perUserNotificationsMaxCount: 100 } as never,
		{ xadd } as never,
		{} as never,
		{ pack } as never,
		{ gen: () => String(++id), parseFull: () => ({ date: 1, additional: BigInt(id) }) } as never,
		{ publishMainStream: publish } as never,
		{} as never,
		cache as never,
		{} as never,
	);
	try {
		service.createNotification('reader', type, { noteId: 'post' }, type === 'pollEnded' ? null : 'author');
		await allSettled();
	} finally {
		service.dispose();
	}
	expect(pack).toHaveBeenCalledTimes(1);
	return { xadd, publish };
}

test.each([
	['reply', { text: 'secret' }],
	['mention', { cw: 'secret' }],
	['note', { reply: { userId: 'other', text: 'secret' } }],
	['quote', { renote: { userId: 'other', text: 'secret' } }],
	['pollEnded', { text: 'secret' }],
] as const)('a hard-muted %s creates neither unread state nor a live event', async (type, fields) => {
	const { xadd, publish } = await notify(type, fields);
	expect(xadd).not.toHaveBeenCalled();
	expect(publish).not.toHaveBeenCalled();
});

test('private text and the recipient’s own posts cannot suppress notifications', async () => {
	const quote = await notify('quote', { renote: { userId: 'other', text: 'secret', isHidden: true } });
	expect(quote.publish).toHaveBeenCalledOnce();
	const poll = await notify('pollEnded', { userId: 'reader', text: 'secret' });
	expect(poll.publish).toHaveBeenCalledOnce();
});

test('the live event uses the final stream ID after a retry without packing twice', async () => {
	const { xadd, publish } = await notify('reply', {}, true);
	expect(xadd).toHaveBeenCalledTimes(2);
	expect(publish).toHaveBeenCalledExactlyOnceWith('reader', 'notification', expect.objectContaining({ id: '2' }));
});
