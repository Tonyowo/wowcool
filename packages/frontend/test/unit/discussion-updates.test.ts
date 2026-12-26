/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { nextTick } from 'vue';
import DiscussionUpdates from '@/pages/discussion-updates.vue';

const { api, events } = vi.hoisted(() => ({
	api: vi.fn(),
	events: new Map<string, (...args: unknown[]) => void>(),
}));
vi.mock('@/i.js', () => ({ $i: { id: 'viewer' } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/events.js', () => ({ useGlobalEvent: (key: string, handler: (...args: unknown[]) => void) => events.set(key, handler) }));
vi.mock('@/composables/use-event-visibility.js', () => ({ useEventVisibility: () => () => true }));
vi.mock('@/utility/get-note-summary.js', () => ({ getNoteSummary: () => 'summary' }));

function renderUpdates() {
	return render(DiscussionUpdates, {
		props: { tags: ['film'] },
		global: { stubs: { MkAvatar: true, MkUserName: true, MkA: { template: '<div><slot/></div>' }, MkError: true } },
	});
}

test.each([
	['discussionRead', ['root', 'b'], false],
	['discussionRead', ['root', 'a'], true],
	['noteDeleted', ['b'], false],
	['notePosted', [{ userId: 'viewer', replyId: 'b' }], false],
	['notePosted', [{ userId: 'viewer', replyId: 'a' }], true],
	['notePosted', [{ userId: 'other', replyId: 'b' }], true],
	['noteUpdated', [{ id: 'root' }], false],
	['noteDeleted', ['thread'], false],
] as const)('a late topic response respects %s %j', async (event, args, visible) => {
	api.mockResolvedValueOnce([{ note: { id: 'root', user: {}, tags: ['film'] }, commentId: 'b', threadId: 'thread' }]);
	const view = renderUpdates();
	events.get(event)?.(...args);
	await Promise.resolve();
	await nextTick();
	expect(!!view.queryByText('summary')).toBe(visible);
	cleanup();
});

test('a stale response cannot restore a discussion after switching topics', async () => {
	const pending = Promise.withResolvers<unknown>();
	api.mockReturnValueOnce(pending.promise).mockResolvedValueOnce([]);
	const view = renderUpdates();
	await view.rerender({ tags: ['anime'] });
	pending.resolve([{ note: { id: 'root', user: {}, tags: ['film'] }, commentId: 'b', threadId: 'thread' }]);
	await Promise.resolve();
	await nextTick();
	expect(view.queryByText('summary')).toBeNull();
	cleanup();
});
