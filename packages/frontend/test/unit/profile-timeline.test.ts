/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, within } from '@testing-library/vue';
import { defineComponent, h, ref } from 'vue';
import type { entities } from 'misskey-js';
import { globalEvents } from '@/events.js';
import Timeline from '@/pages/user/index.timeline.vue';
import { useReadingPosition } from '@/composables/use-reading-position.js';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/i.js', () => ({ $i: { id: 'alice' } }));
vi.mock('@/os.js', () => ({ post: vi.fn() }));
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

test('removes a third-party restricted reply before retrying offline without clearing public replies', async () => {
	api.mockResolvedValueOnce([
		{ id: '40', createdAt: '2026-03-02T00:00:00Z', privateAudience: 'friends' },
		{ id: '39', createdAt: '2026-03-01T00:00:00Z', visibility: 'public' },
	]);
	const timeline = ref<InstanceType<typeof Timeline>>();
	const rendered = render(defineComponent({
		setup: () => () => h(Timeline, { ref: timeline, user: { id: 'alice', host: null } as entities.UserDetailed, view: 'replies' }),
	}), { global: { stubs: { MkStickyContainer: { template: '<slot/>' } } } });
	await rendered.findByText('2');
	api.mockRejectedValueOnce(new Error('offline'));
	timeline.value!.refreshRestrictedReplies();
	await rendered.findByText('1');
	expect(api).toHaveBeenCalledTimes(2);
	timeline.value!.refreshRestrictedReplies();
	expect(api).toHaveBeenCalledTimes(2);
});

test('publishing refreshes the current account timeline only for matching posts', async () => {
	const { button, unmount } = await mount('alice');
	const send = (userId: string, replyId?: string) => globalEvents.emit('notePosted', { userId, replyId } as entities.Note);
	send('bob');
	send('alice', 'reply');
	expect(api).toHaveBeenCalledTimes(1);
	api.mockResolvedValueOnce([{ id: '43' }, { id: '42' }]);
	send('alice');
	await vi.waitFor(() => expect(button.textContent).toBe('2'));
	expect(api).toHaveBeenCalledTimes(2);
	unmount();
	await mount('bob');
	send('alice');
	expect(api).toHaveBeenCalledTimes(3);
});
