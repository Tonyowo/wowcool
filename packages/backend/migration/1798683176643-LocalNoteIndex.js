/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isConcurrentIndexMigrationEnabled } from './js/migration-config.js';

const concurrent = isConcurrentIndexMigrationEnabled();

export class LocalNoteIndex1798683176643 {
	name = 'LocalNoteIndex1798683176643';
	transaction = concurrent ? false : undefined;

	async up(queryRunner) {
		if (concurrent) {
			// An interrupted concurrent build can leave an invalid index with the same name.
			const [index] = await queryRunner.query(`SELECT indisvalid FROM pg_index
				WHERE indexrelid = to_regclass('"IDX_note_local_id"') AND indrelid = 'note'::regclass`);
			if (index?.indisvalid) return;
			if (index) await this.down(queryRunner);
		}
		await queryRunner.query(`CREATE INDEX ${concurrent ? 'CONCURRENTLY ' : ''}"IDX_note_local_id" ON "note" ("id") WHERE "userHost" IS NULL`);
	}

	async down(queryRunner) {
		// TypeORM wraps undoLastMigration in a transaction even in "each" mode.
		await queryRunner.query(`DROP INDEX ${concurrent && !queryRunner.isTransactionActive ? 'CONCURRENTLY ' : ''}IF EXISTS "IDX_note_local_id"`);
	}
}
