/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ErrorCode } from 'bullmq';
import { expect, test, vi } from 'vitest';
import type { MiLocalUser } from '@/models/User.js';
import { QueueService } from '@/core/QueueService.js';
import type { ModerationLogService } from '@/core/ModerationLogService.js';
import Clear, { meta as clearMeta } from '@/server/api/endpoints/admin/queue/clear.js';
import Remove, { meta as removeMeta } from '@/server/api/endpoints/admin/queue/remove-job.js';
import Promote, { meta as promoteMeta } from '@/server/api/endpoints/admin/queue/promote-jobs.js';
import Retry, { meta as retryMeta } from '@/server/api/endpoints/admin/queue/retry-job.js';

const user = { id: 'admin' } as MiLocalUser;

function setup() {
	const log = vi.fn().mockResolvedValue(undefined);
	const change = vi.fn();
	const moderation = { log } as unknown as ModerationLogService;
	const queue = {
		queueClear: change, queuePromoteJobs: change, queueRetryJob: change, queueRemoveJob: change,
	} as unknown as QueueService;
	return { moderation, queue, change, log };
}

test.each([
	[Clear, clearMeta, { queue: 'db', state: 'wait' }],
	[Promote, promoteMeta, { queue: 'deliver' }],
	[Remove, removeMeta, { queue: 'inbox', jobId: '14' }],
	[Retry, retryMeta, { queue: 'system', jobId: '15' }],
] as const)('admin queue operations wait for completion and propagate errors: %o', async (Operation, meta, params) => {
	const { moderation, queue, change } = setup();
	expect(meta).toMatchObject({ requireAdmin: true, requireCredential: true, kind: 'write:admin:queue' });
	const endpoint = new Operation(moderation, queue);
	const pending = Promise.withResolvers<void>();
	change.mockReturnValueOnce(pending.promise);
	const finished = vi.fn();
	const result = endpoint.exec(params, user, null).then(finished);
	await Promise.resolve();
	expect(change).toHaveBeenCalledOnce();
	expect(finished).not.toHaveBeenCalled();
	pending.reject(new Error('operation failed'));
	await expect(result).rejects.toThrow('operation failed');
});

test('the clear audit trail distinguishes an incomplete batch from a successful clear', async () => {
	const { moderation, queue, change, log } = setup();
	const endpoint = new Clear(moderation, queue);
	const scope = { queue: 'db', state: '*' };
	change.mockRejectedValueOnce(new Error('batch stopped'));
	await expect(endpoint.exec(scope, user, null)).rejects.toThrow('batch stopped');
	expect(log).toHaveBeenCalledWith(user, 'clearQueue', { ...scope, incomplete: true });
	await endpoint.exec(scope, user, null);
	expect(log).toHaveBeenLastCalledWith(user, 'clearQueue', scope);
});

function retryEndpoint(job: object | undefined) {
	const queue = Object.assign(Object.create(QueueService.prototype) as QueueService, {
		systemQueue: { getJob: vi.fn().mockResolvedValue(job) },
	});
	return new Retry(setup().moderation, queue);
}

test.each([
	['delayed', 'delayed', 'promote'],
	['failed', 'failed', 'retry'],
	['delayed', undefined, 'promote'],
	['failed', undefined, 'retry'],
	['failed', 'delayed', null],
	['delayed', 'failed', null],
	['active', 'delayed', null],
	['completed', 'failed', null],
	['missing', 'failed', null],
] as const)('jobs in state %s and an expected state of %s only allow %s', async (current, expectedState, operation) => {
	const job = { getState: vi.fn().mockResolvedValue(current), retry: vi.fn(), promote: vi.fn() };
	const endpoint = retryEndpoint(current === 'missing' ? undefined : job);
	const action = endpoint.exec({ queue: 'system', jobId: '15', expectedState }, user, null);
	if (operation == null) {
		await expect(action).rejects.toMatchObject({ code: 'QUEUE_JOB_STATE_CHANGED' });
	} else {
		await action;
	}
	expect(job.retry).toHaveBeenCalledTimes(operation === 'retry' ? 1 : 0);
	expect(job.promote).toHaveBeenCalledTimes(operation === 'promote' ? 1 : 0);
});

test.each([
	['delayed', ErrorCode.JobNotInState],
	['failed', ErrorCode.JobNotExist],
	['delayed', 'ECONNRESET'],
] as const)('only a BullMQ state conflict is reported as a stale action for %s and %s', async (expectedState, code) => {
	const error = Object.assign(new Error('operation failed'), { code });
	const act = vi.fn().mockRejectedValue(error);
	const endpoint = retryEndpoint({ getState: vi.fn().mockResolvedValue(expectedState), retry: act, promote: act });
	const action = endpoint.exec({ queue: 'system', jobId: '16', expectedState }, user, null);
	if (code === 'ECONNRESET') {
		await expect(action).rejects.toBe(error);
	} else {
		await expect(action).rejects.toMatchObject({ code: 'QUEUE_JOB_STATE_CHANGED' });
	}
	expect(act).toHaveBeenCalledOnce();
});
