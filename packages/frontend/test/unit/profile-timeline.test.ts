/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, within } from '@testing-library/vue';
import type { entities } from 'misskey-js';
import Timeline from '@/pages/user/index.timeline.vue';
import { useReadingPosition } from '@/composables/use-reading-position.js';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/instance.js', () => ({ instance: { federation: 'none' } }));
vi.mock('@/components/MkTab.vue', () => ({ default: {} }));
vi.mock('@/components/MkNotesTimeline.vue', () => ({ default: {
	props: ['paginator'],
	template: '<button @click="paginator.order.value = \'oldest\'">{{ paginator.items.value.length }}</button>',
	mounted(this: { paginator: { init: () => Promise<void> } }) {
		void this.paginator.init();
	},
} }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/composables/use-reading-position.js', () => ({ useReadingPosition: vi.fn() }));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	api.mockReset();
});

async function mount(id: string, view?: 'replies' | 'featured') {
	api.mockResolvedValueOnce([{ id: '42', createdAt: '2026-03-02T00:00:00Z' }]);
	const rendered = render(Timeline, {
		props: { user: { id, host: null } as entities.UserDetailed, view },
		global: { stubs: { MkStickyContainer: { template: '<slot/>' } } },
	});
	if (!(rendered.container instanceof HTMLElement)) throw new Error('Missing profile timeline container');
	const button = await within(rendered.container).findByText('1');
	const [root, scope, more] = vi.mocked(useReadingPosition).mock.calls.at(-1)!;
	expect(root.value?.contains(button)).toBe(true);
	return { button, scope, more, unmount: rendered.unmount };
}

test('reading positions never cross profiles, replies or an incompatible sort order', async () => {
	const first = await mount('alice');
	const scope = first.scope();
	expect(scope).toBeTruthy();
	first.button.click();
	expect(first.scope()).toBeUndefined();
	first.unmount();
	expect((await mount('alice', 'replies')).scope()).not.toBe(scope);
	expect((await mount('bob')).scope()).not.toBe(scope);
	expect((await mount('alice')).scope()).toBe(scope);
});

test('restoring a reply loads the next reply page and stops on a failed request', async () => {
	const { more } = await mount('alice', 'replies');
	api.mockRejectedValueOnce(new Error('offline'));
	await more?.(1);
	expect(api).toHaveBeenLastCalledWith('users/notes', expect.objectContaining({
		userId: 'alice', profileView: 'replies', untilId: '42',
	}), undefined, expect.any(AbortSignal));
	expect(more?.(1)).toBeUndefined();
	expect(api).toHaveBeenCalledTimes(2);
});
