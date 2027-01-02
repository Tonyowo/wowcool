/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { parse } from 'mfm-js';
import type { discussionScore } from '@/utility/community-growth.js';
import type { IPaginator } from '@/utility/paginator.js';
import { topicName } from '@/utility/community-topics.js';
import { miLocalStorage } from '@/local-storage.js';

// Match the API's maxLength (Unicode code points). Selection offsets still use UTF-16.
export function postTextLength(text: string): number {
	return Array.from(text).length;
}

export function recentTopics(userId: string, append: string[] = []): string[] {
	try {
		const key = `recentTopics:${userId}` as const;
		const saved: unknown = miLocalStorage.getItemAsJson(key);
		const history = Array.isArray(saved) ? saved.filter(value => typeof value === 'string') : [];
		const topics = [...new Set([...append, ...history])].slice(0, 20);
		if (append.length) miLocalStorage.setItemAsJson(key, topics);
		return topics;
	} catch {
		return [];
	}
}

type Comment = Parameters<typeof discussionScore>[0];

// The selected reply has its own loading, missing and error states. Never
// fall back to an older copy from the paginated list in any of those states.
export function otherComments<T extends { id: string }>(items: readonly T[], selectedId?: string) {
	return selectedId ? items.filter(item => item.id !== selectedId) : items;
}

export function orderComments<T extends Comment>(items: readonly T[], hot: boolean) {
	if (!hot) return items;
	// A long back-and-forth should not bury independently appreciated comments.
	const score = (item: T) => item.reactionCount + (item.hasReplyVisibleContent ? 0 : Math.min(3, item.repliesCount));
	return items.toSorted((a, b) => score(b) - score(a));
}

// Keep the paginator's chronological items and cursors intact. A direct
// link reserves a separate slot even while its target is still loading.
export function discussionComments<T extends Comment & { id: string }>(items: readonly T[], hot: boolean, pin?: T | null, selectedId?: string) {
	const rest = otherComments(items, selectedId);
	if (!pin || pin.id === selectedId) return orderComments(rest, hot);
	return [rest.find(item => item.id === pin.id) ?? pin, ...orderComments(otherComments(rest, pin.id), hot)];
}

// Only the dedicated topic field accepts list separators. Keep punctuation in post text intact.
export function splitTopics(input: string) {
	// A pasted work title may include a season or chapter separated by spaces.
	return input.replace(/》(?=《)/gu, '》 ')
		.replace(/《([^《》]+)》/gu, (original, title: string) => title.replace(/[\s,，、；]+/gu, '') || original)
		.split(/[\s,，、；]+/u).filter(Boolean);
}

export function bodyTopicNames(text: string) {
	const used = new Set<string>();
	if (text.includes('#')) {
		for (const node of parse(text)) {
			if (node.type === 'hashtag') used.add(node.props.hashtag.normalize('NFKC').toLowerCase());
		}
	}
	return used;
}

export function appendTopics(text: string, input: string) {
	if (!input.trim()) return text;
	// Only deduplicate the appended tags. Never rewrite body text, URLs or code samples.
	const used = bodyTopicNames(text);
	const tags = splitTopics(input).map(tag => tag.replace(/^[#＃]/u, '').replace(/[#＃]$/u, '').normalize('NFKC')).filter(tag => {
		const key = topicName(tag);
		if (!key) return !!tag;
		if (used.has(key)) return false;
		used.add(key);
		return true;
	});
	if (!tags.length) return text;
	// Keep a restored draft's standalone work URL eligible for card rendering.
	const separator = /(?:^|\n)https?:\/\/[^/\s]+\/works\/[\w-]+$/u.test(text) ? '\n' : /\S$/u.test(text) ? ' ' : '';
	return text + separator + tags.map(tag => '#' + tag).join(' ');
}

export function isTallImage({ width, height }: { width?: number | null; height?: number | null }) {
	return width != null && height != null && width > 0 && Number.isFinite(height) && height >= width * 2;
}

// Once the last visible entry is removed, the pager has no cursor or
// "Load more" button. Refill from the first remaining record in that case.
export function removeActivityNote(paginator: Pick<IPaginator<{ note: { id: string } }>, 'items' | 'removeItem' | 'canFetchOlder' | 'canFetchNewer' | 'order' | 'reload'>, noteId: string) {
	const item = paginator.items.value.find(entry => entry.note.id === noteId);
	if (!item) return;
	paginator.removeItem(item.id);
	const more = paginator.order.value === 'oldest' ? paginator.canFetchNewer : paginator.canFetchOlder;
	if (!paginator.items.value.length && more.value) void paginator.reload();
}

export function replyLocation(parentId: string, id: string) {
	return '/notes/' + encodeURIComponent(parentId) + '/replies?comment=' + encodeURIComponent(id);
}
