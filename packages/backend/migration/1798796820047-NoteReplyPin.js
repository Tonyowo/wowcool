/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class NoteReplyPin1798796820047 {
	name = 'NoteReplyPin1798796820047';

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "note_reply_pin" (
			"noteId" varchar(32) PRIMARY KEY,
			"replyId" varchar(32) NOT NULL,
			CONSTRAINT "FK_reply_pin_post" FOREIGN KEY ("noteId") REFERENCES "note"("id") ON DELETE CASCADE,
			CONSTRAINT "FK_reply_pin_reply" FOREIGN KEY ("replyId") REFERENCES "note"("id") ON DELETE CASCADE
		)`);
		await queryRunner.query('CREATE INDEX "IDX_reply_pin_reply" ON "note_reply_pin" ("replyId")');
	}

	async down(queryRunner) {
		await queryRunner.query('DROP TABLE "note_reply_pin"');
	}
}
