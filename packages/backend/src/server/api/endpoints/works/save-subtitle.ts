/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ApiError } from '@/server/api/error.js';
import { MiUser } from '@/models/User.js';
import { MiCommunityWork } from '@/models/CommunityWork.js';
import { MiWorkSubtitle } from '@/models/WorkSubtitle.js';
import { supportsSubtitles } from '@/misc/work-catalogue.js';
import { workIdParam } from '@/misc/work-ratings.js';
import { RoleService } from '@/core/RoleService.js';

export const meta = {
	tags: ['works'],
	requireCredential: true,
	secure: true,
	prohibitMoved: true,
	limit: { duration: 60000, max: 30 },
	errors: {
		denied: { message: 'Subtitle publishing unavailable.', code: 'SUBTITLE_DENIED', id: 'aef3e196-42d4-434f-b2b4-ffdc6518a0cc' },
		conflict: { message: 'Edition exists or changed.', code: 'SUBTITLE_CONFLICT', id: 'bb803a7d-df31-47b8-97f3-7ee52395ddef' },
		invalid: { message: 'Invalid work or release.', code: 'INVALID_SUBTITLE', id: '7c0d1c36-4ad8-40cd-9ef0-23d5e6422d4d' },
	},
	res: { type: 'object', properties: { id: { type: 'string', optional: false, nullable: false } } },
} as const;

const field = { type: 'string', maxLength: 32, pattern: '^[^\\u0000-\\u001f\\u007f]*$' } as const;
export const paramDef = {
	type: 'object',
	properties: {
		id: workIdParam, revision: workIdParam, workId: workIdParam,
		state: { type: 'string', enum: ['public', 'draft', 'hidden'] },
		language: field, format: field, source: field,
		episode: { type: 'integer', minimum: 0, maximum: 99999 },
		version: field, url: { ...field, maxLength: 2048 },
		note: { type: 'string', maxLength: 500, pattern: '^[^\\u0000]*$' },
		accessCode: { type: 'string', maxLength: 32, pattern: '^[a-zA-Z0-9_-]*$' },
		// Legacy clients can explicitly cancel confirmation. Current clients publish via state.
		confirmed: { type: 'boolean' },
	},
	required: ['workId', 'state'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(@Inject(DI.db) db: DataSource, roles: RoleService) {
		super(meta, paramDef, async (ps, me) => db.transaction(async manager => {
			// Serialize writes with verification changes and duplicate edition creation.
			const author = await manager.findOne(MiUser, { where: { id: me.id }, lock: { mode: 'pessimistic_write' } });
			if (!author?.verification?.kind || !author.verification.canPublishSubtitles || author.host || author.isSuspended || author.isDeleted ||
				!(await roles.getUserPolicies(me.id)).canPublicNote) throw new ApiError(meta.errors.denied);
			const repo = manager.getRepository(MiWorkSubtitle);
			let old = ps.id ? await repo.findOneBy({ id: ps.id, userId: me.id, workId: ps.workId }) : null;
			if (ps.id && (!old || old.revision !== ps.revision)) throw new ApiError(meta.errors.conflict);
			const revision = randomUUID();
			const updatedAt = new Date();
			if (old && old.state === 'public' && ps.state === 'hidden') {
				await repo.update(old.id, { state: 'hidden', revision, updatedAt });
				return { id: old.id };
			}
			const work = await manager.findOneBy(MiCommunityWork, { id: ps.workId, visible: true, matchState: In(['single', 'separate']) });
			const language = ps.language?.trim();
			const format = ps.format?.trim();
			const source = ps.source?.trim();
			const episode = ps.episode;
			const url = ps.url?.trim() ?? '';
			const link = URL.parse(url);
			if (!work || !supportsSubtitles(work) || !language || !format || !source || episode == null || (work.total > 0 && episode > work.total) ||
				ps.state === 'hidden' || (ps.state === 'draft' && old && old.state !== 'draft') ||
				(ps.state === 'public' && (ps.confirmed === false || !url)) ||
				(url && (!/^https:\/\//i.test(url) || /\s/.test(url) || !link || link.protocol !== 'https:' || link.username || link.password || !link.hostname.includes('.')))) {
				throw new ApiError(meta.errors.invalid);
			}
			const key = { userId: me.id, workId: ps.workId, language, format, source };
			const existing = await repo.findOneBy(key);
			// "Publish" can append a new episode to this publisher's exact public
			// edition, never revise an existing entry, draft or withdrawn edition.
			if (!ps.id && !ps.revision && existing?.state === 'public' && ps.state === 'public' &&
				work.total !== 1 && work.category !== 'film' && work.parent !== 'film' &&
				!existing.entries.some(e => e.episode === episode)) {
				old = existing;
			}
			if (existing && existing.id !== old?.id) throw new ApiError(meta.errors.conflict);
			if (old && old.state !== 'draft' && (old.language !== language || old.source !== source || old.format !== format)) {
				throw new ApiError(meta.errors.invalid);
			}
			// Old clients omit accessCode. Preserve it for an unchanged link only.
			const previous = old?.entries.find(e => e.episode === episode);
			const accessCode = ps.accessCode ?? (previous?.url === url ? previous.accessCode : undefined);
			const entries = (old && old.state !== 'draft' ? old.entries : []).filter(e => e.episode !== episode);
			if (entries.length >= 500 || (ps.state === 'public' && entries.some(e => !e.url))) throw new ApiError(meta.errors.invalid);
			const version = ps.version?.trim() || 'v1';
			const note = ps.note?.trim() ?? '';
			if (old?.state === 'public' && old.entries.some(e => e.episode === episode && e.version === version && e.url === url && (e.accessCode ?? '') === (accessCode ?? '') && e.note === note)) {
				return { id: old.id };
			}
			entries.unshift({ episode, version, url, ...(accessCode ? { accessCode } : {}), note, date: updatedAt.toISOString() });
			const id = old?.id ?? randomUUID();
			const data = { ...key, state: ps.state, revision, updatedAt, entries };
			if (old) await repo.update(id, data);
			else await repo.insert({ id, ...data });
			return { id };
		}));
	}
}
