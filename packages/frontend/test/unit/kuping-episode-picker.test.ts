/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import type { entities } from 'misskey-js';
import Episodes from '@/pages/kuping-episodes.vue';
import { i18n } from '@/i18n.js';
import { refreshProgress, saveProgress, watchFailed } from '@/composables/use-watchlist.js';

vi.mock('@/i.js', () => ({ $i: { id: 'reader' } }));
vi.mock('@/os.js', () => ({ confirm: vi.fn() }));
vi.mock('@/utility/please-login.js', () => ({ pleaseLogin: async () => true }));
vi.mock('@/composables/use-watchlist.js', async () => {
	const { ref } = await import('vue');
	return {
		watchlist: ref(new Map()), refreshProgress: vi.fn(), saveProgress: vi.fn(),
		savingProgress: ref(false), progressLoading: ref(false), watchFailed: ref(false),
	};
});

afterEach(() => {
	cleanup();
	watchFailed.value = false;
	vi.clearAllMocks();
});

function openPage() {
	const work = { tag: 'season_2', category: 'anime', episodes: 28, total: 28, schedule: [] } as unknown as entities.WorksShowResponse;
	return render(Episodes, {
		props: { work, count: 28, today: '2026-12-26' },
		global: { stubs: { MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' } } },
	});
}

test('progress errors explain what failed and retry only refreshes progress', async () => {
	watchFailed.value = true;
	const view = openPage();
	expect(view.getByRole('alert').textContent).toContain(i18n.ts._kuping.progressLoadError);
	vi.mocked(refreshProgress).mockClear();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.retry }));
	expect(refreshProgress).toHaveBeenCalledOnce();
	expect(saveProgress).not.toHaveBeenCalled();
});

test('episode selection keeps adjacent items in place and does not write progress', async () => {
	const view = openPage();
	const buttons = () => Array.from(view.container.querySelectorAll('button[aria-pressed]'));
	const initial = buttons();
	await fireEvent.click(view.getByText('6'));
	expect(buttons()).toEqual(initial);
	expect(view.getByText('6').getAttribute('aria-pressed')).toBe('true');
	expect(saveProgress).not.toHaveBeenCalled();
});

test('following a series from a later episode keeps the discussion target without marking any episode watched', async () => {
	const view = openPage();
	await fireEvent.click(view.getByText('26'));
	await fireEvent.click(view.getByText(i18n.ts._watchlist.anime));
	await waitFor(() => expect(saveProgress).toHaveBeenCalledWith('season_2', { watched: 0, protect: true }));
	expect(view.container.querySelector('a')?.getAttribute('href')).toBe('/tags/season_2_ep26');
});
