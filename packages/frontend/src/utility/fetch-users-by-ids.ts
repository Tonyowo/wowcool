/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as Misskey from 'misskey-js';
import { misskeyApi } from '@/utility/misskey-api.js';

// users/show の userIds で一度に指定できる件数
const MAX_USER_IDS_PER_REQUEST = 100;

/**
 * users/show の userIds の上限を超える件数でも取得できるよう、分割して取得する。
 * 結果は userIds の順序を保つ (存在しないユーザーは含まれない)
 */
export async function fetchUsersByIds(userIds: string[]): Promise<Misskey.entities.UserDetailed[]> {
	const users: Misskey.entities.UserDetailed[] = [];
	for (let i = 0; i < userIds.length; i += MAX_USER_IDS_PER_REQUEST) {
		const ids = userIds.slice(i, i + MAX_USER_IDS_PER_REQUEST);
		users.push(...await misskeyApi('users/show', { userIds: ids }));
	}
	return users;
}
