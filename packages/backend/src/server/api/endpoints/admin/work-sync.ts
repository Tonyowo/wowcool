/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { WorkSyncService } from '@/core/WorkSyncService.js';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { DI } from '@/di-symbols.js';
import { catalogueCategory } from '@/misc/work-catalogue.js';
import { MiWorkSync, providers } from '@/models/WorkSync.js';

const count = { type: 'number', optional: false, nullable: false } as const;
const metric = { ...count, optional: true } as const;
const string = { type: 'string', optional: false, nullable: false } as const;

export const meta = {
	tags: ['works'],
	requireCredential: true,
	requireAdmin: true,
	kind: 'read:admin:meta',
	res: {
		type: 'array', optional: false, nullable: false,
		items: {
			type: 'object', optional: false, nullable: false,
			properties: {
				provider: { ...string, enum: providers },
				onDemand: { type: 'boolean', optional: false, nullable: false },
				enabled: { type: 'boolean', optional: false, nullable: false },
				queued: count, hours: count, published: count, pending: count, incomplete: count,
				keywords: string,
				nextRun: { ...string, nullable: true },
				history: {
					type: 'array', optional: false, nullable: false,
					items: {
						type: 'object', optional: false, nullable: false,
						properties: { archiveChecked: metric, archiveAdded: metric, requested: metric, archiveRejected: metric, archiveYear: metric, archiveOffset: metric, candidates: metric, known: metric, review: metric, rejected: metric, at: string, added: count, updated: count, skipped: count, failed: count, schedules: { ...count, optional: true }, scheduleFailed: { ...count, optional: true } },
					},
				},
			},
		},
	},
} as const;

export const paramDef = { type: 'object', properties: {}, required: [] } as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.db) private db: DataSource,
		private sync: WorkSyncService,
	) {
		super(meta, paramDef, async () => {
			const queued = await this.sync.archiveCount().catch(() => 0);
			const rows = await this.db.manager.find(MiWorkSync);
			const [summary] = await this.db.query(`
				SELECT count(*) FILTER (WHERE w."matchState" IN ('single','separate'))::int AS published,
					count(*) FILTER (WHERE w."matchState" = 'pending')::int AS pending,
					count(*) FILTER (WHERE w."matchState" IN ('single','separate') AND
						(w.year = 0 OR w.cover = '' OR trim(w.description) = ''))::int AS incomplete
				FROM community_work w WHERE w.visible AND ${catalogueCategory('w')} IS NOT NULL
			`);
			return providers.map(provider => {
				const row = rows.find(item => item.provider === provider);
				return {
					queued: provider === 'neodb' ? queued : 0, published: Number(summary.published), pending: Number(summary.pending), incomplete: Number(summary.incomplete),
					provider, onDemand: row?.onDemand ?? false, enabled: row?.enabled ?? false, hours: row?.hours ?? 6,
					keywords: row?.keywords ?? '', nextRun: row?.enabled ? row.nextRun.toISOString() : null,
					history: row?.history.map(({ retry, ...entry }) => entry) ?? [],
				};
			});
		});
	}
}
