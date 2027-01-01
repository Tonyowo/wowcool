/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import CommunityPulse from '@/pages/admin/community-pulse.vue';
import Stats from '@/pages/admin/overview.stats.vue';
import RecentUsers from '@/pages/admin/overview.users.vue';
import ActiveUsers from '@/pages/admin/overview.active-users.vue';
import { i18n } from '@/i18n.js';

const { load, api, confirm } = vi.hoisted(() => ({ load: vi.fn(), api: vi.fn(), confirm: vi.fn() }));
const { chart, destroy } = vi.hoisted(() => ({ chart: vi.fn(), destroy: vi.fn() }));
vi.mock('chart.js', () => ({
	Chart: class {
		constructor(canvas: HTMLCanvasElement, options: unknown) {
			chart(canvas, options);
		}

		destroy = destroy;
	},
}));
vi.mock('@/store.js', () => ({ store: { s: { darkMode: false } } }));
vi.mock('@/utility/init-chart.js', () => ({ initChart: vi.fn() }));
vi.mock('@/composables/use-chart-tooltip.js', () => ({ useChartTooltip: () => ({ handler: vi.fn() }) }));
vi.mock('@/i.js', () => ({ iAmModerator: true, iAmAdmin: false }));
vi.mock('@/pages/admin/load-pulse.js', () => ({ loadPulse: load, clearPulseCache: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/os.js', () => ({ success: vi.fn(), confirm }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/components/MkUserCardMini.vue', () => ({ default: { props: ['user'], template: '<span>{{ user.username }}</span>' } }));
vi.mock('@/components/MkInput.vue', () => ({ default: { template: '<input/>' } }));
vi.mock('@/components/MkTextarea.vue', () => ({ default: {
	props: ['modelValue'],
	template: `<textarea :value="modelValue" @input="$emit('update:modelValue', $event.target.value)"/>`,
} }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));

const labels = i18n.ts._communityPulse;
const global = { stubs: {
	PageWithHeader: { template: '<main><slot/></main>' },
	MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
	MkLoading: true,
	MkResult: { props: ['text'], template: '<p>{{ text }}</p>' },
	MkError: { template: `<button @click="$emit('retry')">retry</button>` },
} };
const previous = { start: '2026-01-05', end: '2026-02-01', version: '1', covered: true, reports: 3, impressions: 1000 };
const current = { ...previous, start: '2026-02-02', end: '2026-03-01' };
const live = { start: '2026-03-02', end: '2026-03-08', memo: 'live', signups: 10 };
const past = { start: '2026-02-23', end: '2026-03-01', memo: 'past', revision: 2 };
const next = { ...live, start: '2026-03-09', end: '2026-03-15', memo: 'next' };

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('empty and incomplete responses recover without showing a blank or broken comparison', async () => {
	load.mockResolvedValueOnce([]).mockResolvedValueOnce([previous]).mockResolvedValueOnce([previous, current, live]);
	const page = render(CommunityPulse, { global });
	expect(await page.findByText(i18n.ts.nothing)).toBeTruthy();
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	await fireEvent.click(await page.findByText('retry'));
	expect(await page.findByText(labels.short)).toBeTruthy();
	expect(page.getAllByRole('link', { name: i18n.ts.abuseReports })).toHaveLength(1);
	expect(load).toHaveBeenLastCalledWith(true);
});

test('the warning gives direct access to reports without duplicating the link', async () => {
	load.mockResolvedValueOnce([previous, { ...current, reports: 5 }, live]);
	const page = render(CommunityPulse, { global });
	const warning = await page.findByText(labels.warning);
	const link = page.getByRole('link', { name: i18n.ts.abuseReports });
	expect(link.parentElement).toBe(warning.parentElement);
	expect(link.getAttribute('href')).toBe('/admin/abuses');
});

test('weekly records keep their date and revision through a Monday refresh and protect edits', async () => {
	load.mockResolvedValueOnce([previous, current, live, past]).mockResolvedValue([previous, current, next, live, past]);
	const page = render(CommunityPulse, { global });
	await page.findByText(labels.short);
	await fireEvent.click(page.getByText(labels.weekly));
	await fireEvent.update(page.getByRole('combobox'), '3');
	expect(await page.findByDisplayValue('past')).toBeTruthy();
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	await fireEvent.update(await page.findByDisplayValue('past'), 'edited');
	confirm.mockResolvedValueOnce({ canceled: true });
	await fireEvent.update(page.getByRole('combobox'), '2');
	expect(page.getByDisplayValue('edited')).toBeTruthy();
	await fireEvent.click(page.getByText(i18n.ts.save));
	expect(api).toHaveBeenCalledTimes(1);
	expect(api.mock.calls[0][1]).toMatchObject({ week: past.start, revision: 2, memo: 'edited' });
});

test('a pending weekly refresh locks the editor, week selection and save until the snapshot arrives', async () => {
	const pending = Promise.withResolvers<unknown[]>();
	load.mockResolvedValueOnce([previous, current, live, past]).mockReturnValueOnce(pending.promise);
	const page = render(CommunityPulse, { global });
	await page.findByText(labels.short);
	await fireEvent.click(page.getByText(labels.weekly));
	const memo = page.getByDisplayValue('live');
	const select = page.getByRole('combobox');
	const save = page.getByText(i18n.ts.save);
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	for (const el of [memo, select, save, page.getByText(labels.keep), ...page.container.querySelectorAll('input')]) {
		expect(el.hasAttribute('disabled')).toBe(true);
	}
	await fireEvent.click(save);
	await fireEvent.update(select, '3');
	expect(api).not.toHaveBeenCalled();
	expect(page.getByDisplayValue('live')).toBe(memo);
	pending.resolve([previous, current, { ...live, memo: 'updated' }, past]);
	expect(await page.findByDisplayValue('updated')).toBe(memo);
	expect(memo.hasAttribute('disabled')).toBe(false);
	expect(save.hasAttribute('disabled')).toBe(true);
	await fireEvent.update(memo, 'changed');
	expect(save.hasAttribute('disabled')).toBe(false);
});

test('a canceled refresh or a failed replacement never silently discards a weekly draft on retry', async () => {
	load.mockResolvedValueOnce([previous, current, live]).mockRejectedValueOnce(new Error('offline'))
		.mockResolvedValueOnce([]).mockResolvedValueOnce([previous, current, { ...live, memo: 'reloaded' }]);
	const page = render(CommunityPulse, { global });
	await page.findByText(labels.short);
	await fireEvent.click(page.getByText(labels.weekly));
	await fireEvent.update(page.getByDisplayValue('live'), 'unsaved');
	const refresh = page.getByRole('button', { name: i18n.ts.reload });
	confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false })
		.mockResolvedValueOnce({ canceled: true }).mockResolvedValue({ canceled: false });
	await fireEvent.click(refresh);
	await waitFor(() => expect(refresh.hasAttribute('disabled')).toBe(false));
	expect(load).toHaveBeenCalledOnce();
	await fireEvent.click(refresh);
	await fireEvent.click(await page.findByText('retry'));
	await waitFor(() => expect(refresh.hasAttribute('disabled')).toBe(false));
	expect(load).toHaveBeenCalledTimes(2);
	expect(page.getByDisplayValue('unsaved')).toBeTruthy();
	await fireEvent.click(page.getByText('retry'));
	await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
	await waitFor(() => expect(refresh.hasAttribute('disabled')).toBe(false));
	expect(page.getByDisplayValue('unsaved')).toBeTruthy();
	await fireEvent.click(page.getByText('retry'));
	expect(await page.findByDisplayValue('reloaded')).toBeTruthy();
	expect(confirm).toHaveBeenCalledTimes(5);
});

test('the dashboard distinguishes no data from a failed request and keeps its detail link', async () => {
	load.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([previous, current, live]);
	const page = render(Stats, { global });
	expect(await page.findByText(i18n.ts.nothing)).toBeTruthy();
	const link = page.getByRole('link', { name: labels.title });
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	const retry = await page.findByText('retry');
	expect(page.getByRole('link', { name: labels.title })).toBe(link);
	await fireEvent.click(retry);
	expect(await page.findByText('10')).toBeTruthy();
	expect(page.getByRole('link', { name: labels.title }).getAttribute('href')).toBe('/admin/community-pulse');
});

test('a failed activity snapshot can retry into a labeled chart and releases the canvas on exit', async () => {
	api.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ read: [9, 7], write: [2, 0] });
	const page = render(ActiveUsers, { global });
	await fireEvent.click(await page.findByText('retry'));
	const canvas = await page.findByRole('img');
	expect(canvas.getAttribute('aria-label')).toContain(i18n.ts._communityPanel.write + ' 2');
	expect(api).toHaveBeenLastCalledWith('charts/active-users', { limit: 7, span: 'day' });
	expect(chart.mock.calls[0][0]).toBe(canvas);
	expect(chart.mock.calls[0][1].options.plugins.legend.display).toBe(true);
	page.unmount();
	expect(destroy).toHaveBeenCalledTimes(1);
});

test('no activity displays a quiet empty state instead of an empty chart', async () => {
	api.mockResolvedValueOnce({ read: [0, 0], write: [0, 0] });
	const page = render(ActiveUsers, { global });
	expect(await page.findByText(i18n.ts._communityPanel.noActivity)).toBeTruthy();
	expect(chart).not.toHaveBeenCalled();
});

test('dashboard totals use local accounts and notes, recover independently and allow zero notes', async () => {
	load.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([previous, current, live]);
	api.mockResolvedValueOnce({ usersCount: 998, notesCount: 999, originalUsersCount: 11, originalNotesCount: 0 })
		.mockResolvedValueOnce({ originalUsersCount: 0, originalNotesCount: 0 })
		.mockResolvedValueOnce({ originalUsersCount: 12, originalNotesCount: 81 });
	const page = render(Stats, { global });
	expect(await page.findByText('11')).toBeTruthy();
	expect(page.getByText('0')).toBeTruthy();
	expect(page.queryByText('998')).toBeNull();
	expect(page.queryByText('999')).toBeNull();
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	expect(await page.findByText('10')).toBeTruthy();
	await fireEvent.click(await page.findByRole('button', { name: i18n.ts._viewFeedback.failed + ' · ' + i18n.ts.retry }));
	expect(await page.findByText('81')).toBeTruthy();
	expect(page.getByText('12')).toBeTruthy();
	expect(load).toHaveBeenCalledTimes(2);
	expect(api).toHaveBeenCalledWith('stats', {}, undefined, expect.any(AbortSignal));
});

test('the overview only explains missing metrics when a displayed value is unavailable', async () => {
	load.mockResolvedValueOnce([previous, current, { ...live, activated: 0, mature: 7, read: 5, eligible: 8, answered: 1, first: 6 }]);
	const page = render(Stats, { global });
	expect(await page.findByText('0.0%')).toBeTruthy();
	expect(page.queryByText(labels.privacy)).toBeNull();
	load.mockResolvedValueOnce([previous, current, live]);
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	expect(await page.findByText(labels.privacy)).toBeTruthy();
});

test('manual refresh announces progress and completion without losing focus or duplicating requests', async () => {
	const pending = Promise.withResolvers<typeof live[]>();
	load.mockResolvedValueOnce([previous, current, live]).mockReturnValueOnce(pending.promise);
	api.mockResolvedValue({ originalUsersCount: 11, originalNotesCount: 12 });
	const page = render(Stats, { global });
	await page.findByText('10');
	const refresh = page.getByRole('button', { name: i18n.ts.reload });
	refresh.focus();
	await fireEvent.click(refresh);
	await fireEvent.click(refresh);
	expect(page.getByRole('status').textContent).toBe(i18n.ts.refreshing);
	expect(refresh.getAttribute('aria-disabled')).toBe('true');
	expect(api).toHaveBeenCalledTimes(2);
	expect(load).toHaveBeenCalledTimes(2);
	pending.resolve([live, live, { ...live, signups: 25 }]);
	expect(await page.findByText(i18n.ts._viewFeedback.ok)).toBe(page.getByRole('status'));
	expect(page.getByText('25')).toBeTruthy();
	expect(refresh.getAttribute('aria-disabled')).toBe('false');
	expect(document.activeElement).toBe(refresh);
});

function withGrowth() {
	const daily = Array.from({ length: 31 }, (_, i) => ({
		day: '2026-03-' + String(i + 1).padStart(2, '0'),
		signups: i === 30 ? 100 : 1,
		visitors: i < 24 ? null : 15,
	}));
	const week = {
		signups: 7, visitors: 17, readers: 9, repeatVisitors: 5, coverageDays: 6,
		retention: [{ offset: 1, eligible: 10, opened: 0, missing: 3 }, { offset: 7, eligible: null, opened: null, missing: 0 }],
	};
	const month = { ...week, signups: 30, visitors: 30 };
	return { ...live, localSignups: 109, growth: { daily, week, month } };
}

test('trends separate today, show incomplete coverage and keep the selection across refresh and weekly review', async () => {
	load.mockResolvedValue([previous, current, withGrowth()]);
	const page = render(CommunityPulse, { global });
	const slider = await page.findByRole('slider', { name: labels.newDaily });
	expect(page.getByText(labels.todayNew).nextElementSibling?.textContent).toBe('100');
	expect(page.getByText(labels.weekNew).nextElementSibling?.textContent).toBe('7');
	expect(page.getByText(labels.dayOne).nextElementSibling?.textContent).toBe('0.0%');
	expect(page.getByText(labels.daySeven).nextElementSibling?.textContent).toBe('—');
	expect(slider.getAttribute('aria-valuetext')).toContain('03/30');
	await fireEvent.click(page.getByText(labels.lastMonth));
	await fireEvent.click(page.getByText(labels.activeDaily));
	await fireEvent.keyDown(slider, { key: 'Home' });
	expect(slider.getAttribute('aria-valuetext')).toContain('03/01');
	expect(slider.getAttribute('aria-valuetext')).toContain('—');
	await fireEvent.keyDown(slider, { key: 'ArrowRight' });
	expect(slider.getAttribute('aria-valuetext')).toContain('03/02');
	await fireEvent.click(page.getByText(labels.dailyTable));
	expect(page.getAllByRole('row')).toHaveLength(31);
	expect(page.queryByText('2026-03-31')).toBeNull();
	await fireEvent.click(page.getByText(labels.weekly));
	expect(page.queryByRole('slider')).toBeNull();
	expect(page.getByText('109')).toBeTruthy();
	await fireEvent.click(page.getByText(labels.trend));
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	expect(page.getByRole('slider', { name: labels.activeDaily }).getAttribute('aria-valuetext')).toContain('03/02');
	expect(page.getByText(labels.lastMonth).getAttribute('aria-pressed')).toBe('true');
	expect(page.getAllByRole('row')).toHaveLength(31);
});

test('dashboard separates all local signups from member-only counts and falls back safely on old or truncated responses', async () => {
	const snapshot = withGrowth();
	load.mockResolvedValueOnce([previous, current, snapshot]).mockResolvedValueOnce([previous, current, { ...snapshot, growth: { daily: [] } }]);
	api.mockResolvedValue({ originalUsersCount: 123, originalNotesCount: 0 });
	const page = render(Stats, { global });
	expect(await page.findByText('109')).toBeTruthy();
	expect(page.queryByRole('slider')).toBeNull();
	expect(page.getAllByRole('link', { name: labels.title })).toHaveLength(1);
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	expect(page.queryByRole('slider')).toBeNull();
	expect(page.getByRole('link', { name: labels.title })).toBeTruthy();
});

test('online events coalesce and retry only the interrupted dashboard read', async () => {
	load.mockResolvedValueOnce([previous, current, live]).mockRejectedValueOnce(new TypeError('offline'))
		.mockResolvedValueOnce([previous, current, { ...live, signups: 25 }]);
	api.mockResolvedValue({ originalUsersCount: 11, originalNotesCount: 12 });
	const page = render(Stats, { global });
	await page.findByText('10');
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	await page.findByText(i18n.ts._viewFeedback.staleSnapshot);
	expect(page.getByText('10')).toBeTruthy();
	window.dispatchEvent(new Event('online'));
	window.dispatchEvent(new Event('online'));
	await page.findByText('25');
	expect(page.queryByText(i18n.ts._viewFeedback.staleSnapshot)).toBeNull();
	expect(load).toHaveBeenCalledTimes(3);
	expect(api).toHaveBeenCalledTimes(2);
});

test('a refresh interruption keeps the chart selection, a denied request removes the chart', async () => {
	load.mockResolvedValueOnce([previous, current, withGrowth()]).mockRejectedValueOnce(new TypeError('offline'))
		.mockRejectedValueOnce({ code: 'PERMISSION_DENIED' });
	const page = render(CommunityPulse, { global });
	const slider = await page.findByRole('slider', { name: labels.newDaily });
	await fireEvent.keyDown(slider, { key: 'Home' });
	const selected = slider.getAttribute('aria-valuetext');
	const refresh = page.getByRole('button', { name: i18n.ts.reload });
	await fireEvent.click(refresh);
	await page.findByText(i18n.ts._viewFeedback.staleSnapshot);
	expect(page.getByRole('slider')).toBe(slider);
	expect(slider.getAttribute('aria-valuetext')).toBe(selected);
	await fireEvent.click(refresh);
	await page.findByText('retry');
	expect(page.queryByRole('slider')).toBeNull();
});

test.each(['read', 'save'])('a denied %s clears the weekly review even if a draft was open', async action => {
	load.mockResolvedValueOnce([previous, current, live]);
	const page = render(CommunityPulse, { global });
	await page.findByText(labels.short);
	await fireEvent.click(page.getByText(labels.weekly));
	await fireEvent.update(page.getByDisplayValue('live'), 'unsaved');
	const denied = { code: 'ROLE_PERMISSION_DENIED' };
	if (action === 'read') {
		confirm.mockResolvedValueOnce({ canceled: false });
		load.mockRejectedValueOnce(denied);
		await fireEvent.click(page.getByRole('button', { name: i18n.ts.reload }));
	} else {
		api.mockRejectedValueOnce(denied);
		await fireEvent.click(page.getByText(i18n.ts.save));
	}
	await page.findByText('retry');
	expect(page.queryByDisplayValue('unsaved')).toBeNull();
	expect(page.queryByText(i18n.ts.save)).toBeNull();
});

test('a confirmed weekly review survives a failed read without a second write', async () => {
	load.mockResolvedValueOnce([previous, current, live]).mockRejectedValueOnce(new TypeError('offline'))
		.mockResolvedValueOnce([previous, current, { ...live, memo: 'saved', revision: 1 }]);
	const page = render(CommunityPulse, { global });
	await page.findByText(labels.short);
	await fireEvent.click(page.getByText(labels.weekly));
	await fireEvent.update(page.getByDisplayValue('live'), 'saved');
	const save = page.getByText(i18n.ts.save);
	await fireEvent.click(save);
	await page.findByText(i18n.ts._viewFeedback.staleSnapshot);
	expect(page.getByDisplayValue('saved')).toBeTruthy();
	expect(save.hasAttribute('disabled')).toBe(true);
	window.dispatchEvent(new Event('online'));
	await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
	expect(confirm).not.toHaveBeenCalled();
	expect(api).toHaveBeenCalledOnce();
});

test('retry a failed week even when local totals have not returned yet', async () => {
	const totals = Promise.withResolvers<unknown>();
	api.mockReturnValueOnce(totals.promise);
	load.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce([previous, current, live]);
	const page = render(Stats, { global });
	await page.findByText('retry');
	window.dispatchEvent(new Event('online'));
	await page.findByText('10');
	expect(api).toHaveBeenCalledOnce();
	totals.resolve({ originalUsersCount: 11, originalNotesCount: 12 });
	await page.findByText('12');
	expect(page.getByRole('status').textContent).toBe(i18n.ts._viewFeedback.ok);
});

test('recent users offer a retry when the initial request goes offline', async () => {
	api.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce([{ id: '1', username: 'first' }]);
	const page = render(RecentUsers, { global });
	await fireEvent.click(await page.findByText('retry'));
	expect(await page.findByText('first')).toBeTruthy();
	expect(api).toHaveBeenCalledTimes(2);
});

test('recent users start in the loading state and recover without replacing a valid list on interruption', async () => {
	const pending = Promise.withResolvers<unknown[]>();
	api.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new TypeError('offline'))
		.mockResolvedValueOnce([{ id: '2', username: 'second' }]);
	vi.useFakeTimers();
	try {
		const page = render(RecentUsers, { global });
		expect(page.queryByText('retry')).toBeNull();
		await vi.advanceTimersByTimeAsync(60000);
		expect(api).toHaveBeenCalledOnce();
		pending.resolve([{ id: '1', username: 'first' }]);
		await vi.advanceTimersByTimeAsync(60000);
		expect(page.getByText('first')).toBeTruthy();
		expect(page.getByText(i18n.ts._viewFeedback.staleSnapshot)).toBeTruthy();
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(250);
		expect(page.getByText('second')).toBeTruthy();
		expect(page.queryByText(i18n.ts._viewFeedback.staleSnapshot)).toBeNull();
	} finally {
		vi.useRealTimers();
	}
});
