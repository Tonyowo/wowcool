/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { ApiError } from '@/server/api/error.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { QUEUE_TYPES, QueueService } from '@/core/QueueService.js';

export const meta = {
	tags: ['admin'],

	requireCredential: true,
	requireAdmin: true,
	kind: 'write:admin:queue',
	errors: {
		stateChanged: {
			message: 'The job is no longer in the requested state.',
			code: 'QUEUE_JOB_STATE_CHANGED',
			id: 'd683c27c-14fb-44ed-bc3a-02647b38d4b2',
			httpStatusCode: 409,
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		queue: { type: 'string', enum: QUEUE_TYPES },
		jobId: { type: 'string' },
		expectedState: { type: 'string', enum: ['failed', 'delayed'] },
	},
	required: ['queue', 'jobId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private moderationLogService: ModerationLogService,
		private queueService: QueueService,
	) {
		super(meta, paramDef, async (ps, me) => {
			if (!await this.queueService.queueRetryJob(ps.queue, ps.jobId, ps.expectedState)) {
				throw new ApiError(meta.errors.stateChanged);
			}
		});
	}
}
