/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, fireEvent } from '@testing-library/vue';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { popupMenu } from '@/os.js';
import Explore from '@/pages/explore.vue';
import { i18n } from '@/i18n.js';
import { recommendationFeedback } from '@/utility/recommendation-feedback.js';

vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn(async () => ({})), misskeyApiGet: vi.fn(async () => []) }));
vi.mock('@/os.js', () => ({ popupMenu: vi.fn() }));
const env = vi.hoisted(() => ({ replace: vi.fn(), scrollToTop: vi.fn(), guest: false, embedded: false }));
vi.mock('@/i.js', () => ({ get $i() { return env.guest ? null : { id: 'alice', policies: { chatAvailability: 'available' } }; } }));
vi.mock('@/router.js', () => {
	const mainRouter = { replace: env.replace, currentRoute: { value: { path: '/explore' } } };
	return { mainRouter, useRouter: () => env.embedded ? { ...mainRouter } : mainRouter };
});
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/pages/explore.interests.vue', () => ({ default: { template: '<div data-testid="interests"/>' } }));
vi.mock('@/ui/_common_/home-sidebar.vue', () => ({ default: { template: `<button type="button" data-testid="sidebar" @click="$emit('edit')"/>` } }));
vi.mock('@/pages/explore.events.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/pages/explore.featured.vue', () => ({ default: { template: `<div data-testid="featured" @click="$emit('refreshed')"/>` } }));
vi.mock('@/pages/explore.users.vue', () => ({ default: { template: '<div data-testid="users"/>' } }));
vi.mock('@/pages/explore.roles.vue', () => ({ default: { template: '<div data-testid="roles"/>' } }));
vi.mock('@/pages/explore.topics.vue', () => ({ default: { props: ['subscriptions'], template: '<div data-testid="topics" :data-subscribed="subscriptions"/>' } }));

const PageHeader = defineComponent({
	props: ['tabs', 'tab'],
	emits: ['update:tab'],
	setup(props, { slots, emit, expose }) {
		expose({ scrollToTop: env.scrollToTop });
		return () => h('section', [
			...props.tabs.map((tab: { key: string; title: string; onClick?: (event: MouseEvent) => void }) => h('button', { onClick: tab.onClick ?? (() => emit('update:tab', tab.key)) }, tab.title)),
			slots.header?.(),
			slots.default?.(),
		]);
	},
});

test('replaces the list at the top only after a successful manual refresh', async () => {
	const view = open('hot', true, true);
	expect(env.scrollToTop).not.toHaveBeenCalled();
	await fireEvent.click(view.getByTestId('featured'));
	expect(env.scrollToTop).toHaveBeenCalledWith('instant');
});

function open(initialTab: string, community = false, mobile = false) {
	return render(Explore, { props: { initialTab }, global: {
		provide: { communityHome: ref(community), communityMobileLayout: ref(mobile), communitySidebarSearch: ref(community && !mobile) },
		stubs: { PageWithHeader: PageHeader, MkPageHeader: { template: '<div data-testid="discovery-tabs"/>' }, MkA: true },
	} });
}

afterEach(() => {
	cleanup();
	env.guest = false;
	env.embedded = false;
	window.history.replaceState(null, '');
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

test.each(['users', 'groups', 'events'])('back from %s returns to the originating page', async tab => {
	const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
	window.history.replaceState({ fromApp: true }, '');
	const view = open(tab, true, true);
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.goBack }));
	expect(back).toHaveBeenCalledOnce();
	expect(env.replace).not.toHaveBeenCalled();
});

test('editing interests does not mount the full directory and back returns to people', async () => {
	const view = open('users', true);
	await fireEvent.click(view.getByTestId('sidebar'));
	expect(view.getByTestId('interests')).toBeTruthy();
	expect(view.queryByTestId('users')).toBeNull();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.goBack }));
	expect(view.getByTestId('sidebar')).toBeTruthy();
});

test.each(['groups', 'users'])('the directory opens from %s and back returns to suggestions', async source => {
	const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
	window.history.replaceState({ fromApp: true }, '');
	const view = open(source, true);
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.more }));
	const menu = vi.mocked(popupMenu).mock.calls[0][0];
	const action = menu.find(item => item && typeof item === 'object' && 'text' in item && item.text === i18n.ts._communityLayout.peopleDirectory);
	if (!action || typeof action !== 'object' || !('action' in action) || typeof action.action !== 'function') throw new Error('Missing member directory');
	await action.action(new PointerEvent('click'));
	expect(env.replace).toHaveBeenCalledWith('/explore', { hash: 'directory' });
	await view.rerender({ initialTab: 'directory' });
	expect(view.getByTestId('users')).toBeTruthy();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.goBack }));
	expect(env.replace).toHaveBeenLastCalledWith('/explore', { hash: 'users' });
	await view.rerender({ initialTab: 'users' });
	expect(view.getByTestId('sidebar')).toBeTruthy();
	expect(back).not.toHaveBeenCalled();
});

test.each([false, true])('direct or embedded links fall back to discovery (embedded=%s)', async embedded => {
	const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
	env.embedded = embedded;
	window.history.replaceState(embedded ? { fromApp: true } : null, '');
	const view = open('users', true);
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.goBack }));
	expect(back).not.toHaveBeenCalled();
	expect(env.replace).toHaveBeenCalledWith('/explore', { hash: undefined });
});

test('tab changes update the hash without overwriting the cached page', async () => {
	const view = open('topics');
	expect(view.getByRole('button', { name: i18n.ts._community.followingTopic }).getAttribute('aria-pressed')).toBe('false');
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.followingTopic }));
	expect(env.replace).toHaveBeenCalledWith('/explore', { hash: 'subscriptions' });
	expect(view.getByTestId('topics').getAttribute('data-subscribed')).toBe('false');
	await view.rerender({ initialTab: 'subscriptions' });
	expect(view.getByTestId('topics').getAttribute('data-subscribed')).toBe('true');
	await view.rerender({ initialTab: 'users' });
	expect(view.getByTestId('users')).toBeTruthy();
	await view.rerender({ initialTab: 'roles' });
	expect(view.getByTestId('roles')).toBeTruthy();
});

test('a shared subscriptions URL falls back to public discovery for a guest', () => {
	env.guest = true;
	const view = open('subscriptions');
	expect(view.getByTestId('topics').getAttribute('data-subscribed')).toBe('false');
	expect(view.queryByRole('button', { name: i18n.ts._community.followingTopic })).toBeNull();
});

test('old channel links open topics and keep groups separate', async () => {
	const view = open('groups');
	expect(view.getByRole('button', { name: i18n.ts._community.publicRooms }).getAttribute('aria-pressed')).toBe('true');
	expect(view.queryByRole('button', { name: i18n.ts.channel })).toBeNull();
	await view.rerender({ initialTab: 'channels' });
	expect(env.replace).toHaveBeenCalledWith('/explore', { hash: 'topics' });
	expect(view.getByTestId('topics')).toBeTruthy();
	expect(view.queryByTestId('featured')).toBeNull();
	cleanup();
	env.guest = true;
	const guest = open('groups');
	expect(guest.queryByRole('button', { name: i18n.ts._community.publicRooms })).toBeNull();
	expect(guest.getByTestId('users')).toBeTruthy();
});

test.each(['categories', 'featured'])('routes old %s links to discovery without a category tab', key => {
	const view = open(key);
	expect(view.queryByRole('button', { name: i18n.ts._community.interestTab })).toBeNull();
	expect(env.replace).toHaveBeenCalledWith('/explore', { hash: 'topics' });
	expect(view.getByTestId('topics')).toBeTruthy();
});

test('desktop keeps recommendations and ranking help without a duplicate title row', async () => {
	const view = open('hot', true);
	expect(view.queryByTestId('discovery-tabs')).toBeNull();
	expect(view.getByTestId('featured')).toBeTruthy();
	expect(view.queryByText(i18n.ts._communityGrowth.weekRange)).toBeNull();
	await view.rerender({ initialTab: 'week' });
	expect(view.getByTestId('featured')).toBeTruthy();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityGrowth.rankingRule }));
	expect(view.getByText(i18n.ts._communityGrowth.rank)).toBeTruthy();
	await view.rerender({ initialTab: 'topics' });
	expect(view.queryByText(i18n.ts._communityGrowth.rank)).toBeNull();
	expect(view.getByText(i18n.ts._community.topicLaunch)).toBeTruthy();
	expect(view.queryByTestId('discovery-tabs')).toBeNull();
});

test('only offers to reset recommendation feedback when there is something to clear', async () => {
	const feedback = recommendationFeedback('alice');
	feedback.reset();
	const view = open('hot', true);
	const settings = view.getByRole('button', { name: i18n.ts._communityGrowth.rankingRule });
	const reset = () => view.queryByRole('button', { name: i18n.ts._communityGrowth.resetPicks });
	await fireEvent.click(settings);
	expect(reset()).toBeNull();
	await fireEvent.click(settings);
	feedback.add('post');
	await fireEvent.click(settings);
	await fireEvent.click(reset()!);
	expect(reset()).toBeNull();
	feedback.refresh();
	expect(feedback.items.value).toEqual([]);
});

test('restoring a cached recommendation panel picks up the preference changed on Topics', async () => {
	const active = ref(true);
	const key = 'topicPicks:alice';
	localStorage.setItem(key, JSON.stringify({ personal: false }));
	try {
		const view = render(defineComponent({
			setup: () => () => h(KeepAlive, null, { default: () => active.value ? h(Explore, { initialTab: 'hot' }) : null }),
		}), { global: {
			provide: { communityHome: ref(true) },
			stubs: { PageWithHeader: PageHeader, MkPageHeader: true },
		} });
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityGrowth.rankingRule }));
		const toggle = () => view.getByRole('switch', { name: i18n.ts._communityGrowth.topicPersonal }) as HTMLInputElement;
		expect(toggle().checked).toBe(false);
		active.value = false;
		await nextTick();
		localStorage.setItem(key, JSON.stringify({ personal: true }));
		active.value = true;
		await nextTick();
		expect(toggle().checked).toBe(true);
	} finally {
		localStorage.removeItem(key);
	}
});

test('mobile keeps the primary navigation above the active controls', async () => {
	const view = open('hot', true, true);
	expect(view.getByTestId('discovery-tabs')).toBeTruthy();
	await view.rerender({ initialTab: 'topics' });
	expect(view.getByTestId('discovery-tabs')).toBeTruthy();
	expect(view.getByText(i18n.ts._community.findTopics)).toBeTruthy();
});
