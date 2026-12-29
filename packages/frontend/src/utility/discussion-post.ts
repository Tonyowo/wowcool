/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { parseEpisode } from './watchlist.js';
import type { Category } from './interest-directory.js';
import { findWork } from './interest-directory.js';
import { i18n } from '@/i18n.js';

export function discussionLabel(tag: string) {
	const part = parseEpisode(tag);
	return part ? part.work + ' · ' + i18n.tsx._watchlist.episode({ n: part.number }) : tag;
}

export function discussionPost(tag: string, accountId: string, parent?: string, episode?: number) {
	return {
		initialCw: episode ? i18n.tsx._watchlist.episode({ n: episode }) + ' · ' + i18n.ts._portfolio.spoiler : undefined,
		initialHashtags: (parent ? '#' + parent + ' ' : '') + '#' + tag,
		localDraftKey: `topic:${encodeURIComponent(tag)}:${accountId}`,
	};
}

// The setup shortcut bypasses the topic page, so restore its episode warning
// and parent tag here too. An exact catalog title takes priority over a suffix.
export function starterDiscussionPost(tag: string, accountId: string, categories: Category[] = []) {
	const match = findWork(categories, tag);
	if (match) return discussionPost(tag, accountId, match.character ? match.tags[0] : undefined);
	const part = parseEpisode(tag);
	return discussionPost(tag, accountId, part?.work, part?.number);
}

// A discussion link points to the original note, even when it locates a reply.
export function pastedNoteId(text: string, site: string): string | undefined {
	if (!text.startsWith(site + '/notes/') || /\s/u.test(text)) return;
	return /^\/notes\/([a-zA-Z0-9_-]{1,64})(?:\/(?:replies|renotes|reactions))?\/?(?:[?#].*)?$/u.exec(text.slice(site.length))?.[1];
}
