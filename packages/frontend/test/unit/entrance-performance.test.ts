/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { communityIcon } from '@/utility/community-brand.js';

vi.mock('@/local-storage.js', () => ({ miLocalStorage: window.localStorage }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));

afterEach(() => {
	document.getElementById('misskey_meta')?.remove();
	localStorage.clear();
	vi.resetModules();
});

async function load(age: number, overrides = {}) {
	const el = document.createElement('script');
	el.type = 'application/json';
	el.id = 'misskey_meta';
	el.dataset.generatedAt = String(Date.now() - age);
	el.textContent = JSON.stringify({ requireSetup: false, disableRegistration: false, clientOptions: {}, policies: {}, ...overrides });
	document.head.appendChild(el);
	return (await import('@/instance.js')).freshEntranceMeta();
}

test('uses complete server metadata, including closed registration', async () => {
	expect((await load(100, { disableRegistration: true }))?.disableRegistration).toBe(true);
});

test.each([31000, -60000])('refreshes stale or future metadata with age %i', async age => {
	expect(await load(age)).toBeNull();
});

test('refreshes setup and incomplete metadata', async () => {
	expect(await load(50, { requireSetup: true })).toBeNull();
});

test('requires registration policies', async () => {
	expect(await load(50, { policies: null })).toBeNull();
});

test('never substitutes a browser cache entry for fresh server metadata', async () => {
	localStorage.setItem('instanceCachedAt', String(Date.now()));
	localStorage.setItem('instance', '{}');
	expect(await load(300)).toBeNull();
});

test('only substitutes the known community icon', () => {
	const logo = 'https://cdn.wowcool.moe/17ef5b5a-3e39-4dd5-a195-8371876ac176.png';
	expect(communityIcon(logo)).toBe('/vite/wowcool.png');
	expect(communityIcon(logo + '?v=2')).toBe(logo + '?v=2');
	expect(communityIcon('/custom.png')).toBe('/custom.png');
});
