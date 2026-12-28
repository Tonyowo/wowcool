/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { recentShelf, addToInterests, useRecentInterests, libraryCounts, loadRecentInterests, rememberWorkStatus, savingWorks, workStatuses } from '@/composables/use-work-interest.js';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));

const row = { work: { id: 'season2' }, version: 'v1', status: 'done', score: 8 };
const empty = { items: [], want: 0, doing: 0, done: 0, rated: 0 };
beforeEach(() => {
	api.mockReset();
	workStatuses.clear();
	rememberWorkStatus('season2', 'none');
	libraryCounts.value = undefined;
});

test('one preview request across shelves and no late rollback after a save', async () => {
	api.mockResolvedValueOnce({ ...empty, items: [row] });
	const first = loadRecentInterests();
	const second = loadRecentInterests();
	rememberWorkStatus('season2', 'doing');
	await Promise.all([first, second]);
	expect(api).toHaveBeenCalledOnce();
	expect(workStatuses.get('season2')).toBe('doing');
});

test('one click in two cards creates just one private record for that work', async () => {
	api.mockResolvedValueOnce(empty).mockResolvedValueOnce(empty).mockResolvedValueOnce({ version: 'v1' });
	await loadRecentInterests();
	await loadRecentInterests();
	const first = addToInterests('season2');
	expect(savingWorks.has('season2')).toBe(true);
	await addToInterests('season2');
	expect(await first).toBe('added');
	expect(api.mock.calls.map(call => call[0])).toEqual(['works/library', 'works/library', 'works/rate']);
	expect(api.mock.calls[2][1]).toEqual({ workId: 'season2', version: null, status: 'want', score: 0, review: '', spoiler: false });
	expect(libraryCounts.value?.want).toBe(1);
	expect(savingWorks.size).toBe(0);
});

test('existing work outside the preview cannot be reset', async () => {
	api.mockResolvedValueOnce({ items: [row] });
	expect(await addToInterests('season2')).toBe('existing');
	expect(api).toHaveBeenCalledOnce();
	expect(workStatuses.get('season2')).toBe('done');
});

test('a score-only entry only changes status, never rewrites review, notes or score', async () => {
	api.mockResolvedValueOnce({ items: [{ ...row, status: 'none' }] }).mockResolvedValueOnce(undefined);
	await addToInterests('season2');
	expect(api.mock.calls[1].slice(0, 2)).toEqual(['works/update-library', { items: [{ workId: 'season2', version: 'v1', status: 'want' }] }]);
});

test.each([null, { items: [row] }, { items: [{ work: { id: 'season1' }, status: 'none' }] }])('no writes on failed, wrong-season or unversioned reads', async response => {
	if (response) api.mockResolvedValueOnce(response);
	else api.mockRejectedValueOnce(new Error('offline'));
	await expect(addToInterests('season1')).rejects.toThrow();
	expect(api).toHaveBeenCalledOnce();
	expect(savingWorks.size).toBe(0);
});

test('lost response or concurrent write rechecks the record instead of resubmitting', async () => {
	api.mockResolvedValueOnce(empty).mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce({ items: [row] });
	expect(await addToInterests('season2')).toBe('existing');
	expect(workStatuses.get('season2')).toBe('done');
	expect(api.mock.calls.map(call => call[0])).toEqual(['works/library', 'works/rate', 'works/library']);
});

test('all visible work cards share one resume refresh and release it when closed', async () => {
	vi.useFakeTimers();
	const card = {
		setup() {
			useRecentInterests(() => true);
			return () => null;
		},
	};
	api.mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...empty, items: [row] });
	const view = render({ components: { Card: card }, template: '<Card/><Card/>' });
	try {
		await vi.advanceTimersByTimeAsync(50);
		expect(api).toHaveBeenCalledTimes(1);
		window.dispatchEvent(new Event('blur'));
		window.dispatchEvent(new Event('focus'));
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(250);
		expect(api).toHaveBeenCalledTimes(2);
		expect(workStatuses.get('season2')).toBe('done');
		view.unmount();
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(250);
		expect(api).toHaveBeenCalledTimes(2);
	} finally {
		cleanup();
		vi.useRealTimers();
	}
});

test('a partial library rechecks removed marks once per visible work without clearing other seasons', async () => {
	rememberWorkStatus('season2', 'want');
	rememberWorkStatus('season1', 'done');
	api.mockResolvedValueOnce({ ...empty, more: true }).mockResolvedValueOnce(empty);
	const view = render({
		setup() {
			useRecentInterests(() => true, () => 'season2');
			useRecentInterests(() => true, () => 'season2');
			useRecentInterests(() => true, () => 'unmarked');
			return () => null;
		},
	});
	try {
		await loadRecentInterests();
		expect(api.mock.calls.map(c => c[1])).toEqual([{}, { workId: 'season2' }]);
		expect(workStatuses.has('season2')).toBe(false);
		expect(workStatuses.get('season1')).toBe('done');
	} finally {
		view.unmount();
	}
});

test('a delayed older library entry cannot overwrite a local change', async () => {
	rememberWorkStatus('season2', 'want');
	api.mockResolvedValueOnce({ ...empty, more: true }).mockImplementationOnce(async () => {
		rememberWorkStatus('season2', 'doing');
		return empty;
	});
	const view = render({
		setup() {
			useRecentInterests(() => true, () => 'season2');
			return () => null;
		},
	});
	try {
		await loadRecentInterests();
		expect(api).toHaveBeenCalledTimes(2);
		expect(workStatuses.get('season2')).toBe('doing');
	} finally {
		view.unmount();
	}
});

test('recent shortcuts retain only active editions and never store private journal data', async () => {
	api.mockResolvedValueOnce({ ...empty, items: [row, {
		work: { id: 'season3', title: '第三季' }, status: 'doing', hasSubtitles: true, memo: 'private',
	}] });
	await loadRecentInterests();
	expect(recentShelf.value).toEqual([{ id: 'season3', title: '第三季', hasSubtitles: true }]);
	rememberWorkStatus('season3', 'done');
	expect(recentShelf.value).toEqual([]);
});

test('switching a marked work updates only the status and preserves its review', async () => {
	api.mockResolvedValueOnce({ items: [{ ...row, review: 'keep' }] }).mockResolvedValueOnce(undefined);
	expect(await addToInterests('season2', 'doing', 'done')).toBe('added');
	expect(api.mock.calls[1].slice(0, 2)).toEqual(['works/update-library', { items: [{ workId: 'season2', status: 'doing', version: 'v1' }] }]);
	expect(workStatuses.get('season2')).toBe('doing');
});

test('a stale menu never replaces a newer status or recreates a deleted entry', async () => {
	for (const items of [[row], []]) {
		api.mockResolvedValueOnce({ items });
		expect(await addToInterests('season2', 'doing', 'want')).toBe('changed');
	}
	expect(api.mock.calls.map(call => call[0])).toEqual(['works/library', 'works/library']);
});
