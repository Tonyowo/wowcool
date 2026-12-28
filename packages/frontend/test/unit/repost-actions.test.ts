/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { setImmediate as flushPromises } from 'node:timers/promises';
import { note } from '../../.storybook/fakes.js';
import { getRenoteMenu } from '@/utility/get-note-menu.js';

const mocks = vi.hoisted(() => ({ api: vi.fn(), alert: vi.fn(), post: vi.fn(), toast: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/os.js', () => mocks);

test('reposts share a lock across menus and allow retry after failure without blocking quotes', async () => {
	const target = { ...note(), renoteId: null, channel: undefined, visibility: 'home' as const };
	function action(index: number) {
		const item = getRenoteMenu({ note: target, renoteButton: undefined }).menu[index];
		if (!item || !('action' in item) || item.type != null) throw new Error('Missing repost action');
		item.action({} as PointerEvent);
	}
	mocks.api.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ createdNote: target });
	action(0);
	action(0);
	action(1);
	expect(mocks.api).toHaveBeenCalledTimes(1);
	expect(mocks.post).toHaveBeenCalledWith({ renote: target });
	await flushPromises();
	expect(mocks.alert).toHaveBeenCalledOnce();
	expect(mocks.toast).not.toHaveBeenCalled();
	action(0);
	await flushPromises();
	expect(mocks.api).toHaveBeenCalledTimes(2);
	expect(mocks.api).toHaveBeenLastCalledWith('notes/create', expect.objectContaining({ renoteId: target.id, visibility: 'home' }));
	expect(mocks.toast).toHaveBeenCalledOnce();
});
