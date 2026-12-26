/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { entities } from 'misskey-js';
import { notePage } from '@@/js/note.js';
import { miLocalStorage } from '@/local-storage.js';
import { isLikeReaction } from '@/utility/like-reaction.js';
import { replyLocation } from '@/utility/community-content.js';
import { canRemember } from '@/utility/community-history.js';

type Account = { id: string; createdAt: string };
type Hint = 'published' | 'reply' | 'like' | 'topics';

export function weekDay(account: Account | null, now = Date.now()) {
	const day = account ? Math.floor((now - Date.parse(account.createdAt)) / 86400000) : -1;
	return day >= 0 && day < 7 ? day : -1;
}

export function canGuide(account: Account | null, hint: Hint) {
	if (!account || weekDay(account) < 0) return false;
	return unseenHint(account, hint);
}

function unseenHint(account: Account, hint: Hint) {
	try {
		return !miLocalStorage.getItem(`weekHint:${account.id}:${hint}`);
	} catch {
		return false;
	}
}

function isOwnPost(account: Account, note: entities.Note | undefined): note is entities.Note {
	return !!note?.id && note.userId === account.id && !note.isHidden && !note.deletedAt &&
		!note.replyId && !note.renoteId && !note.channelId && !note.user?.isBot && note.user?.verification?.kind !== 'official';
}

// A repeat post gets a short confirmation, without replaying the first-week guide.
export function confirmPublicPost(account: Account, note: entities.Note | undefined) {
	return isOwnPost(account, note) && note.visibility === 'public' && !note.privateAudience;
}

// notesCount includes comments. In the first week, only an actual standalone
// post consumes the acknowledgement. A late first post still qualifies.
export function postReceipt(account: Account, count: number, note: entities.Note | undefined) {
	if (!isOwnPost(account, note)) return;
	if (weekDay(account) < 0 && !(count === 0 && Date.parse(account.createdAt) <= Date.now())) return;
	if (!unseenHint(account, 'published')) return;
	finishGuide(account, 'published');
	return { inline: false };
}

export function finishGuide(account: Account, hint: Hint) {
	try {
		miLocalStorage.setItem(`weekHint:${account.id}:${hint}`, '1');
	} catch { /* A storage restriction must not interrupt posting or marking notifications read. */ }
}

export function interactionKind(item: entities.Notification, id: string) {
	if (item.type !== 'reply' && item.type !== 'reaction') return null;
	if (item.user.id === id || item.user.isBot || item.note.isHidden || item.note.deletedAt) return null;
	if (item.type === 'reply' && item.note.replyId) return 'reply';
	if (item.type === 'reaction' && isLikeReaction(item.reaction)) return 'like';
	return null;
}

export function receiptInteraction(item: entities.Notification, accountId: string, postId: string) {
	if (item.isRead || (item.type !== 'reply' && item.type !== 'reaction')) return null;
	const kind = interactionKind(item, accountId);
	if (kind === 'reply' && item.note.replyId === postId) {
		return { kind, to: replyLocation(postId, item.note.id) } as const;
	}
	if (kind === 'like' && item.note.id === postId) {
		return { kind, to: notePage(item.note) + '/reactions' } as const;
	}
	return null;
}

export function dailyTopics(tags: readonly string[], hidden: readonly string[], day: number) {
	if (day < 0) return [];
	const eligible = tags.filter(tag => !hidden.includes(tag) && !hidden.includes(tag.replace(/_ep[1-9][0-9]{0,3}$/u, '')));
	const start = eligible.length > 3 ? day * 3 % eligible.length : 0;
	return eligible.slice(start).concat(eligible.slice(0, start)).slice(0, 3);
}

// The receipt must never reveal protected topics or suggest a different episode.
export function receiptTopic(note: entities.Note, hidden: readonly string[]) {
	if (!canRemember(note) || note.privateAudience ||
		note.tags?.some(tag => /_ep\d+$/iu.test(tag))) return null;
	const tags = [...new Set(note.tags ?? [])];
	return tags.length === 1 && !hidden.includes(tags[0]) ? tags[0] : null;
}
