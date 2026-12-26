/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class CommunityExposure1798301084028 {
    name = 'CommunityExposure1798301084028'

    async up(queryRunner) {
        await queryRunner.query(`ALTER TABLE "community_pulse"
            ADD COLUMN "memberImpressions" integer NOT NULL DEFAULT '0',
            ADD COLUMN "officialImpressions" integer NOT NULL DEFAULT '0'`);
    }

    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE "community_pulse"
            DROP COLUMN "officialImpressions",
            DROP COLUMN "memberImpressions"`);
    }
}
