/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { entities } from 'misskey-js';
import { $i } from '@/i.js';
import { miLocalStorage } from '@/local-storage.js';
import { discussionPicks, includeViewedCopies } from '@/utility/discussion-picks.js';
import { canRemember } from '@/utility/community-history.js';
import { topicNames } from '@/utility/community-topics.js';
import { authorFilter } from '@/utility/author-filter.js';
import { parseEpisode } from '@/utility/watchlist.js';
import { recommendationFeedback } from '@/utility/recommendation-feedback.js';
import { useEventVisibility } from '@/composables/use-event-visibility.js';

export function discussionPreferences() {
	try {
		const saved = miLocalStorage.getItemAsJson(`topicPicks:${$i?.id ?? 'guest'}`);
		return { personalize: !!$i && saved?.personal !== false, hidden: Array.isArray(saved?.hidden) ? topicNames(saved.hidden) : [] };
	} catch {
		return { personalize: false, hidden: [] };
	}
}

export function selectDiscussions(candidates: entities.Note[], list: entities.Note[], { personalize, hidden }: ReturnType<typeof discussionPreferences>, topics: readonly string[] | undefined, recent: ReadonlySet<string>) {
	if (!$i || !candidates.length) return [];
	const viewed = new Set(personalize ? recent : []);
	// Explicit exclusions still apply when personalization is off.
	const feedback = recommendationFeedback($i.id).items.value;
	for (const item of feedback) viewed.add(item.post);
	const excluded = [...hidden, ...feedback.flatMap(item => item.tag ? [item.tag] : [])];
	const allowed = useEventVisibility();
	const seen = includeViewedCopies(candidates, viewed);
	const eligible = candidates.filter(post => post.userId !== $i?.id && !seen.has(post.id) &&
		!post.replyId && !post.renoteId && !post.channelId && !post.user.host && !post.user.isBot &&
		post.user.verification?.kind !== 'official' && !post.tags?.some(tag => parseEpisode(tag)) &&
		canRemember(post) && !authorFilter.excludes(post.userId) && allowed(post));
	if (personalize && topics?.length) {
		const preferred = new Set(topics);
		const match = (post: entities.Note) => Number(post.tags?.some(tag => preferred.has(tag)) ?? false);
		eligible.sort((a, b) => match(b) - match(a));
	}
	return discussionPicks(eligible, { displayed: list, hidden: excluded, limit: 2 });
}

// A reply may belong to a previously read post. Respect explicit exclusions
// without discarding it just because the original post was viewed.
export function discussionToResume(rows: entities.NotesDiscussionUpdatesResponse, prefs: ReturnType<typeof discussionPreferences>, published: string) {
	if (!$i || !prefs.personalize || !rows.length) return null;
	const feedback = recommendationFeedback($i.id).items.value;
	const excluded = new Set([...prefs.hidden, ...feedback.flatMap(item => item.tag ? [item.tag] : [])]);
	return rows.find(({ participated, note }) => participated && note.id !== published &&
		!note.privateAudience && canRemember(note) && !authorFilter.excludes(note.userId) &&
		!feedback.some(item => item.post === note.id) &&
		!note.tags?.some(tag => parseEpisode(tag) || excluded.has(tag.normalize('NFKC').toLowerCase()))) ?? null;
}
