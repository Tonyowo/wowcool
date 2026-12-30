/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cleanup, render } from '@testing-library/vue';
import { afterEach, expect, test, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { useWorkCalendar } from '@/composables/use-work-calendar.js';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));

afterEach(() => {
	cleanup();
	api.mockReset();
});

function open(workId?: string) {
	let calendar!: ReturnType<typeof useWorkCalendar>;
	render(defineComponent({
		setup() {
			calendar = useWorkCalendar(workId);
			return () => h('div');
		},
	}));
	return calendar;
}

test('a slow confirmation keeps the bell locked and refreshes an open work detail', async () => {
	const work = { id: 's2', enabled: true, unread: 'plan:2026-12-28:3', receipt: 'v2' };
	const reply = Promise.withResolvers<unknown>();
	api.mockResolvedValueOnce({ items: [work] }).mockResolvedValueOnce({ items: [work] })
		.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ items: [{ ...work, enabled: false }] })
		.mockReturnValueOnce(reply.promise);
	const all = open();
	const detail = open(work.id);
	await Promise.resolve();
	const write = all.toggle(all.items.value[0]);
	await Promise.resolve();
	await Promise.resolve();
	expect(detail.items.value[0].enabled).toBe(false);
	expect(all.busy.value).toBe(true);
	await expect(all.toggle(all.items.value[0])).resolves.toBe(false);
	expect(api.mock.calls.filter(([path]) => path === 'i/registry/set')).toHaveLength(1);
	reply.resolve({ items: [{ ...work, enabled: false }] });
	await expect(write).resolves.toBe(true);
	expect(all.busy.value).toBe(false);
	expect(all.unread.value).toEqual([]);
});
