/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { IdService } from '@/core/IdService.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { communityPeriods } from '@/misc/community-periods.js';

const value = { type: 'integer', nullable: true, optional: false } as const;
const text = { type: 'string', nullable: false, optional: false } as const;
const count = { type: 'integer', nullable: false, optional: false } as const;
const windowSummary = {
	type: 'object', nullable: false, optional: false,
	properties: {
		signups: count, coverageDays: count, visitors: value, readers: value, repeatVisitors: value,
		retention: {
			type: 'array', nullable: false, optional: false,
			items: {
				type: 'object', nullable: false, optional: false,
				properties: { offset: count, eligible: value, opened: value, missing: count },
			},
		},
	},
} as const;

export const meta = {
	tags: ['admin'], requireCredential: true, requireModerator: true, secure: true,
	limit: { duration: 60000, max: 15 },
	res: {
		type: 'array', optional: false, nullable: false,
		items: {
			type: 'object', optional: false, nullable: false,
			properties: {
				start: text, end: text, version: text, localSignups: count,
				growth: {
					type: 'object', nullable: false, optional: true,
					properties: {
						daily: {
							type: 'array', nullable: false, optional: false,
							items: {
								type: 'object', nullable: false, optional: false,
								properties: { day: text, signups: count, visitors: value },
							},
						},
						week: windowSummary, month: windowSummary,
					},
				},
				covered: { type: 'boolean', nullable: false, optional: false },
				coverageDays: value, periodDays: value, visitors: value, repeatVisitors: value,
				signups: value, mature: value, activated: value, first: value, answered: value,
				eligible: value, opened: value, read: value, posted: value,
				eligible3: value, opened3: value, eligible7: value, opened7: value,
				originals: value, responded: value,
				viewers: value, memberImpressions: value, officialImpressions: value,
				impressions: value, overlaps: value, hides: value, reports: value, batches: value, authors: value,
				entries: value, shown: value, withdrawn: value, disputes: value,
				filed: value, resolved: value, reviewed: value, changed: value, rated: value, helpful: value,
				minutes: value, sampled: value, valid: value, memo: text, decision: text, revision: value,
			},
		},
	},
} as const;

export const paramDef = {
	type: 'object', properties: {}, required: [],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(@Inject(DI.db) db: DataSource, ids: IdService) {
		super(meta, paramDef, async () => communityPeriods(db, ids, Date.now()));
	}
}
