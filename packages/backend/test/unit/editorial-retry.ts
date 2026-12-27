/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomUUID } from 'node:crypto';
import { Queue, Worker } from 'bullmq';
import { expect, test, vi } from 'vitest';
import { baseQueueOptions, baseWorkerOptions, QUEUE } from '@/queue/const.js';
import { loadConfig } from '@/config.js';
import { PublishingCooldown } from '@/core/NoteCreateService.js';
import { PostScheduledNoteProcessorService } from '@/queue/processors/PostScheduledNoteProcessorService.js';

function setup() {
	const draft = { id: 'one', userId: 'author', revision: 1, user: { isSuspended: false, isDeleted: false, movedToUri: null as string | null }, scheduledAt: new Date(), isActuallyScheduled: true, text: 'original' };
	const query = { where: vi.fn().mockReturnThis(), andWhere: vi.fn().mockReturnThis(), getExists: vi.fn().mockResolvedValue(false) };
	const update = vi.fn().mockResolvedValue({ affected: 1 });
	const remove = vi.fn().mockResolvedValue({});
	const publish = vi.fn().mockResolvedValue({ id: 'published' });
	const notify = vi.fn();
	const processor = new PostScheduledNoteProcessorService(
		{ findOne: async () => draft, delete: remove, update, manager: { createQueryBuilder: () => query } } as never,
		{ fetchAndCreate: publish } as never,
		{ createNotification: notify } as never,
		{ logger: { createSubLogger: () => ({}) } } as never,
	);
	return { draft, processor, publish, notify, remove, update, query };
}

test('a scheduled post survives two cooldowns and worker restart with one completion', async () => {
	const { processor, publish, notify, remove } = setup();
	const name = randomUUID();
	const config = loadConfig();
	const queue = new Queue(name, baseQueueOptions(config, QUEUE.POST_SCHEDULED_NOTE));
	const start = () => new Worker(name, job => processor.process(job), baseWorkerOptions(config, QUEUE.POST_SCHEDULED_NOTE));
	let worker = start();
	try {
		publish.mockRejectedValueOnce(new PublishingCooldown(Date.now())).mockRejectedValueOnce(new PublishingCooldown(Date.now()));
		const job = await queue.add('post', { noteDraftId: 'one' });
		await vi.waitFor(async () => expect(await job.getState()).toBe('delayed'), { timeout: 3000 });
		await worker.close();
		expect(notify).not.toHaveBeenCalled();
		expect(remove).not.toHaveBeenCalled();
		expect((await queue.getJob(job.id!))?.data.revision).toBe(1);
		worker = start();
		await vi.waitFor(async () => expect(await job.getState()).toBe('completed'), { timeout: 6000 });
		expect(publish).toHaveBeenCalledTimes(3);
		for (const args of publish.mock.calls) expect(args[1].text).toBe('original');
		expect(notify).toHaveBeenCalledTimes(1);
		expect(notify.mock.calls[0][1]).toBe('scheduledNotePosted');
		expect(remove).toHaveBeenCalledTimes(1);
	} finally {
		await worker.close();
		await queue.obliterate({ force: true });
		await queue.close();
	}
}, 12000);

test('a delayed job respects edits, cancellation and suspension', async () => {
	const { processor, draft, publish, notify } = setup();
	const run = () => processor.process({ data: { noteDraftId: draft.id, revision: 1 } } as never);
	draft.isActuallyScheduled = false;
	await run();
	draft.isActuallyScheduled = true;
	draft.revision++;
	await run();
	expect(notify).not.toHaveBeenCalled();
	draft.revision--;
	draft.user.isSuspended = true;
	await run();
	expect(notify.mock.calls[0][1]).toBe('scheduledNotePostFailed');
	expect(publish).not.toHaveBeenCalled();
});

test.each(['suspended', 'moved', 'restricted'])('a %s account keeps its draft without a stale schedule', async status => {
	const { processor, draft, publish, notify, remove, update, query } = setup();
	draft.user.isSuspended = status === 'suspended';
	if (status === 'moved') draft.user.movedToUri = 'https://example.org/@other';
	if (status === 'restricted') query.getExists.mockResolvedValue(true);
	await processor.process({ data: { noteDraftId: draft.id, revision: 1 } } as never);
	expect(publish).not.toHaveBeenCalled();
	expect(remove).not.toHaveBeenCalled();
	expect(update).toHaveBeenCalledWith({
		id: draft.id, userId: draft.userId, revision: 1, isActuallyScheduled: true, scheduledAt: draft.scheduledAt,
	}, { revision: 2, isActuallyScheduled: false, scheduledAt: null });
	expect(notify).toHaveBeenCalledExactlyOnceWith(draft.userId, 'scheduledNotePostFailed', { noteDraftId: draft.id });
});

test('a deleted account and a concurrently rescheduled draft get no stale failure notice', async () => {
	const { processor, draft, publish, notify, update, remove } = setup();
	const run = () => processor.process({ data: { noteDraftId: draft.id, revision: 1 } } as never);
	draft.user.isDeleted = true;
	await run();
	expect(update).not.toHaveBeenCalled();
	draft.user.isDeleted = false;
	draft.user.isSuspended = true;
	update.mockResolvedValueOnce({ affected: 0 });
	await run();
	expect(update).toHaveBeenCalledTimes(1);
	expect(publish).not.toHaveBeenCalled();
	expect(remove).not.toHaveBeenCalled();
	expect(notify).not.toHaveBeenCalled();
});
