/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { useNoteReaction } from '@/composables/use-note-reaction.js';
import { i18n } from '@/i18n.js';

const mocks = vi.hoisted(() => ({
	api: vi.fn(), confirm: vi.fn(), alert: vi.fn(), emit: vi.fn(), changed: vi.fn(), sound: vi.fn(), toast: vi.fn(),
}));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/i.js', () => ({ $i: { id: 'me' } }));
vi.mock('@/preferences.js', () => ({ prefer: { s: { confirmOnReact: false } } }));
vi.mock('@/events.js', () => ({ globalEvents: { emit: mocks.changed } }));
vi.mock('@/composables/use-note-capture.js', () => ({ noteEvents: { emit: mocks.emit } }));
vi.mock('@/os.js', () => ({ confirm: mocks.confirm, alert: mocks.alert, toast: mocks.toast }));
vi.mock('@/utility/sound.js', () => ({ playMisskeySfx: mocks.sound }));

afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });

test('a chip and a card share a single confirmed replacement without deleting first', async () => {
	const card = useNoteReaction('a', () => '❤');
	const chip = useNoteReaction('a', () => '❤');
	mocks.confirm.mockResolvedValue({ canceled: false });
	const action = chip.submit('🎉');
	expect(card.likePending.value).toBe(true);
	expect(await card.submit(null)).toBe(false);
	expect(await action).toBe(true);
	expect(card.likePending.value).toBe(false);
	expect(mocks.api.mock.calls).toEqual([['notes/reactions/create', { noteId: 'a', reaction: '🎉', rejectFallback: true }]]);
	expect(mocks.emit.mock.calls.map(call => call[0])).toEqual(['unreacted:a', 'reacted:a']);
	expect(mocks.changed).toHaveBeenCalledWith('myReactionChanged', 'a', '🎉');
});

test('declining, changing during confirmation and invalid emoji never erase the prior reaction', async () => {
	let value = '🎉';
	const card = useNoteReaction('b', () => value);
	mocks.confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValue({ canceled: false });
	await card.submit('❤');
	const stale = card.submit('❤');
	value = '⭐';
	await stale;
	expect(mocks.api).not.toHaveBeenCalled();
	mocks.api.mockRejectedValueOnce({ code: 'REACTION_UNAVAILABLE' });
	await card.submit(':missing:');
	expect(mocks.alert).toHaveBeenCalledWith({ type: 'error', text: i18n.ts._communityContent.reactionUnavailable });
	expect(mocks.emit).not.toHaveBeenCalled();
	expect(mocks.changed).not.toHaveBeenCalled();
});

test('a late HTTP response cannot double-count an echo or replace a newer streamed choice', async () => {
	let value: string | null = null;
	const card = useNoteReaction('c', () => value);
	const echo = card.submit('❤');
	value = '❤';
	expect(await echo).toBe(true);
	expect(mocks.sound).toHaveBeenCalledTimes(1);
	const remove = card.submit(null);
	value = '🎉';
	await remove;
	value = null;
	const late = card.submit('⭐');
	value = '🎉';
	expect(await late).toBe(false);
	expect(mocks.changed).toHaveBeenCalledTimes(1);
	expect(mocks.emit).not.toHaveBeenCalled();
});

test('clicking the same local emoji after confirmation removes it once', async () => {
	const card = useNoteReaction('d', () => ':cat@.:');
	mocks.confirm.mockResolvedValue({ canceled: false });
	await card.submit(':cat:');
	expect(mocks.api.mock.calls).toEqual([['notes/reactions/delete', { noteId: 'd' }]]);
	expect(mocks.changed).toHaveBeenCalledWith('myReactionChanged', 'd', null);
});

test('a lost response verifies the selected reaction once while a second card stays locked', async () => {
	const card = useNoteReaction('lost', () => null);
	const read = Promise.withResolvers<unknown>();
	mocks.api.mockRejectedValueOnce(new TypeError('network')).mockReturnValueOnce(read.promise);
	const write = card.submit(':cat:');
	await Promise.resolve();
	expect(card.likePending.value).toBe(true);
	expect(await useNoteReaction('lost', () => null).submit('❤')).toBe(false);
	read.resolve({ id: 'lost', myReaction: ':cat@.:' });
	expect(await write).toBe(true);
	expect(mocks.api.mock.calls.map(call => call[0])).toEqual(['notes/reactions/create', 'notes/show']);
	expect(mocks.emit).toHaveBeenCalledOnce();
	expect(mocks.alert).not.toHaveBeenCalled();
	expect(card.likePending.value).toBe(false);
});

test('lost removal accepts an explicit empty state but never an incomplete response', async () => {
	const card = useNoteReaction('remove', () => '❤');
	mocks.api.mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce({ id: 'remove' });
	await card.submit(null);
	expect(mocks.emit).not.toHaveBeenCalled();
	expect(mocks.alert).toHaveBeenCalledOnce();
	mocks.api.mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce({ id: 'remove', reactionCount: 0 });
	await card.submit(null);
	expect(mocks.emit).toHaveBeenCalledExactlyOnceWith('unreacted:remove', { userId: 'me', reaction: '❤' });
	expect(mocks.api.mock.calls.map(call => call[0])).toEqual(['notes/reactions/delete', 'notes/show', 'notes/reactions/delete', 'notes/show']);
});

test('a lost removal can be confirmed when other readers still have reactions', async () => {
	const card = useNoteReaction('others', () => '❤');
	mocks.api.mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce({
		id: 'others', reactions: { '❤': 2, '🎉': 1 }, reactionCount: 3,
	});
	await card.submit(null);
	expect(mocks.api.mock.calls.map(call => call[0])).toEqual(['notes/reactions/delete', 'notes/show']);
	expect(mocks.emit).toHaveBeenCalledExactlyOnceWith('unreacted:others', { userId: 'me', reaction: '❤' });
	expect(mocks.alert).not.toHaveBeenCalled();
});

test.each([
	{ reactionCount: 2 },
	{ reactionCount: 2, reactions: { '❤': 1 } },
	{ reactionCount: 2, reactions: { '❤': 2 }, myReaction: '❤' },
	{ reactionCount: 2, reactions: { '❤': 2 }, isHidden: true },
])('a failed removal never clears the heart on insufficient evidence %j', async summary => {
	const card = useNoteReaction('uncertain', () => '❤');
	mocks.api.mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce({ id: 'uncertain', ...summary });
	await card.submit(null);
	expect(mocks.emit).not.toHaveBeenCalled();
	expect(mocks.alert).toHaveBeenCalledOnce();
});

test('a newer streamed emoji takes precedence over a late verification', async () => {
	let value: string | null = null;
	const card = useNoteReaction('stream', () => value);
	mocks.api.mockRejectedValueOnce({ code: 'ALREADY_REACTED' }).mockResolvedValueOnce({ id: 'stream', myReaction: '❤' });
	const write = card.submit('❤');
	value = '⭐';
	expect(await write).toBe(false);
	expect(mocks.changed).not.toHaveBeenCalled();
	expect(mocks.emit).not.toHaveBeenCalled();
});

test('offline reactions do not submit and a concurrent removal reconciles without another write', async () => {
	const card = useNoteReaction('offline', () => '❤');
	vi.stubGlobal('navigator', { onLine: false });
	await card.submit(null);
	expect(mocks.api).not.toHaveBeenCalled();
	expect(mocks.toast).toHaveBeenCalledOnce();
	vi.unstubAllGlobals();
	mocks.api.mockRejectedValueOnce({ code: 'NOT_REACTED' });
	await card.submit(null);
	expect(mocks.api).toHaveBeenCalledOnce();
	expect(mocks.changed).toHaveBeenCalledWith('myReactionChanged', 'offline', null);
});
