/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import ms from 'ms';
import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import type { GalleryPostsRepository, UsersRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { RoleService } from '@/core/RoleService.js';
import { postChanged } from '../creation.js';
import { ApiError } from '../../../error.js';

export const meta = {
	tags: ['gallery'],

	requireCredential: true,

	kind: 'write:gallery',

	limit: {
		duration: ms('1hour'),
		max: 300,
	},

	errors: {
		postChanged,
		noSuchPost: {
			message: 'No such post.',
			code: 'NO_SUCH_POST',
			id: 'ae52f367-4bd7-4ecd-afc6-5672fff427f5',
		},

		accessDenied: {
			message: 'Access denied.',
			code: 'ACCESS_DENIED',
			id: 'c86e09de-1c48-43ac-a435-1c7e42ed4496',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		postId: { type: 'string', format: 'misskey:id' },
		expectedUpdatedAt: { type: 'string', maxLength: 32 },
	},
	required: ['postId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.galleryPostsRepository)
		private galleryPostsRepository: GalleryPostsRepository,

		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		private moderationLogService: ModerationLogService,
		private roleService: RoleService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const moderator = await this.roleService.isModerator(me);
			const post = await this.galleryPostsRepository.manager.transaction(async manager => {
				const repository = manager.getRepository(this.galleryPostsRepository.target);
				const current = await repository.findOne({ where: { id: ps.postId }, lock: { mode: 'pessimistic_write' } });
				if (!current) throw new ApiError(meta.errors.noSuchPost);
				if (!moderator && current.userId !== me.id) throw new ApiError(meta.errors.accessDenied);
				if (ps.expectedUpdatedAt != null && ps.expectedUpdatedAt !== current.updatedAt.toISOString()) throw new ApiError(meta.errors.postChanged);
				await repository.delete(current.id);
				return current;
			});

			if (post.userId !== me.id) {
				const user = await this.usersRepository.findOneByOrFail({ id: post.userId });
				this.moderationLogService.log(me, 'deleteGalleryPost', {
					postId: post.id,
					postUserId: post.userId,
					postUserUsername: user.username,
					post,
				});
			}
		});
	}
}
