/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { $i } from '@/i.js';
import { miLocalStorage } from '@/local-storage.js';
import { topicNames } from '@/utility/community-topics.js';

export function discussionPreferences() {
	try {
		const saved = miLocalStorage.getItemAsJson(`topicPicks:${$i?.id ?? 'guest'}`);
		return { personalize: !!$i && saved?.personal !== false, hidden: Array.isArray(saved?.hidden) ? topicNames(saved.hidden) : [] };
	} catch {
		return { personalize: false, hidden: [] };
	}
}
