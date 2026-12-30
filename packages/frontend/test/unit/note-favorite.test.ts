/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import MkFavoriteIcon from '@/components/MkFavoriteIcon.vue';
import { changeFavorite, useNoteFavorite, vObserveFavorite } from '@/composables/use-note-favorite.js';

const mocks = vi.hoisted(() => ({ api: vi.fn(), toast: vi.fn(), emit: vi.fn(), alert: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/utility/achievements.js', () => ({ claimAchievement: vi.fn() }));
vi.mock('@/events.js', () => ({ globalEvents: { emit: mocks.emit } }));
vi.mock('@/os.js', () => ({ toast: mocks.toast, alert: mocks.alert }));

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

describe('private favorites', () => {
	test('does not query each rendered note and shares pending state and results', async () => {
		const card = useNoteFavorite('first');
		const detail = useNoteFavorite('first');
		expect(mocks.api).not.toHaveBeenCalled();
		mocks.api.mockResolvedValueOnce({ isFavorited: false });
		const task = card.saveNote();
		expect(detail.saving.value).toBe(true);
		await Promise.all([task, detail.saveNote()]);
		expect(mocks.api).toHaveBeenCalledTimes(2);
		expect(mocks.api).toHaveBeenLastCalledWith('notes/favorites/create', { noteId: 'first' });
		expect(mocks.emit).toHaveBeenCalledWith('favoriteChanged', 'first', true);
		expect(detail.saved.value).toBe(true);
		expect(card.saving.value).toBe(false);
	});

	test('removes a pre-existing favorite and lets the reader undo without opening a dialog', async () => {
		const card = useNoteFavorite('second');
		mocks.api.mockResolvedValue({ isFavorited: true });
		await card.saveNote();
		expect(mocks.api).toHaveBeenLastCalledWith('notes/favorites/delete', { noteId: 'second' });
		expect(card.saved.value).toBe(false);
		await mocks.toast.mock.calls[0][1].run();
		expect(mocks.api).toHaveBeenLastCalledWith('notes/favorites/create', { noteId: 'second' });
		expect(card.saved.value).toBe(true);
	});

	test('never marks a failed save as successful', async () => {
		const card = useNoteFavorite('third');
		mocks.api.mockResolvedValueOnce({ isFavorited: false }).mockRejectedValueOnce(new Error('offline'));
		await card.saveNote();
		expect(card.saving.value).toBe(false);
		expect(card.saved.value).toBe(false);
		expect(mocks.toast).toHaveBeenCalledTimes(1);
		expect(mocks.alert).not.toHaveBeenCalled();
		expect(mocks.emit).not.toHaveBeenCalled();
	});
});

test('batches duplicate cards, bounds requests and ignores status responses older than a write', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('IntersectionObserver', undefined);
	const slow = Promise.withResolvers<string[]>();
	mocks.api.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(['card-100']);
	const ids = Array.from({ length: 101 }, (_, index) => 'card-' + index);
	const view = render({
		directives: { observeFavorite: vObserveFavorite },
		setup: () => ({ ids: [...ids, ids[0]] }),
		template: '<button v-for="(id, index) in ids" :key="index" v-observe-favorite="id"/>',
	});
	await vi.advanceTimersByTimeAsync(100);
	expect(mocks.api.mock.calls).toEqual([
		['notes/favorites/statuses', { noteIds: ids.slice(0, 100) }],
		['notes/favorites/statuses', { noteIds: ids.slice(100) }],
	]);
	expect(useNoteFavorite(ids[100]).saved.value).toBe(true);
	await changeFavorite(ids[0], true);
	slow.resolve([]);
	await slow.promise;
	expect(useNoteFavorite(ids[0]).saved.value).toBe(true);
	expect(useNoteFavorite(ids[1]).saved.value).toBe(false);
	view.unmount();
	window.dispatchEvent(new Event('focus'));
	await vi.advanceTimersByTimeAsync(61000);
	expect(mocks.api).toHaveBeenCalledTimes(3);
});

test('treats a matching concurrent save as success and emits one update', async () => {
	const card = useNoteFavorite('concurrent');
	mocks.api.mockRejectedValueOnce({ code: 'ALREADY_FAVORITED' });
	await changeFavorite('concurrent', true);
	expect(card.saved.value).toBe(true);
	expect(mocks.alert).not.toHaveBeenCalled();
	expect(mocks.emit).toHaveBeenCalledTimes(1);
});

test('the same bookmark outline survives pending, saved and unsaved status updates', async () => {
	const view = render(MkFavoriteIcon, { props: { saved: undefined } });
	const outline = view.container.querySelector('path');
	const shape = outline?.getAttribute('d');
	expect(shape).toBeTruthy();
	for (const saved of [false, true, undefined, false]) {
		await view.rerender({ saved });
		expect(view.container.querySelector('path')).toBe(outline);
		expect(outline?.getAttribute('d')).toBe(shape);
		expect(view.container.querySelector('svg')?.getAttribute('fill')).toBe(saved ? 'currentColor' : 'none');
	}
});

test('reuses recent checks across scroll remounts but refreshes on focus and expiry', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('IntersectionObserver', undefined);
	mocks.api.mockResolvedValue([]);
	const mount = () => render({
		directives: { observeFavorite: vObserveFavorite },
		template: `<button v-observe-favorite="'scroll'"/>`,
	});
	const first = mount();
	await vi.advanceTimersByTimeAsync(100);
	first.unmount();
	const next = mount();
	await vi.advanceTimersByTimeAsync(100);
	expect(mocks.api).toHaveBeenCalledTimes(1);
	window.dispatchEvent(new Event('blur'));
	window.dispatchEvent(new Event('focus'));
	await vi.advanceTimersByTimeAsync(300);
	expect(mocks.api).toHaveBeenCalledTimes(2);
	next.unmount();
	await vi.advanceTimersByTimeAsync(16000);
	mount();
	await vi.advanceTimersByTimeAsync(100);
	expect(mocks.api).toHaveBeenCalledTimes(3);
});

test('a lost response checks the server once without repeating a successful write', async () => {
	mocks.api.mockRejectedValueOnce(new TypeError('lost response')).mockResolvedValueOnce({ isFavorited: true });
	await changeFavorite('lost', true);
	expect(mocks.api.mock.calls.map(call => call[0])).toEqual(['notes/favorites/create', 'notes/state']);
	expect(useNoteFavorite('lost').saved.value).toBe(true);
	expect(mocks.emit).toHaveBeenCalledTimes(1);
	expect(mocks.alert).not.toHaveBeenCalled();
});

test('drops queued reads when offline and checks visible bookmarks on reconnect', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('IntersectionObserver', undefined);
	vi.stubGlobal('navigator', { onLine: true });
	mocks.api.mockResolvedValueOnce(['queued']);
	const view = render({
		directives: { observeFavorite: vObserveFavorite },
		template: '<button v-observe-favorite="\'queued\'"/>',
	});
	vi.stubGlobal('navigator', { onLine: false });
	await vi.advanceTimersByTimeAsync(100);
	expect(mocks.api).not.toHaveBeenCalled();
	vi.stubGlobal('navigator', { onLine: true });
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(300);
	expect(mocks.api).toHaveBeenCalledTimes(1);
	expect(useNoteFavorite('queued').saved.value).toBe(true);
	view.unmount();
});

test('an interrupted recheck keeps the last confirmed bookmark until reconnection', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('IntersectionObserver', undefined);
	mocks.api.mockResolvedValueOnce(['retain']).mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce([]);
	const view = render({
		directives: { observeFavorite: vObserveFavorite },
		template: '<button v-observe-favorite="\'retain\'"/>',
	});
	const card = useNoteFavorite('retain');
	await vi.advanceTimersByTimeAsync(100);
	expect(card.saved.value).toBe(true);
	window.dispatchEvent(new Event('blur'));
	window.dispatchEvent(new Event('focus'));
	await vi.advanceTimersByTimeAsync(300);
	expect(card.saved.value).toBe(true);
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(300);
	expect(card.saved.value).toBe(false);
	expect(mocks.emit).toHaveBeenCalledWith('favoriteChanged', 'retain', false);
	view.unmount();
});

test('offline removal keeps the bookmark without an API call', async () => {
	const card = useNoteFavorite('offline-removal', true);
	vi.stubGlobal('navigator', { onLine: false });
	await card.saveNote();
	expect(mocks.api).not.toHaveBeenCalled();
	expect(card.saved.value).toBe(true);
	expect(card.saving.value).toBe(false);
	expect(mocks.toast).toHaveBeenCalledTimes(1);
});

test('a timed out removal and interrupted verification keep the confirmed bookmark', async () => {
	const card = useNoteFavorite('timeout', true);
	mocks.api.mockRejectedValueOnce(new DOMException('timeout', 'AbortError')).mockRejectedValueOnce(new TypeError('offline'));
	await Promise.all([card.saveNote(), card.saveNote()]);
	expect(mocks.api.mock.calls.map(call => call[0])).toEqual(['notes/favorites/delete', 'notes/state']);
	expect(card.saved.value).toBe(true);
	expect(card.saving.value).toBe(false);
	expect(mocks.emit).not.toHaveBeenCalled();
});

test('an incomplete initial response never triggers a guessed write', async () => {
	mocks.api.mockResolvedValueOnce({});
	await changeFavorite('incomplete');
	expect(mocks.api).toHaveBeenCalledTimes(1);
	expect(useNoteFavorite('incomplete').saved.value).toBeUndefined();
	expect(mocks.emit).not.toHaveBeenCalled();
});

test.each([undefined, null, {}, [null], ['another-note']].map(result => ({ result })))('malformed batch $result keeps the last confirmed bookmark', async ({ result }) => {
	vi.useFakeTimers();
	vi.stubGlobal('IntersectionObserver', undefined);
	mocks.api.mockResolvedValueOnce(result);
	const card = useNoteFavorite('malformed', true);
	render({
		directives: { observeFavorite: vObserveFavorite },
		template: '<button v-observe-favorite="\'malformed\'"/>',
	});
	await vi.advanceTimersByTimeAsync(100);
	expect(mocks.api).toHaveBeenCalledOnce();
	expect(card.saved.value).toBe(true);
	expect(mocks.emit).not.toHaveBeenCalled();
});

test('scroll batches include only a bounded preview and resume refreshes visible cards alone', async () => {
	vi.useFakeTimers();
	let enter!: (entries: { target: Element; isIntersecting: boolean }[]) => void;
	vi.stubGlobal('IntersectionObserver', class {
		constructor(callback: typeof enter) {
			enter = callback;
		}
		observe() {}
		unobserve() {}
		disconnect() {}
	});
	mocks.api.mockResolvedValue([]);
	const view = render({
		directives: { observeFavorite: vObserveFavorite },
		template: '<button v-for="i in 15" :key="i" v-observe-favorite="\'preview-\' + i"/>',
	});
	const buttons = view.getAllByRole('button');
	enter([{ target: buttons[0], isIntersecting: true }]);
	await vi.advanceTimersByTimeAsync(100);
	expect(mocks.api.mock.calls[0][1].noteIds).toHaveLength(10);
	enter([{ target: buttons[0], isIntersecting: false }, { target: buttons[1], isIntersecting: true }]);
	await vi.advanceTimersByTimeAsync(100);
	expect(mocks.api).toHaveBeenCalledOnce();
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(300);
	expect(mocks.api).toHaveBeenLastCalledWith('notes/favorites/statuses', { noteIds: ['preview-2'] });
});
