/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import type { entities } from 'misskey-js';
import ProfileAchievements from '@/pages/user/achievements.vue';
import Achievements from '@/pages/achievements.vue';
import { i18n } from '@/i18n.js';

vi.mock('@/i.js', () => {
	const me = { id: 'me', username: 'alice', host: null, achievements: [] };
	return { $i: me, ensureSignin: () => me };
});
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/os.js', () => ({}));
vi.mock('@/utility/achievements.js', () => ({ claimAchievement: vi.fn(), ACHIEVEMENT_BADGES: {}, ACHIEVEMENT_TYPES: [] }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn().mockResolvedValue({ id: 'me', username: 'alice', achievements: [] }) }));
vi.mock('@/components/MkProfileHeader.vue', () => ({ default: { template: '<header/>' } }));
vi.mock('@/components/MkAchievements.vue', () => ({ default: { template: '<div/>' } }));

const global = {
	stubs: {
		PageWithHeader: { template: '<main><slot/></main>' },
		MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
		MkLoading: true, MkAvatar: true, MkUserName: true, MkError: true, MkTime: true,
	},
};

afterEach(cleanup);

test('manage on my profile opens display settings directly', async () => {
	const profile = render(ProfileAchievements, { props: { user: { id: 'me' } as entities.User }, global });
	const link = profile.getByRole('link', { name: i18n.ts._honors.manage });
	expect(link.getAttribute('href')).toBe('/my/achievements?tab=display');
	const view = render(Achievements, { props: { initialTab: 'display' }, global });
	expect((await view.findByRole('button', { name: i18n.ts._honors.manage })).getAttribute('aria-pressed')).toBe('true');
	expect(view.getByText(i18n.ts._honors.help)).toBeTruthy();
});

test('other profiles do not show the private management link', () => {
	const profile = render(ProfileAchievements, { props: { user: { id: 'other' } as entities.User }, global });
	expect(profile.queryByRole('link', { name: i18n.ts._honors.manage })).toBeNull();
});

test.each([undefined, 'unknown'])('a missing or invalid tab keeps the overview (%s)', async initialTab => {
	const view = render(Achievements, { props: { initialTab }, global });
	expect((await view.findByRole('button', { name: i18n.ts._honors.summary })).getAttribute('aria-pressed')).toBe('true');
});
