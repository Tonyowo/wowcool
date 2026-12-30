/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Keep a tombstone on the file. Deleting the last private reference must
// never turn a previously shared URL into an unrestricted download.
export class GuardAttachments1798637522309 {
	name = 'GuardAttachments1798637522309';

	async up(queryRunner) {
		await queryRunner.query('ALTER TABLE drive_file ADD COLUMN "guardAttachment" boolean NOT NULL DEFAULT false');
		await this.installTriggers(queryRunner);
	}

	async installTriggers(queryRunner) {
		await queryRunner.query(`CREATE OR REPLACE FUNCTION mark_attachment() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN
				IF TG_TABLE_NAME IN ('note', 'note_draft') THEN
					UPDATE drive_file SET "guardAttachment" = true WHERE id = ANY(NEW."fileIds") AND NOT "guardAttachment";
				ELSE
					UPDATE drive_file SET "guardAttachment" = true WHERE id = NEW."fileId" AND NOT "guardAttachment";
				END IF;
				RETURN NEW;
			END $$`);
		await queryRunner.query(`CREATE TRIGGER note_attachment AFTER INSERT OR UPDATE OF "fileIds", visibility, "privateAudience" ON note
			FOR EACH ROW WHEN (NEW."userHost" IS NULL AND cardinality(NEW."fileIds") > 0)
			EXECUTE FUNCTION mark_attachment()`);
		await queryRunner.query(`CREATE TRIGGER draft_attachment AFTER INSERT OR UPDATE OF "fileIds" ON note_draft
			FOR EACH ROW WHEN (cardinality(NEW."fileIds") > 0) EXECUTE FUNCTION mark_attachment()`);
		await queryRunner.query(`CREATE TRIGGER chat_attachment AFTER INSERT OR UPDATE OF "fileId" ON chat_message
			FOR EACH ROW WHEN (NEW."fileId" IS NOT NULL) EXECUTE FUNCTION mark_attachment()`);
		await queryRunner.query(`UPDATE drive_file SET "guardAttachment" = true WHERE id IN (
			SELECT unnest("fileIds") FROM note WHERE "userHost" IS NULL AND cardinality("fileIds") > 0
			UNION ALL SELECT unnest("fileIds") FROM note_draft WHERE cardinality("fileIds") > 0
			UNION ALL SELECT "fileId" FROM chat_message WHERE "fileId" IS NOT NULL
		)`);
	}

	async down(queryRunner) {
		await queryRunner.query('DROP TRIGGER draft_attachment ON note_draft');
		await queryRunner.query('DROP TRIGGER chat_attachment ON chat_message');
		await queryRunner.query('DROP TRIGGER note_attachment ON note');
		await queryRunner.query('DROP FUNCTION mark_attachment()');
		await queryRunner.query('ALTER TABLE drive_file DROP COLUMN "guardAttachment"');
	}
}
