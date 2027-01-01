/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { publicWorkSubtitle } from '@/misc/public-work-subtitle.js';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { MiWorkSubtitle } from '@/models/WorkSubtitle.js';
import { catalogueCategory } from '@/misc/work-catalogue.js';
import { workIdParam } from '@/misc/work-ratings.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';

// Only expose an available slot to the owner. Episode zero is a batch.
function nextEpisode(work: MiWorkSubtitle['work'], entries: MiWorkSubtitle['entries']) {
	if (work.total === 1 || work.category === 'film' || work.parent === 'film' || entries.length >= 500) return undefined;
	const used = new Set(entries.map(e => e.episode));
	for (let n = 1; n <= Math.min(work.total || 99999, 99999); n++) {
		if (!used.has(n)) return n;
	}
	return used.has(0) ? undefined : 0;
}

const text = { type: 'string', optional: false, nullable: false } as const;
const number = { type: 'integer', optional: false, nullable: false } as const;

export const meta = {
	tags: ['works'],
	requireCredential: true,
	secure: true,
	limit: { duration: 60000, max: 120 },
	res: {
		type: 'array', items: {
			type: 'object', properties: {
				id: text, revision: text, state: text, updatedAt: text, reportedEpisode: { ...number, optional: true },
				language: text, format: text, source: text, latest: number, nextEpisode: { ...number, optional: true }, selectedEpisode: { ...number, optional: true },
				work: { type: 'object', optional: false, nullable: false, properties: {
					id: text, title: text, cover: text, category: text, parent: text, mediaInfo: { ...text, optional: true }, year: number, total: number,
				} },
				user: { type: 'object', ref: 'UserLite', optional: false, nullable: false },
				entries: { type: 'array', optional: false, nullable: false, items: {
					type: 'object', properties: { episode: number, version: text, url: text, accessCode: { ...text, optional: true }, note: text, date: text,
						channels: { type: 'array', optional: false, nullable: false, items: {
							type: 'object', optional: false, nullable: false, properties: {
								url: text, accessCode: { ...text, optional: true }, label: { ...text, optional: true },
								reported: { type: 'boolean', optional: true, nullable: false },
							},
						} },
					},
				} },
			},
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		id: workIdParam, workId: workIdParam, mine: { type: 'boolean' },
		episode: { type: 'integer', minimum: 1, maximum: 99999 },
		state: { type: 'string', enum: ['public', 'draft', 'hidden'] },
		offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 },
	},
	required: [],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(@Inject(DI.db) db: DataSource, users: UserEntityService) {
		super(meta, paramDef, async (ps, me) => {
			if (!ps.mine && !ps.id && !ps.workId) return [];
			const query = db.getRepository(MiWorkSubtitle).createQueryBuilder('s')
				.innerJoinAndSelect('s.work', 'w')
				.innerJoin('s.user', 'u')
				.where('u.host IS NULL AND NOT u."isDeleted" AND NOT u."isSuspended"')
				.andWhere('w.visible AND w."matchState" IN (\'single\', \'separate\')')
				.andWhere(`${catalogueCategory('w')} IS DISTINCT FROM 'game'`)
				.setParameter('viewer', me.id);
			if (ps.mine) {
				query.andWhere('s.userId = :viewer');
				if (ps.state) query.andWhere('s.state = :state', { state: ps.state });
			} else {
				query.andWhere(publicWorkSubtitle(':viewer'));
			}
			if (ps.workId) query.andWhere('s.workId = :workId', { workId: ps.workId });
			if (ps.id) query.andWhere('s.id = :id', { id: ps.id });
			const rows = await query.orderBy('s.updatedAt', 'DESC').addOrderBy('s.id', 'DESC').offset(ps.offset).limit(20).getMany();
			const members = await users.packMany([...new Set(rows.map(row => row.userId))], me, { schema: 'UserLite' });
			return rows.map(({ id, state, revision, language, format, source, updatedAt, work, userId, entries }) => ({
				id, state, revision, language, format, source, updatedAt: updatedAt.toISOString(),
				work: { id: work.id, title: work.title, cover: work.cover, category: work.category, parent: work.parent, mediaInfo: work.mediaInfo, year: work.year, total: work.total },
				user: members.find(u => u.id === userId)!,
				latest: entries.some(e => !e.episode) ? 0 : Math.max(...entries.map(e => e.episode)),
				nextEpisode: userId === me.id && state === 'public' ? nextEpisode(work, entries) : undefined,
				selectedEpisode: ps.episode && entries.some(e => e.episode === ps.episode) ? ps.episode : undefined,
				reportedEpisode: ps.mine ? entries.find(e => e.channels?.some(link => link.reported))?.episode : undefined,
				entries: ps.id ? entries.map(e => ({
					...e,
					channels: (e.channels ?? [{ url: e.url, accessCode: e.accessCode }]).map(({ url, accessCode, label, reported }) =>
						({ url, accessCode, label, reported: userId === me.id ? reported : undefined })),
				})) : [],
			}));
		});
	}
}
