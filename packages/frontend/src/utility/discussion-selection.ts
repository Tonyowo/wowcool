/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { entities } from 'misskey-js';
import { $i } from '@/i.js';
import { miLocalStorage } from '@/local-storage.js';
import { discussionPicks } from '@/utility/discussion-picks.js';
import { canRemember, viewedPosts } from '@/utility/community-history.js';
import { topicNames } from '@/utility/community-topics.js';
import { authorFilter } from '@/utility/author-filter.js';
import { parseEpisode } from '@/utility/watchlist.js';
import { recommendationFeedback } from '@/utility/recommendation-feedback.js';
import { recentDiscovery } from '@/composables/use-discovery-exposure.js';
import { useEventVisibility } from '@/composables/use-event-visibility.js';

export function discussionPreferences() {
	try {
		const saved = miLocalStorage.getItemAsJson(`topicPicks:${$i?.id ?? 'guest'}`);
		return { personalize: !!$i && saved?.personal !== false, hidden: Array.isArray(saved?.hidden) ? topicNames(saved.hidden) : [] };
	} catch {
		return { personalize: false, hidden: [] };
	}
}

export function selectDiscussions(candidates: entities.Note[], list: entities.Note[], { personalize, hidden }: ReturnType<typeof discussionPreferences>) {
	if (!$i || !candidates.length) return [];
	const viewed = viewedPosts(personalize ? $i?.id : undefined);
	if (personalize) for (const id of recentDiscovery()) viewed.add(id);
	// Explicit exclusions still apply when personalization is off.
	const feedback = recommendationFeedback($i.id).items.value;
	for (const item of feedback) viewed.add(item.post);
	const excluded = [...hidden, ...feedback.flatMap(item => item.tag ? [item.tag] : [])];
	const allowed = useEventVisibility();
	const eligible = candidates.filter(post => post.userId !== $i?.id && !viewed.has(post.id) &&
		!post.replyId && !post.renoteId && !post.channelId && !post.user.host && !post.user.isBot &&
		post.user.verification?.kind !== 'official' && !post.tags?.some(tag => parseEpisode(tag)) &&
		canRemember(post) && !authorFilter.excludes(post.userId) && allowed(post));
	return discussionPicks(eligible, { displayed: list, hidden: excluded, limit: 2 });
}
