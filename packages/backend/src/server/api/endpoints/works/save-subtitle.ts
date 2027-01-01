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
import type { SubtitleChannel } from '@/models/WorkSubtitle.js';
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
const codeField = { type: 'string', maxLength: 32, pattern: '^[a-zA-Z0-9_-]*$' } as const;
const urlField = { ...field, maxLength: 2048 };
export const paramDef = {
	type: 'object',
	properties: {
		id: workIdParam, revision: workIdParam, workId: workIdParam,
		state: { type: 'string', enum: ['public', 'draft', 'hidden'] },
		language: field, format: field, source: field,
		episode: { type: 'integer', minimum: 0, maximum: 99999 },
		version: field, url: urlField,
		note: { type: 'string', maxLength: 500, pattern: '^[^\\u0000]*$' },
		accessCode: codeField,
		channels: {
			type: 'array', minItems: 1, maxItems: 10,
			items: {
				type: 'object', additionalProperties: false,
				properties: { url: urlField, accessCode: codeField, label: field, resolved: { type: 'boolean' } },
				required: ['url'],
			},
		},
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
			let old = ps.id ? await repo.findOne({ where: { id: ps.id, userId: me.id, workId: ps.workId }, lock: { mode: 'pessimistic_write' } }) : null;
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
			if (!work || !supportsSubtitles(work) || !language || !format || !source || episode == null || (work.total > 0 && episode > work.total) ||
				ps.state === 'hidden' || (ps.state === 'draft' && old && old.state !== 'draft') ||
				(ps.state === 'public' && ps.confirmed === false)) {
				throw new ApiError(meta.errors.invalid);
			}
			const standalone = work.total === 1 || work.category === 'film' || work.parent === 'film';
			const key = { userId: me.id, workId: ps.workId, language, format, source };
			const existing = old && old.state !== 'draft' ? old : await repo.findOne({ where: key, lock: { mode: 'pessimistic_write' } });
			// "Publish" can append a new episode to this publisher's exact public
			// edition, never revise an existing entry, draft or withdrawn edition.
			if (!ps.id && !ps.revision && existing?.state === 'public' && ps.state === 'public' &&
				!standalone &&
				!existing.entries.some(e => e.episode === episode)) {
				old = existing;
			}
			if (existing && existing.id !== old?.id) throw new ApiError(meta.errors.conflict);
			if (old && old.state !== 'draft' && (old.language !== language || old.source !== source || old.format !== format)) {
				throw new ApiError(meta.errors.invalid);
			}
			// Keep a primary URL for older clients. A legacy edit replaces only the first channel.
			const previous = old?.entries.find(e => e.episode === episode) ?? (old?.state === 'draft' ? old.entries[0] : undefined);
			// A film can use either legacy episode number (0 or 1), but never append a second entry.
			if (standalone && (episode > 1 && previous?.episode !== episode || old && !previous)) throw new ApiError(meta.errors.invalid);
			const prior: SubtitleChannel[] = previous?.channels ?? (previous ? [{ url: previous.url, accessCode: previous.accessCode }] : []);
			// A legacy preview cannot confirm all links when publishing a draft or restoring an edition.
			if (!ps.channels && old && old.state !== 'public' && old.entries.some(e => (e.channels?.length ?? 0) > 1)) {
				throw new ApiError(meta.errors.conflict);
			}
			const input = ps.channels ?? [{ url: ps.url ?? '', accessCode: ps.accessCode, label: prior[0]?.url === ps.url?.trim() ? prior[0]?.label : undefined }, ...prior.slice(1)];
			const seen = new Set<string>();
			const channels: SubtitleChannel[] = input.map(item => {
				const url = item.url.trim();
				const parsed = URL.parse(url);
				const label = item.label?.trim();
				if (url ? (!/^https:\/\//i.test(url) || /[\s\\]/.test(url) || !parsed || parsed.protocol !== 'https:' ||
					parsed.username || parsed.password || !parsed.hostname.includes('.') || seen.has(parsed.href)) :
					(ps.state !== 'draft' || input.length !== 1)) throw new ApiError(meta.errors.invalid);
				if (parsed) seen.add(parsed.href);
				const same = prior.find(channel => channel.url === url);
				const accessCode = item.accessCode ?? same?.accessCode;
				const reported = same?.reported && accessCode === same.accessCode && !('resolved' in item && item.resolved);
				return { url, ...(accessCode ? { accessCode } : {}), ...(label ? { label } : {}), ...(reported ? { reported: true } : {}) };
			});
			const { url, accessCode } = channels[0];
			if (ps.channels && ((ps.url != null && ps.url.trim() !== url) || (ps.accessCode != null && ps.accessCode !== (accessCode ?? '')))) {
				throw new ApiError(meta.errors.invalid);
			}
			const entries = (old && old.state !== 'draft' ? old.entries : []).filter(e => e.episode !== episode);
			if (entries.length >= 500 || (ps.state === 'public' && entries.some(e => !e.url))) throw new ApiError(meta.errors.invalid);
			const version = ps.version?.trim() || 'v1';
			const note = ps.note?.trim() ?? '';
			// Maintenance on an existing release must not move it above newer episodes or
			// advance the calendar receipt. A new episode or version is a release.
			const maintained = old?.state === 'public' && previous?.version === version ? old : undefined;
			const entry = { episode, version, url, ...(accessCode ? { accessCode } : {}), channels, note, date: maintained && previous ? previous.date : updatedAt.toISOString() };
			if (maintained && previous) {
				if (previous.note === note && channels.length === prior.length && channels.every((item, i) =>
					item.url === prior[i].url && item.accessCode === prior[i].accessCode && item.label === prior[i].label && item.reported === prior[i].reported)) {
					return { id: maintained.id };
				}
				entries.splice(maintained.entries.indexOf(previous), 0, entry);
			} else {
				entries.unshift(entry);
			}
			const id = old?.id ?? randomUUID();
			const data = { ...key, state: ps.state, revision, updatedAt: maintained?.updatedAt ?? updatedAt, entries };
			if (old) await repo.update(id, data);
			else await repo.insert({ id, ...data });
			return { id };
		}));
	}
}
