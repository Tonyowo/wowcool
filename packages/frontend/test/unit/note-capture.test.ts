/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { note } from '../../.storybook/fakes.js';
import { noteEvents, useNoteCapture } from '@/composables/use-note-capture.js';
import type { ReactiveNoteData } from '@/composables/use-note-capture.js';

const mocks = vi.hoisted(() => ({
	api: vi.fn(), poll: () => {},
	stream: { send: vi.fn(), on: vi.fn(), off: vi.fn() },
}));
vi.mock('@@/js/interval.js', () => ({ createVisibilityAwareInterval: (fn: () => void) => { mocks.poll = fn; } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/stream.js', () => ({ useStream: () => mocks.stream }));
vi.mock('@/i.js', () => ({ $i: { id: 'me' } }));
vi.mock('@/store.js', () => ({ store: { s: { realtimeMode: false } } }));
vi.mock('@/preferences.js', () => ({ prefer: { s: { pollingInterval: 3 } } }));

afterEach(() => {
	cleanup();
	mocks.api.mockReset();
});

function mountCapture(myReaction: string | null, reactions: Record<string, number>) {
	let state!: ReturnType<typeof useNoteCapture>;
	render({
		setup() {
			const reactionCount = Object.values(reactions).reduce((total, count) => total + count, 0);
			const target = { ...note('post'), createdAt: new Date().toISOString(), myReaction, reactions, reactionCount };
			state = useNoteCapture({ note: target, parentNote: null });
			return {};
		},
		template: '<div/>',
	});
	return state;
}

function capture(myReaction: string | null, reactions: Record<string, number>): ReactiveNoteData {
	return mountCapture(myReaction, reactions).$note;
}

test('reconnecting reconciles a missed reaction and clears a removed one even if others still like the post', () => {
	const { $note, prepareRefresh } = mountCapture(null, {});
	const target = { ...note('post'), myReaction: '❤️', reactions: { '❤': 1, '❤️': 1 }, reactionCount: 2 };
	prepareRefresh()(target);
	expect($note.myReaction).toBe('❤');
	expect($note.reactions).toEqual({ '❤': 2 });
	prepareRefresh()({ ...target, myReaction: undefined, reactions: { '❤': 1 }, reactionCount: 1 });
	expect($note.myReaction).toBeNull();
	expect($note.reactionCount).toBe(1);
});

test('a late detail recheck cannot undo a new interaction or a subsequent refresh', () => {
	const { $note, prepareRefresh } = mountCapture(null, {});
	const stale = prepareRefresh();
	noteEvents.emit('reacted:post', { userId: 'me', reaction: '❤' });
	const empty = { ...note('post'), myReaction: null, reactions: {}, reactionCount: 0 };
	stale(empty);
	expect($note.myReaction).toBe('❤');
	const previous = prepareRefresh();
	prepareRefresh()({ ...empty, myReaction: ':cat:', reactions: { ':cat:': 1 }, reactionCount: 1 });
	previous(empty);
	expect($note.myReaction).toBe(':cat@.:');
	expect($note.reactionCount).toBe(1);
});

test.each([
	['❤️', '❤'],
	['❤︎', '❤'],
	[':cat:', ':cat@.:'],
	[':cat+1:', ':cat+1@.:'],
	[':cat-1:', ':cat-1@.:'],
	['❤️‍🔥', '❤️‍🔥'],
])('normalizes %s consistently on the card and detail page without duplicate counts', (original, normalized) => {
	const card = capture(original, { [original]: 1 });
	const detail = capture(normalized, { [normalized]: 1 });
	noteEvents.emit('reacted:post', { userId: 'me', reaction: normalized });
	for (const state of [card, detail]) {
		expect(state.myReaction).toBe(normalized);
		expect(state.reactionCount).toBe(1);
		expect(state.reactions).toEqual({ [normalized]: 1 });
	}
	noteEvents.emit('unreacted:post', { userId: 'me', reaction: original });
	for (const state of [card, detail]) {
		expect(state.myReaction).toBeNull();
		expect(state.reactionCount).toBe(0);
		expect(state.reactions).toEqual({});
	}
});

test('a delayed background poll cannot undo the visible result of a newer tap', async () => {
	const snapshot = Promise.withResolvers<unknown>();
	mocks.api.mockReturnValueOnce(snapshot.promise);
	const card = capture(null, {});
	mocks.poll();
	expect(mocks.api).toHaveBeenCalledOnce();
	noteEvents.emit('reacted:post', { userId: 'me', reaction: '❤️' });
	snapshot.resolve([{ id: 'post', reactions: {}, reactionEmojis: {} }]);
	await snapshot.promise;
	expect(card.reactions).toEqual({ '❤': 1 });
	expect(card.reactionCount).toBe(1);
	mocks.api.mockResolvedValueOnce([{ id: 'post', reactions: { '❤️': 1, '❤': 1 }, reactionEmojis: {} }]);
	mocks.poll();
	await Promise.resolve();
	expect(card.reactions).toEqual({ '❤': 2 });
	expect(card.reactionCount).toBe(2);
});

test('a late removal after a replacement preserves one reaction per reader', () => {
	const card = capture('❤', { '❤': 1 });
	noteEvents.emit('reacted:post', { userId: 'other', reaction: '❤' });
	noteEvents.emit('reacted:post', { userId: 'other', reaction: '🎉' });
	noteEvents.emit('unreacted:post', { userId: 'other', reaction: '❤' });
	expect(card.reactions).toEqual({ '❤': 1, '🎉': 1 });
	expect(card.myReaction).toBe('❤');
	expect(card.reactionCount).toBe(2);
});

test('late subscriptions from opening a reply or repost menu are released on unmount', () => {
	let subscribe!: () => void;
	const view = render({
		setup() {
			subscribe = useNoteCapture({ note: note('old'), parentNote: null, forceCapture: true }).subscribe;
			return {};
		},
		template: '<div/>',
	});
	expect(mocks.stream.send).not.toHaveBeenCalled();
	subscribe();
	subscribe();
	view.unmount();
	subscribe();
	expect(mocks.stream.send.mock.calls).toEqual([['sr', { id: 'old' }], ['un', { id: 'old' }]]);
	expect(mocks.stream.off.mock.calls).toEqual(mocks.stream.on.mock.calls);
});
