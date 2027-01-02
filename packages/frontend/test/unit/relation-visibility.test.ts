/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import type { entities } from 'misskey-js';
import { isFollowersVisibleForMe, isFollowingVisibleForMe } from '@/utility/isFfVisibleForMe.js';

const viewer = vi.hoisted(() => ({ id: 'viewer', isModerator: false, isAdmin: false }));
vi.mock('@/i.js', () => ({ $i: viewer }));

test('only following the owner grants followers-only access, independently for each list', () => {
	const owner = { id: 'owner', followingVisibility: 'private', followersVisibility: 'followers', isFollowed: true } as entities.UserDetailed;
	expect(isFollowersVisibleForMe(owner)).toBe(false);
	owner.isFollowing = true;
	expect(isFollowersVisibleForMe(owner)).toBe(true);
	expect(isFollowingVisibleForMe(owner)).toBe(false);
	expect(isFollowingVisibleForMe({ ...owner, followingVisibility: 'public' })).toBe(true);
	expect(isFollowingVisibleForMe({ id: 'unknown' } as entities.UserDetailed)).toBe(false);
	expect(isFollowingVisibleForMe({ ...owner, id: viewer.id })).toBe(true);
	for (const block of [{ isBlocking: true }, { isBlocked: true }]) {
		const blocked = { ...owner, ...block, followingVisibility: 'public' as const };
		expect(isFollowersVisibleForMe(blocked)).toBe(false);
		expect(isFollowingVisibleForMe(blocked)).toBe(false);
	}
	viewer.isModerator = true;
	expect(isFollowersVisibleForMe({ ...owner, isBlocked: true })).toBe(true);
	expect(isFollowingVisibleForMe(owner)).toBe(true);
});
