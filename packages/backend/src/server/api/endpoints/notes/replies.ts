/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import type { NotesRepository } from '@/models/_.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { QueryService } from '@/core/QueryService.js';
import { NoteEntityService } from '@/core/entities/NoteEntityService.js';
import { MiNoteReplyPin } from '@/models/NoteReplyPin.js';
import { DI } from '@/di-symbols.js';

export const meta = {
	tags: ['notes'],

	requireCredential: false,

	res: {
		type: 'array',
		optional: false, nullable: false,
		items: {
			type: 'object',
			optional: false, nullable: false,
			ref: 'Note',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		noteId: { type: 'string', format: 'misskey:id' },
		pinnedOnly: { type: 'boolean', default: false },
		targetId: { type: 'string', format: 'misskey:id' },
		sinceId: { type: 'string', format: 'misskey:id' },
		untilId: { type: 'string', format: 'misskey:id' },
		sinceDate: { type: 'integer' },
		untilDate: { type: 'integer' },
		limit: { type: 'integer', minimum: 1, maximum: 100, default: 10 },
	},
	required: ['noteId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,

		private noteEntityService: NoteEntityService,
		private queryService: QueryService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const query = this.notesRepository.createQueryBuilder('note');
			if (!ps.pinnedOnly) this.queryService.makePaginationQuery(query, ps.sinceId, ps.untilId, ps.sinceDate, ps.untilDate);
			query
				.andWhere('note.replyId = :replyId', { replyId: ps.noteId })
				.innerJoinAndSelect('note.user', 'user')
				.leftJoinAndSelect('note.reply', 'reply')
				.leftJoinAndSelect('note.renote', 'renote')
				.leftJoinAndSelect('reply.user', 'replyUser')
				.leftJoinAndSelect('renote.user', 'renoteUser');

			// Locate an off-page reply under this parent using the same visibility rules.
			if (!ps.pinnedOnly && ps.targetId) query.andWhere('note.id = :targetId', { targetId: ps.targetId });

			this.queryService.generateVisibilityQuery(query, me);
			this.queryService.generateBaseNoteFilteringQuery(query, me);

			// Resolve the pin independently of chronological cursors and under the
			// same (or stricter) visibility rules as a regular reply.
			if (ps.pinnedOnly) {
				query.innerJoin(MiNoteReplyPin, 'pin', 'pin.noteId = reply.id AND pin.replyId = note.id')
					.andWhere('reply.replyId IS NULL');
				if (me) this.queryService.generateBlockedUserQueryForNotes(query, me, { outgoing: true });
				else this.queryService.generateUgcVisibilityQueryForVisitor(query);
			}
			const timeline = await query.limit(ps.limit).getMany();

			const replies = await this.noteEntityService.packMany(timeline, me);
			if (ps.pinnedOnly) return replies.filter(reply => !reply.isHidden && reply.reply && !reply.reply.isHidden);
			return ps.targetId ? replies.filter(reply => !reply.isHidden) : replies;
		});
	}
}
