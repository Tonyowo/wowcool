/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ApiError } from '@/server/api/error.js';
import { AbuseReportService } from '@/core/AbuseReportService.js';

export const meta = {
	tags: ['admin'],

	requireCredential: true,
	requireModerator: true,
	prohibitMoved: true,
	limit: { duration: 60000, max: 60 },
	kind: 'write:admin:resolve-abuse-user-report',

	errors: {
		noteChanged: {
			message: 'The moderation note has changed.',
			code: 'MODERATION_NOTE_CHANGED',
			id: '6d7a2e63-139a-49c1-98e3-b1e303d09699',
			httpStatusCode: 409,
		},
		noSuchAbuseReport: {
			message: 'No such abuse report.',
			code: 'NO_SUCH_ABUSE_REPORT',
			id: '15f51cf5-46d1-4b1d-a618-b35bcbed0662',
			kind: 'server',
			httpStatusCode: 404,
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		reportId: { type: 'string', format: 'misskey:id' },
		moderationNote: { type: 'string', maxLength: 8192, pattern: '^[^\\u0000]*$' },
		previousNote: { type: 'string', maxLength: 8192 },
	},
	required: ['reportId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(private abuseReportService: AbuseReportService) {
		super(meta, paramDef, async (ps, me) => {
			const result = await this.abuseReportService.update(ps.reportId, ps, me);
			if (result === 'unavailable') throw new ApiError(meta.errors.noSuchAbuseReport);
			if (result === 'conflict') throw new ApiError(meta.errors.noteChanged);
		});
	}
}
