/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { i18n } from '@/i18n.js';
import { attachmentLabel, broadcastBody, chatTimeBreak, continuesChatSender, mentionsEveryone, formatChatMessagePreviewText, shouldShowChatHistorySenderSubline } from '@/utility/chat-system-event-text.js';

test('marks the start of a conversation, idle gaps and local midnight', () => {
	const first = '2026-02-02T12:00:00';
	expect(chatTimeBreak(first)).toBe(true);
	expect(chatTimeBreak('2026-02-02T12:04:59', first)).toBe(false);
	expect(chatTimeBreak('2026-02-02T12:05:00', first)).toBe(true);
	expect(chatTimeBreak('2026-02-03T00:00:01', '2026-02-02T23:59:59')).toBe(true);
	expect(chatTimeBreak('2026-02-02T11:59:59', first)).toBe(true);
});

describe('chat excerpts', () => {
	test('keeps the line break between a quotation and a named link', () => {
		expect(formatChatMessagePreviewText({ text: '> hello\n[album](https://example.org/album)' })).toBe('> hello\nalbum');
	});

	test('keeps bare links and code but abbreviates named links in captions', () => {
		const link = '[周末相册](https://example.org/album?day=1)';
		const url = 'https://example.org/2';
		expect(formatChatMessagePreviewText({ text: link + ' ' + url, file: { type: 'image/jpeg' } })).toBe('[' + i18n.ts.image + '] 周末相册 ' + url);
		const code = '\x60' + link + '\x60';
		expect(formatChatMessagePreviewText({ text: code })).toBe(code);
	});
});

describe('shouldShowChatHistorySenderSubline', () => {
	test('returns false for group system events to avoid duplicate actor labels', () => {
		expect(shouldShowChatHistorySenderSubline({
			type: 'system',
			toRoomId: 'room-a',
			fromUser: {
				username: 'hkevin_hzh',
				name: 'hkevin_hzh',
			},
			systemEvent: {
				type: 'member_joined',
			},
		})).toBe(false);
	});

	test('returns true for regular group messages from a user', () => {
		expect(shouldShowChatHistorySenderSubline({
			type: 'text',
			toRoomId: 'room-a',
			fromUser: {
				username: 'alice',
				name: 'Alice',
			},
			text: 'hello',
		})).toBe(true);
	});

	test('returns false for direct messages', () => {
		expect(shouldShowChatHistorySenderSubline({
			type: 'text',
			toRoomId: null,
			fromUser: {
				username: 'alice',
			},
			text: 'hello',
		})).toBe(false);
	});
});

test('attachment labels match the conversation preview with and without a caption', () => {
	for (const [type, label] of [['image/png', i18n.ts.image], ['video/mp4', i18n.ts.video], ['text/plain', i18n.ts.file]]) {
		expect(attachmentLabel(type)).toBe(label);
		expect(formatChatMessagePreviewText({ file: { type } })).toBe(label);
		expect(formatChatMessagePreviewText({ file: { type }, text: 'sample' })).toBe(`[${label}] sample`);
	}
});

describe('broadcast mentions', () => {
	test.each(['全体成员', '全員', '全體成員', '全员', 'All', 'EVERYONE'])('recognizes @%s without repeating the prefix', token => {
		expect(mentionsEveryone(`@${token} 明天见`)).toBe(true);
		expect(broadcastBody(`  @${token}\u3000明天见 :wave:`)).toBe('明天见 :wave:');
		expect(broadcastBody(`@${token}`)).toBe('');
	});
	test('preserves inline mentions and similar usernames', () => {
		expect(mentionsEveryone('再见 @all！')).toBe(true);
		expect(broadcastBody('再见 @all！')).toBe('再见 @all！');
		expect(mentionsEveryone('foo@all @allen @全员集合')).toBe(false);
		expect(broadcastBody('@allen 你好')).toBe('@allen 你好');
	});
});

describe('chat sender continuity', () => {
	const a = { fromUserId: 'a', toRoomId: 'r', text: '好呀', createdAt: '2026-09-11T14:12:00Z' };
	const b = { ...a, createdAt: '2026-09-11T14:12:59Z' };

	test('only joins adjacent short messages in the same minute', () => {
		expect(continuesChatSender(b, a)).toBe(true);
		expect(continuesChatSender(a, b)).toBe(false);
		expect(continuesChatSender({ ...b, createdAt: '2026-09-11T14:13:00Z' }, b)).toBe(false);
	});

	test.each([
		{ fromUserId: 'b' }, { toRoomId: 'other' }, { mentionAll: true }, { replyId: 'reply' },
		{ fileId: 'img' }, { text: '一行\n两行' }, { text: '字'.repeat(121) }, { type: 'system', systemEvent: { type: 'join' } },
	])('restores sender context around %o', change => {
		expect(continuesChatSender({ ...b, ...change }, a)).toBe(false);
		expect(continuesChatSender(b, { ...a, ...change })).toBe(false);
	});
});
