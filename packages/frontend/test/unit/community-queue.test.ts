/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { nextTick } from 'vue';
import Queue from '@/pages/admin/job-queue.vue';
import { i18n } from '@/i18n.js';

const { api, write, confirm, interval } = vi.hoisted(() => ({
	api: vi.fn(), write: vi.fn(), confirm: vi.fn(), interval: vi.fn(),
}));

vi.mock('@@/js/use-interval.js', () => ({ useInterval: interval }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/os.js', () => ({ apiWithDialog: write, confirm }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/pages/admin/job-queue.chart.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/pages/admin/job-queue.job.vue', () => ({ default: {
	emits: ['changed'],
	template: '<button @click="$emit(\'changed\')">refresh item</button>',
} }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkFolder.vue', () => ({ default: { template: '<section><slot name="label"/><slot name="header"/><slot/><slot name="footer"/></section>' } }));
vi.mock('@/components/MkInput.vue', () => ({ default: {
	props: ['ariaLabel'], emits: ['update:modelValue'],
	template: '<input type="search" :aria-label="ariaLabel" @input="$emit(\'update:modelValue\', $event.target.value)"/>',
} }));
vi.mock('@/components/MkKeyValue.vue', () => ({ default: { template: '<div><slot name="key"/><slot name="value"/></div>' } }));
vi.mock('@/components/MkTl.vue', () => ({ default: {
	props: ['events'],
	template: '<div><slot v-for="event in events" name="right" :event="event.data"/></div>',
} }));

const global = { stubs: { PageWithHeader: { template: '<main><slot/></main>' }, MkLoading: true } };
const labels = i18n.ts._communityQueue;
const info = {
	name: 'db', counts: { active: 0, delayed: 3, waiting: 1 }, metrics: { completed: { data: [] }, failed: { data: [] } },
	db: { clients: {}, memory: {} },
};

beforeEach(() => {
	api.mockImplementation(async (route: string) => {
		if (route.endsWith('/queues')) return [info, { ...info, name: 'system' }];
		if (route.endsWith('/queue-stats')) return info;
		if (route.endsWith('/jobs')) return [{ id: '1', timestamp: 1 }];
		throw new Error(route);
	});
	confirm.mockResolvedValue({ canceled: true });
});

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('the entire queue summary opens one named button, including the counters', async () => {
	const view = render(Queue, { global });
	const card = await view.findByRole('button', { name: labels.db });
	const count = view.getAllByText(labels.delayed)[0];
	expect(count.closest('button')).toBe(card);
	expect(count.parentElement?.textContent).toContain('3');
	await fireEvent.click(count);
	expect(await view.findByRole('button', { name: labels.list })).toBeTruthy();
});

test('a slow queue response survives periodic refresh and restores focus on return', async () => {
	const pending = Promise.withResolvers<unknown[]>();
	api.mockReturnValueOnce(pending.promise);
	const view = render(Queue, { global });
	interval.mock.calls[0][0]();
	expect(api).toHaveBeenCalledOnce();
	pending.resolve([info]);
	await fireEvent.click(await view.findByRole('button', { name: labels.db }));
	const back = await view.findByRole('button', { name: labels.list });
	expect(window.document.activeElement).toBe(back);
	await fireEvent.click(back);
	expect(window.document.activeElement).toBe(await view.findByRole('button', { name: labels.db }));
});

test('batch deletion names the selected queue and state and is unavailable when searching', async () => {
	const view = render(Queue, { global });
	await fireEvent.click(await view.findByRole('button', { name: labels.db }));
	await fireEvent.click(await view.findByRole('button', { name: labels.latest }));
	expect(view.queryByText(labels.remove)).toBeNull();
	await fireEvent.click(view.getByText(labels.failed));
	await fireEvent.click(await view.findByText(labels.remove));
	expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
		danger: true, okText: labels.remove, title: [labels.remove, labels.db, labels.failed].join(' · '), text: labels.stateWarning,
	}));
	expect(write).not.toHaveBeenCalled();
	await fireEvent.update(view.getByRole('searchbox', { name: i18n.ts.search }), 'one result');
	expect(view.queryByText(labels.empty)).toBeNull();
	expect(view.queryByText(labels.remove)).toBeNull();
});

test.each([labels.promoteAll, labels.empty])('defaults to cancel when confirming %s', async action => {
	const view = render(Queue, { global });
	await fireEvent.click(await view.findByRole('button', { name: labels.db }));
	await fireEvent.click(await view.findByText(action));
	expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ danger: true, okText: action }));
	expect(write).not.toHaveBeenCalled();
});

test('a late stats request cannot change another queue or its action target', async () => {
	const view = render(Queue, { global });
	const open = await view.findByRole('button', { name: labels.db });
	const pending = Promise.withResolvers<unknown>();
	api.mockReturnValueOnce(pending.promise);
	await fireEvent.click(open);
	await fireEvent.click(await view.findByRole('button', { name: labels.list }));
	await fireEvent.click(await view.findByRole('button', { name: labels.system }));
	await view.findByText(labels.actions);
	pending.resolve({ ...info, isPaused: true });
	await Promise.resolve();
	await nextTick();
	await fireEvent.click(view.getByText(labels.pause));
	expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: [labels.pause, labels.system].join(' · ') }));
	expect(write).not.toHaveBeenCalled();
});

test('a job refresh rechecks the selected state instead of keeping a stale action', async () => {
	const view = render(Queue, { global });
	await fireEvent.click(await view.findByRole('button', { name: labels.db }));
	await fireEvent.click(await view.findByRole('button', { name: labels.delayed }));
	const refresh = await view.findByRole('button', { name: 'refresh item' });
	api.mockClear();
	api.mockImplementation(async (route: string) => route.endsWith('/jobs') ? [] : info);
	await fireEvent.click(refresh);
	expect(await view.findByText(i18n.ts.noJobs)).toBeTruthy();
	expect(api.mock.calls.find(call => call[0] === 'admin/queue/jobs')?.[1]).toMatchObject({ queue: 'db', state: ['delayed'] });
	expect(write).not.toHaveBeenCalled();
});
