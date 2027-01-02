/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { QueryService } from '@/core/QueryService.js';
import { RoleService } from '@/core/RoleService.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import type { UserProfilesRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';

export const meta = {
	requireCredential: false,

	res: {
		type: 'array',
		items: {
			ref: 'Achievement',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		userId: { type: 'string', format: 'misskey:id' },
	},
	required: ['userId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.userProfilesRepository)
		private userProfilesRepository: UserProfilesRepository,
		private queryService: QueryService,
		private roleService: RoleService,
	) {
		super(meta, paramDef, async (ps, me, token) => {
			if (me && me.id !== ps.userId && await this.queryService.hasBlockBetween(ps.userId, me.id) && !await this.roleService.isModerator(me)) return [];
			const profile = await this.userProfilesRepository.findOneByOrFail({ userId: ps.userId });

			if ((!token && me?.id === ps.userId) || !profile.honorSettings?.hidden.length) return profile.achievements;
			const hidden = new Set(profile.honorSettings.hidden);
			return profile.achievements.filter(item => !hidden.has(item.name));
		});
	}
}
