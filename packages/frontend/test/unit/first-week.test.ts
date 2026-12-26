/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import type { entities } from 'misskey-js';
import { canGuide, confirmPublicPost, dailyTopics, finishGuide, postReceipt, receiptInteraction, receiptTopic, interactionKind, weekDay } from '@/utility/first-week.js';

test('seven days from signup, with no guest, future or malformed dates', () => {
	const account = { id: 'a', createdAt: new Date(1000).toISOString() };
	expect(weekDay(account, 999)).toBe(-1);
	expect(weekDay(account, 1000)).toBe(0);
	expect(weekDay(account, 1000 + 7 * 86400000 - 1)).toBe(6);
	expect(weekDay(account, 1000 + 7 * 86400000)).toBe(-1);
	expect(weekDay(null)).toBe(-1);
	expect(weekDay({ ...account, createdAt: '' })).toBe(-1);
});

test('dismissal is per account and kind', () => {
	const account = { id: 'new', createdAt: new Date().toISOString() };
	try {
		expect(canGuide(account, 'like')).toBe(true);
		finishGuide(account, 'like');
		expect(canGuide(account, 'like')).toBe(false);
		expect(canGuide(account, 'reply')).toBe(true);
		expect(canGuide({ ...account, id: 'other' }, 'like')).toBe(true);
	} finally {
		localStorage.removeItem('weekHint:new:like');
	}
});

test('only visible comments and likes from others qualify', () => {
	const kind = (type: string, reaction: string, id = 'other', isHidden = false) =>
		interactionKind({ type, reaction, user: { id }, note: { isHidden, replyId: 'parent' } } as entities.Notification, 'me');
	expect(kind('reaction', '❤️')).toBe('like');
	expect(kind('reaction', '🎉')).toBeNull();
	expect(kind('reaction', '❤', 'me')).toBeNull();
	expect(kind('reply', '')).toBe('reply');
	expect(kind('reply', '', 'other', true)).toBeNull();
	expect(kind('mention', '')).toBeNull();
});

test('the first original post after comments, or a late first post, has one receipt per account', () => {
	const user = { id: 'new', createdAt: new Date().toISOString() };
	const late = { id: 'late', createdAt: new Date(Date.now() - 9 * 86400000).toISOString() };
	const post = { id: 'post', userId: user.id } as entities.Note;
	try {
		expect(postReceipt(user, 0, undefined)).toBeUndefined();
		for (const changes of [{ replyId: 'r' }, { renoteId: 'r' }, { channelId: 'r' }, { userId: 'another' }, { isHidden: true }, { deletedAt: 'removed' }, { user: { isBot: true } }, { user: { verification: { kind: 'official' } } }]) {
			expect(postReceipt(user, 0, { ...post, ...changes } as entities.Note)).toBeUndefined();
		}
		expect(postReceipt(user, 2, post)).toEqual({ inline: false });
		expect(postReceipt(user, 3, post)).toBeUndefined();
		const first = { ...post, userId: late.id };
		expect(postReceipt(late, 3, first)).toBeUndefined();
		expect(postReceipt(late, 0, first)).toEqual({ inline: false });
		expect(postReceipt(late, 0, first)).toBeUndefined();
		expect(canGuide(late, 'topics')).toBe(false);
	} finally {
		for (const { id } of [user, late]) localStorage.removeItem(`weekHint:${id}:published`);
	}
});

test('live activity links only to an unseen direct reply or like on this exact post', () => {
	const link = (item: unknown) => receiptInteraction(item as entities.Notification, 'me', 'post');
	const reply = { type: 'reply', user: { id: 'other' }, note: { id: 'c', replyId: 'post' } };
	const like = { type: 'reaction', user: reply.user, note: { id: 'post' }, reaction: '❤️' };
	expect(link(reply)).toEqual({ kind: 'reply', to: '/notes/post/replies?comment=c' });
	expect(link(like)).toEqual({ kind: 'like', to: '/notes/post/reactions' });
	expect(link({ ...like, note: { id: 'other' } })).toBeNull();
	expect(link({ ...like, reaction: '🎉' })).toBeNull();
	expect(link({ ...reply, note: { id: 'nested', replyId: 'c' } })).toBeNull();
	for (const item of [reply, like]) {
		for (const change of [{ isRead: true }, { user: { id: 'me' } }, { user: { id: 'bot', isBot: true } }, { note: { ...item.note, isHidden: true } }, { note: { ...item.note, deletedAt: 'removed' } }]) {
			expect(link({ ...item, ...change })).toBeNull();
		}
	}
});

test('rotate actual subscriptions without hidden topics or their episode tags', () => {
	const tags = ['a', 'skip', 'b', 'skip_ep1', 'c', 'd'];
	expect(dailyTopics(tags, ['skip'], 0)).toEqual(['a', 'b', 'c']);
	expect(dailyTopics(tags, ['skip'], 1)).toEqual(['d', 'a', 'b']);
	expect(dailyTopics([], [], 2)).toEqual([]);
	expect(dailyTopics(tags, [], -1)).toEqual([]);
});

test('a public receipt links one clear topic, never private or sensitive context', () => {
	const note = { tags: ['摄影'], visibility: 'public', cw: null } as entities.Note;
	expect(receiptTopic(note, [])).toBe('摄影');
	expect(receiptTopic(note, ['摄影'])).toBeNull();
	for (const changes of [{ tags: [] }, { tags: ['摄影', '风景'] }, { tags: ['作品_ep1'] }, { cw: '' }, { hasReplyVisibleContent: true }, { visibility: 'followers' }, { visibility: 'specified' }, { privateAudience: 'self' }, { files: [{ isSensitive: true }] }]) {
		expect(receiptTopic({ ...note, ...changes } as entities.Note, [])).toBeNull();
	}
});

test('post confirmations are limited to one’s own public standalone posts, including repeat posts', () => {
	const account = { id: 'returning', createdAt: new Date(0).toISOString() };
	const note = { id: 'public', userId: account.id, visibility: 'public', user: {} } as entities.Note;
	expect(confirmPublicPost(account, note)).toBe(true);
	expect(confirmPublicPost(account, { ...note, id: 'next' })).toBe(true);
	expect(confirmPublicPost(account, undefined)).toBe(false);
	for (const patch of [
		{ userId: 'other' }, { replyId: 'a' }, { renoteId: 'b' }, { channelId: 'c' }, { visibility: 'followers' },
		{ privateAudience: 'self' }, { isHidden: true }, { deletedAt: '2026-01-01' },
		{ user: { isBot: true } }, { user: { verification: { kind: 'official' } } },
	]) {
		expect(confirmPublicPost(account, { ...note, ...patch } as entities.Note)).toBe(false);
	}
});
