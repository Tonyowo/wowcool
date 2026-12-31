/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import type { Redis } from 'ioredis';
import type { IdService } from '@/core/IdService.js';
import type { HttpRequestService } from '@/core/HttpRequestService.js';
import { WorkSyncService } from '@/core/WorkSyncService.js';
import { StatusError } from '@/misc/status-error.js';

test('work sync reports only the stage and safe error category to the queue', async () => {
	const failure = new StatusError('private upstream request URL', 429);
	const db = { getRepository: () => ({ findBy: async () => [] }) } as unknown as DataSource;
	const redis = { set: vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(null) } as unknown as Redis;
	const service = new WorkSyncService(db, {} as HttpRequestService, redis, { gen: () => 'since' } as unknown as IdService);
	await expect(service.run()).rejects.toMatchObject({
		message: 'Work synchronization failed (news/HTTP 429)',
		errors: [failure],
	});
	await expect(service.run()).resolves.toBeUndefined();
});
