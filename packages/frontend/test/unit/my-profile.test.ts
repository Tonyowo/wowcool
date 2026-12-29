/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import type { entities } from 'misskey-js';
import { profileHighlights } from '@/pages/user/profile-highlights.js';
import MyShortcuts from '@/pages/my.vue';

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('@/accounts.js', () => ({ updateCurrentAccount: update }));
vi.mock('@/i.js', () => ({ $i: { id: 'me', notesCount: 1, followersCount: 2, followingCount: 3 } }));

function show(id: string) {
	return render(MyShortcuts, {
		props: { user: { id, notesCount: 7, followersCount: 2, followingCount: 3 } as entities.UserDetailed },
		global: { stubs: { MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' } } },
	});
}

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('private profile shortcuts', () => {
	test('uses the loaded profile for counts and keeps only private shortcuts', () => {
		const { container } = show('me');
		expect(Array.from(container.querySelectorAll('a'), a => a.getAttribute('href'))).toEqual(['/my/favorites', '/my/activity?tab=history', '/my/drafts']);
		expect(update).toHaveBeenCalledExactlyOnceWith({ notesCount: 7, followersCount: 2, followingCount: 3 });
	});

	test('never shows private links or copies counts from another profile', () => {
		expect(show('other').container.querySelector('nav')).toBeNull();
		expect(update).not.toHaveBeenCalled();
	});
});

describe('profile highlights', () => {
	const fields = ['千寻', '#夏目友人帐', '星露谷物语', '芙莉莲'].map(value => ({ name: '本命', value }));
	const profile = { host: null, fields, verifiedLinks: [] };

	test('shows at most three consecutive short public fields, preserving order and tags', () => {
		expect(profileHighlights(profile)).toEqual(fields.slice(0, 3));
		expect(profileHighlights({ ...profile, fields: [] })).toEqual([]);
	});

	test.each(['https://example.org', ':custom:', 'x'.repeat(15), 'a\nb', '@user'])('leaves %s and the rest in the full view', value => {
		expect(profileHighlights({ ...profile, fields: [fields[0], { name: '链接', value }, fields[2]] })).toEqual([fields[0]]);
	});

	test('does not promote fields for remote or blocked accounts or verified links', () => {
		for (const change of [{ host: 'remote.example' }, { isBlocked: true }, { isBlocking: true }, { verifiedLinks: ['千寻'] }]) {
			expect(profileHighlights({ ...profile, ...change })).toEqual([]);
		}
	});
});
