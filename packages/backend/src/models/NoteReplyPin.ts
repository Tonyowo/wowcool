/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { id } from './util/id.js';
import { MiNote } from './Note.js';

@Entity('note_reply_pin')
export class MiNoteReplyPin {
	@PrimaryColumn(id())
	public noteId: string;

	@ManyToOne(() => MiNote, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'noteId', foreignKeyConstraintName: 'FK_reply_pin_post' })
	public note: MiNote;

	@Index('IDX_reply_pin_reply')
	@Column(id())
	public replyId: string;

	@ManyToOne(() => MiNote, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'replyId', foreignKeyConstraintName: 'FK_reply_pin_reply' })
	public reply: MiNote;
}
