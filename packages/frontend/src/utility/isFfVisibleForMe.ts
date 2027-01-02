/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as Misskey from 'misskey-js';
import { $i } from '@/i.js';

export function isProfileRestricted(user: Pick<Misskey.entities.UserDetailed, 'isBlocking' | 'isBlocked'>): boolean {
	return !!(user.isBlocking || (user.isBlocked && !$i?.isAdmin && !$i?.isModerator));
}

export function isFollowingVisibleForMe(user: Misskey.entities.UserDetailed): boolean {
	if ($i && ($i.id === user.id || $i.isAdmin || $i.isModerator)) return true;
	if (isProfileRestricted(user)) return false;

	return user.followingVisibility === 'public' || (user.followingVisibility === 'followers' && !!$i && user.isFollowing === true);
}
export function isFollowersVisibleForMe(user: Misskey.entities.UserDetailed): boolean {
	if ($i && ($i.id === user.id || $i.isAdmin || $i.isModerator)) return true;
	if (isProfileRestricted(user)) return false;

	return user.followersVisibility === 'public' || (user.followersVisibility === 'followers' && !!$i && user.isFollowing === true);
}
