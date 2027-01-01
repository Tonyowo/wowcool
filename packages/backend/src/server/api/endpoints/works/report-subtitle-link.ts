/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ApiError } from '@/server/api/error.js';
import { MiWorkSubtitle } from '@/models/WorkSubtitle.js';
import { catalogueCategory } from '@/misc/work-catalogue.js';
import { publicWorkSubtitle } from '@/misc/public-work-subtitle.js';
import { workIdParam } from '@/misc/work-ratings.js';

export const meta = {
	tags: ['works'], requireCredential: true, secure: true, prohibitMoved: true,
	limit: { duration: 3600000, max: 20 },
	errors: {
		conflict: { message: 'Link changed or unavailable.', code: 'SUBTITLE_CONFLICT', id: '71862e88-446c-49cf-80e6-65d22011f8c8' },
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		id: workIdParam, revision: workIdParam,
		episode: { type: 'integer', minimum: 0, maximum: 99999 },
		index: { type: 'integer', minimum: 0, maximum: 9 },
	},
	required: ['id', 'revision', 'episode', 'index'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(@Inject(DI.db) db: DataSource) {
		super(meta, paramDef, async (ps, me) => db.transaction(async manager => {
			// Serialize feedback with edits. Never fetch the URL, change its visibility
			// or expose who reported it. The edition revision fixes the channel order.
			const repo = manager.getRepository(MiWorkSubtitle);
			const row = await repo.createQueryBuilder('s')
				.innerJoin('s.work', 'w')
				.innerJoin('s.user', 'u')
				.where('s.id = :id AND s.revision = :revision AND s.userId <> :viewer', { id: ps.id, revision: ps.revision, viewer: me.id })
				.andWhere('u.host IS NULL AND NOT u."isDeleted" AND NOT u."isSuspended"')
				.andWhere('w.visible AND w."matchState" IN (\'single\', \'separate\')')
				.andWhere(`${catalogueCategory('w')} IS DISTINCT FROM 'game'`)
				.andWhere(publicWorkSubtitle(':viewer'))
				.setLock('pessimistic_write', undefined, ['s'])
				.getOne();
			const entry = row?.entries.find(e => e.episode === ps.episode);
			if (!row || !entry) throw new ApiError(meta.errors.conflict);
			entry.channels ??= [{ url: entry.url, accessCode: entry.accessCode }];
			const channel = entry.channels[ps.index];
			if (!channel) throw new ApiError(meta.errors.conflict);
			if (channel.reported) return;
			channel.reported = true;
			await repo.update(row.id, { entries: row.entries });
		}));
	}
}
