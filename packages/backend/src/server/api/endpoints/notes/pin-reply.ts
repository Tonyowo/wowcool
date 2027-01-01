/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { MiNote } from '@/models/Note.js';
import { MiNoteReplyPin } from '@/models/NoteReplyPin.js';
import { isQuote, isRenote } from '@/misc/is-renote.js';
import { QueryService } from '@/core/QueryService.js';
import { NoteEntityService } from '@/core/entities/NoteEntityService.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ApiError } from '../../error.js';

export const meta = {
	tags: ['notes'],
	requireCredential: true,
	prohibitMoved: true,
	kind: 'write:notes',
	limit: { duration: 60000, max: 30 },
	errors: {
		unavailable: {
			message: 'Only the post author can pin a visible direct reply.',
			code: 'REPLY_UNAVAILABLE',
			id: '42851b08-fc9a-42ac-9fe8-06dfd9567ce2',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		noteId: { type: 'string', format: 'misskey:id' },
		replyId: { type: 'string', format: 'misskey:id' },
		pinned: { type: 'boolean' },
	},
	required: ['noteId', 'replyId', 'pinned'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.db) private db: DataSource,
		private queryService: QueryService,
		private noteEntityService: NoteEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const visibleReply = (manager: EntityManager) => {
				const query = manager.createQueryBuilder(MiNote, 'note')
					.innerJoinAndSelect('note.user', 'user')
					.innerJoinAndSelect('note.reply', 'reply', 'reply.userId = :owner AND reply.replyId IS NULL', { owner: me.id })
					.leftJoinAndSelect('note.renote', 'renote')
					.innerJoinAndSelect('reply.user', 'replyUser')
					.leftJoinAndSelect('renote.user', 'renoteUser')
					.where('note.id = :id AND note.replyId = :postId', { id: ps.replyId, postId: ps.noteId });
				this.queryService.generateVisibilityQuery(query, me);
				this.queryService.generateBaseNoteFilteringQuery(query, me);
				this.queryService.generateBlockedUserQueryForNotes(query, me, { outgoing: true });
				return query;
			};

			// Packing may use other connections. Do it before locking the post,
			// then recheck ownership, parentage and visibility inside the transaction.
			if (ps.pinned) {
				const reply = await visibleReply(this.db.manager).getOne();
				if (!reply || (await this.noteEntityService.pack(reply, me)).isHidden) throw new ApiError(meta.errors.unavailable);
			}

			await this.db.transaction(async manager => {
				const post = await manager.findOne(MiNote, {
					where: { id: ps.noteId, userId: me.id, replyId: IsNull() },
					lock: { mode: 'pessimistic_write' },
				});
				if (!post || (isRenote(post) && !isQuote(post))) throw new ApiError(meta.errors.unavailable);
				const pin = { noteId: post.id, replyId: ps.replyId };
				if (!ps.pinned) {
					// A stale tab must not remove a newer choice.
					await manager.delete(MiNoteReplyPin, pin);
					return;
				}

				const reply = await visibleReply(manager).select('note.id').setLock('pessimistic_read', undefined, ['note']).getOne();
				if (!reply) throw new ApiError(meta.errors.unavailable);
				await manager.upsert(MiNoteReplyPin, pin, ['noteId']);
			});
		});
	}
}
