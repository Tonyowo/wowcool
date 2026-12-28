/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const tables = ['work_rating', 'work_score_event'];

export class HalfPointWorkScores1798452605263 {
	name = 'HalfPointWorkScores1798452605263';

	async up(queryRunner) {
		// Binary halves are exact and pg returns float8 as a JS number.
		for (const table of tables) {
			await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN score TYPE double precision`);
		}
	}

	async down(queryRunner) {
		// Never silently round a member's rating or rewrite their history.
		await queryRunner.query('LOCK TABLE work_rating, work_score_event IN ACCESS EXCLUSIVE MODE');
		for (const table of tables) {
			const rows = await queryRunner.query(`SELECT 1 FROM "${table}" WHERE score <> trunc(score) LIMIT 1`);
			if (rows.length) throw new Error('Cannot restore integer scores while fractional ratings or events exist.');
		}
		for (const table of tables) {
			await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN score TYPE smallint USING score::smallint`);
		}
	}
}
