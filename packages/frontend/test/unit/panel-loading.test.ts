/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { defineComponent, h, nextTick, Suspense } from 'vue';
import { Nirax } from '@/lib/nirax.js';
import { $i } from '@/i.js';
import { DI } from '@/di.js';
import NestedRouterView from '@/components/global/NestedRouterView.vue';
import Settings from '@/pages/settings/index.vue';
import Profiles from '@/pages/settings/profiles.vue';
import Admin from '@/pages/admin/index.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';

const previous = defineComponent({
	setup() {
		definePage({ title: 'Previous section' });
		return () => h('span');
	},
});
const pending = defineComponent({ setup: () => new Promise<never>(() => {}) });
const router = new Nirax([{
	path: '/settings', name: 'settings', component: Settings, children: [
		{ path: '/theme', name: 'theme', component: previous },
		{ path: '/notifications', name: 'notifications', component: pending },
		{ path: '/privacy', name: 'privacy', component: pending },
		{ path: '/security', name: 'security', hash: 'section', component: pending },
		{ path: '/mute-block', name: 'mute-block', hash: 'section', component: pending },
		{ path: '/profiles', name: 'profiles', component: Profiles },
		{ path: '/profile', name: 'profile', component: pending },
		{ path: '/', component: {} },
	],
}, {
	path: '/admin', name: 'admin', component: Admin, children: [
		{ path: '/announcements', name: 'announcements', component: pending },
		{ path: '/settings', name: 'settings', component: pending },
	],
}], '/settings/theme', true, {});
vi.mock('@/router.js', () => ({ mainRouter: null, useRouter: () => router }));
vi.mock('@/i.js', async () => {
	const { reactive } = await import('vue');
	return { $i: reactive({ isAdmin: false, isModerator: true }), iAmAdmin: false };
});
vi.mock('@/instance.js', () => ({ instance: { federation: 'none' } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn().mockResolvedValue([]) }));
vi.mock('@/preferences.js', () => ({ prefer: { r: { devMode: { value: false }, communityDesktopNavigation: { value: true } } } }));
vi.mock('@/events.js', () => ({ useGlobalEvent: vi.fn() }));
vi.mock('@/store.js', () => ({}));
vi.mock('@/os.js', () => ({}));
vi.mock('@/signout.js', () => ({}));
vi.mock('@/utility/toggle-dark-mode.js', () => ({}));
vi.mock('@/utility/lookup.js', () => ({}));
vi.mock('@/utility/admin-lookup.js', () => ({}));
vi.mock('@@/js/scroll.js', () => ({ getScrollContainer: () => null }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/components/MkSuperMenu.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/components/MkButton.vue', () => ({ default: {} }));
vi.mock('@/components/MkFolder.vue', () => ({ default: {} }));
const { persisted, backups } = vi.hoisted(() => ({ persisted: vi.fn(), backups: vi.fn().mockResolvedValue([]) }));
vi.mock('@/utility/storage.js', () => ({ getStoragePersistenceStatusRef: persisted }));
vi.mock('@/pages/settings/session.js', () => ({ settingsSession: () => () => true }));
vi.mock('@/preferences/utility.js', () => ({ listCloudBackups: backups }));
vi.mock('search-index:settings', () => ({ searchIndexes: [] }));
vi.mock('search-index:admin', () => ({ searchIndexes: [] }));

function renderPanel(component: typeof Settings | typeof Admin) {
	const wrapper = defineComponent({
		setup: () => () => h('main', [h(Suspense, null, { default: () => h(component) })]),
	});
	return render(wrapper, { global: { components: { NestedRouterView }, provide: { [DI.router]: router, [DI.routerCurrentDepth]: 1 }, stubs: {
		PageWithHeader: { props: ['overridePageMetadata'], template: '<div>{{ overridePageMetadata?.title }}<slot/></div>' },
		MkLoading: { template: '<span>Loading</span>' }, MkA: true,
		MkResult: { props: ['text'], template: '<div>{{ text }}</div>' },
	} } });
}

afterEach(cleanup);

test('a late setup result cannot replace the title after leaving the suspended section', async () => {
	let finish!: () => void;
	persisted.mockReturnValueOnce(new Promise<void>(resolve => {
		finish = resolve;
	}));
	router.pushByPath('/settings/profiles');
	const view = renderPanel(Settings);
	await waitFor(() => expect(persisted).toHaveBeenCalledOnce());
	router.pushByPath('/settings/theme');
	await view.findByText('Previous section');
	finish();
	await waitFor(() => expect(backups).toHaveBeenCalledOnce());
	expect(view.getByText('Previous section')).toBeTruthy();
});

test('settings replace stale child metadata immediately and retain a working back button while loading', async () => {
	router.pushByPath('/settings/theme');
	const view = renderPanel(Settings);
	await view.findByText('Previous section');
	router.pushByPath('/settings/notifications');
	await nextTick();
	expect(view.getByText(i18n.ts._communityPreferences.noticeSounds)).toBeTruthy();
	router.pushByPath('/settings/privacy');
	await nextTick();
	expect(view.getByText(i18n.ts._communityAccount.privacyTitle)).toBeTruthy();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.goBack }));
	expect(router.getCurrentFullPath()).toBe('/settings/profile');
});

test.each([
	['/settings/security#password', i18n.ts.changePassword, '/settings/security'],
	['/settings/security#keys', i18n.ts._communityAccount.keys, '/settings/security'],
	['/settings/security#twofa', i18n.ts._communityAccount.twofa, '/settings/security'],
	['/settings/mute-block#blocked', i18n.ts._communityProtection.blocked, '/settings/mute-block'],
	['/settings/mute-block#instance', i18n.ts._communityProtection.title, '/settings/profile'],
	['/settings/security#unknown', i18n.ts._communityAccount.security, '/settings/profile'],
])('a pending deep link to %s shows its own title and returns to the right parent', async (path, title, parent) => {
	router.pushByPath(path);
	const view = renderPanel(Settings);
	await view.findByText('Loading');
	expect(view.getByText(title)).toBeTruthy();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.goBack }));
	expect(router.getCurrentFullPath()).toBe(parent);
});

test('the moderation panel loads visible section titles only', async () => {
	router.pushByPath('/admin/announcements');
	const view = renderPanel(Admin);
	await view.findByText(i18n.ts.announcements);
	router.pushByPath('/admin/settings');
	await nextTick();
	expect(view.getByText('Loading')).toBeTruthy();
	expect(view.queryByText(i18n.ts.announcements)).toBeNull();
});

test('losing moderator access removes an open panel and its pending section', async () => {
	router.pushByPath('/admin/announcements');
	const view = renderPanel(Admin);
	await view.findByText(i18n.ts.announcements);
	try {
		$i!.isModerator = false;
		await view.findByText(i18n.ts.permissionDeniedErrorDescription);
		expect(view.queryByText(i18n.ts.announcements)).toBeNull();
		expect(view.queryByText('Loading')).toBeNull();
		expect(view.queryByRole('navigation', { hidden: true })).toBeNull();
	} finally {
		$i!.isModerator = true;
	}
});

test('a failed panel read can retry on reconnect without replaying after success', async () => {
	const read = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue('Loaded');
	const panel = defineComponent({
		async setup() {
			const label = await read();
			return () => h('span', label);
		},
		template: '<span/>',
	});
	const local = new Nirax([{ path: '/panel', component: panel }], '/panel', true, {});
	const view = render(NestedRouterView, { global: { provide: { [DI.router]: local }, stubs: {
		MkLoading: true, MkError: { template: '<div>Retry</div>' },
	} } });
	await view.findByText('Retry');
	window.dispatchEvent(new Event('online'));
	await view.findByText('Loaded');
	window.dispatchEvent(new Event('online'));
	await nextTick();
	expect(read).toHaveBeenCalledTimes(2);
});
