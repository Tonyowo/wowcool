/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { version as productVersion } from '../../../../wowcool.json';
import AboutPage from '@/pages/about.vue';
import About from '@/pages/about.overview.vue';
import { i18n } from '@/i18n.js';

const defaultSite = vi.hoisted(() => ({
	federation: 'none',
	name: 'Example Community',
	description: 'A previous site description',
	iconUrl: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
	serverRules: ['First rule', 'Second rule'],
	ads: [],
	repositoryUrl: 'https://example.org/source',
	providesTarball: true,
}));

const site = vi.hoisted(() => ({ ...defaultSite }));

vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/instance.js', () => ({ instance: site }));
vi.mock('@@/js/config.js', () => ({ version: '2099.1.0', lang: 'ja-JP', host: 'example.org' }));

function overview() {
	return render(About, { global: { stubs: {
		MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
		MkCondensedLine: { template: '<slot/>' },
	} } });
}

afterEach(() => {
	cleanup();
	Object.assign(site, defaultSite);
});

test.each(['overview', 'emojis', 'charts', 'federation'])('an old #%s link opens the overview without a one-item tab bar', initialTab => {
	const view = render(AboutPage, {
		props: { initialTab },
		global: { stubs: {
			PageWithHeader: { props: ['tabs'], template: '<header v-if="tabs?.length"/><slot/>' },
			XOverview: { template: '<p>Overview content</p>' },
			XFederation: true,
		} },
	});
	expect(view.container.querySelector('header')).toBeNull();
	expect(view.getByText('Overview content')).toBeDefined();
});

test('limited federation also routes legacy federation links to the public overview', () => {
	site.federation = 'specified';
	const view = render(AboutPage, {
		props: { initialTab: 'federation' },
		global: { stubs: {
			PageWithHeader: { props: ['tabs'], template: '<header v-for="tab of tabs" :key="tab.key">{{ tab.key }}</header><slot/>' },
			XOverview: { template: '<p>Overview content</p>' },
			XFederation: { template: '<p>Federation content</p>' },
		} },
	});
	expect(view.container.querySelector('header')).toBeNull();
	expect(view.getByText('Overview content')).toBeDefined();
	expect(view.queryByText('Federation content')).toBeNull();
});

test('the overview shows the product version and keeps the site identity, credits and source', () => {
	const view = overview();
	expect(view.getByRole('heading').textContent).toBe(site.name);
	expect(view.getByText(i18n.ts._communityLayout.tagline)).toBeDefined();
	expect(view.container.textContent).not.toContain(site.description);
	expect(view.container.textContent).toContain(productVersion);
	expect(view.container.textContent).not.toContain('2099.1.0');
	expect(!!view.queryByText(i18n.ts._communityGuide.publicTest)).toBe(productVersion.includes('-rc.'));
	expect(view.getByRole('link', { name: i18n.ts._communityGuide.basedOnMisskey }).getAttribute('href')).toBe('/about-misskey');
	expect(view.getByRole('link', { name: i18n.ts.sourceCode }).getAttribute('href')).toBe(site.repositoryUrl);
	expect(view.getByRole('link', { name: i18n.ts._communityGuide.openSourceLicense }).getAttribute('href')).toMatch(/\/LICENSE$/);
});

test.each([
	['哇酷wowcool', '哇酷 wowcool'],
	['哇酷 WowCool', '哇酷 wowcool'],
	['WowCool', 'wowcool'],
	['Example Community', 'Example Community'],
])('formats the brand without renaming other sites (%s)', (configured, displayed) => {
	site.name = configured;
	expect(overview().getByRole('heading').textContent).toBe(displayed);
});

test('the source archive retains its server filename and missing source is still reported', () => {
	site.repositoryUrl = '';
	const view = overview();
	expect(view.getByRole('link', { name: i18n.ts.sourceCode }).getAttribute('href')).toBe('/tarball/misskey-2099.1.0.tar.gz');
	view.unmount();
	site.providesTarball = false;
	const missing = overview();
	expect(missing.queryByRole('link', { name: i18n.ts.sourceCode })).toBeNull();
	expect(missing.getByText(i18n.ts.sourceCodeIsNotYetProvided)).toBeTruthy();
});

test('rules expand in place and keep the configured order', async () => {
	const view = overview();
	const toggle = view.getByRole('button', { name: i18n.ts.serverRules });
	expect(toggle.getAttribute('aria-expanded')).toBe('false');
	expect(view.queryByRole('list')).toBeNull();
	await fireEvent.click(toggle);
	expect(toggle.getAttribute('aria-expanded')).toBe('true');
	expect(view.getByRole('list').id).toBe(toggle.getAttribute('aria-controls'));
	expect(view.getAllByRole('listitem').map(item => item.textContent?.trim())).toEqual(site.serverRules);
	await fireEvent.click(toggle);
	expect(view.queryByRole('list')).toBeNull();
});

test('an empty rules list has no disclosure button', () => {
	site.serverRules = [];
	expect(overview().queryByRole('button', { name: i18n.ts.serverRules })).toBeNull();
});

test('the help link opens rules and returning to overview closes them', async () => {
	const view = overview();
	await view.rerender({ showRules: true });
	expect(view.getByRole('button', { name: i18n.ts.serverRules }).getAttribute('aria-expanded')).toBe('true');
	expect(view.getAllByRole('listitem')).toHaveLength(2);
	await view.rerender({ showRules: false });
	expect(view.queryByRole('list')).toBeNull();
});
