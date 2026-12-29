/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { Pizzax } from '@/lib/pizzax.js';

const { channel } = vi.hoisted(() => ({ channel: new EventTarget() }));
vi.mock('@/utility/typed-broadcast-channel.js', () => ({
	TypedBroadcastChannel: class {
		addEventListener = channel.addEventListener.bind(channel);
	},
}));
vi.mock('@/i.js', () => ({ $i: { id: 'alice' } }));
vi.mock('@/store.js', () => ({ store: { ready: Promise.resolve() } }));
vi.mock('@/utility/idb-proxy.js', () => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: async () => ({}) }));

test('a composer only receives device-account visibility settings from its own account', async () => {
	const state = new Pizzax('base', { localOnly: { where: 'deviceAccount', default: false } });
	await state.loaded;

	function receive(userId: string | undefined, value: boolean) {
		channel.dispatchEvent(new MessageEvent('message', { data: { where: 'deviceAccount', key: 'localOnly', userId, value } }));
	}

	receive('bob', true);
	expect(state.s.localOnly).toBe(false);
	receive('alice', true);
	expect(state.r.localOnly.value).toBe(true);
	receive(undefined, false);
	expect(state.s.localOnly).toBe(true);
});
