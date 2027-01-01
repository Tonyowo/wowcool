/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { ref } from 'vue';
import { prefer } from '@/preferences.js';
import { $i } from '@/i.js';
import Timeline from '@/pages/timeline.vue';
import KupingFrame from '@/pages/kuping-frame.vue';

const { replace, push, save } = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), save: vi.fn() }));
vi.mock('@/router.js', () => ({ useRouter: () => ({ replace, push, currentRoute: { value: { path: '/' } } }) }));
vi.mock('@/pages/kuping-nav.vue', () => ({ default: {} }));
vi.mock('@/components/global/MkPageHeader.vue', () => ({ default: {} }));
vi.mock('@/i.js', () => ({ $i: { id: 'reader', policies: { ltlAvailable: true } } }));
vi.mock('@/store.js', () => {
	const tl = { src: 'home', filter: { onlyFiles: true, withRenotes: true, withReplies: true, withSensitive: false } };
	return { store: { r: { tl: ref(tl), plazaFilter: ref({}) }, s: { tl }, set: save } };
});
vi.mock('@/preferences.js', () => ({ prefer: { r: { communityDesktopNavigation: ref(true), homeDefaultFeed: ref('local'), homeFirstFeed: ref('local') }, model: () => ref(false) } }));
vi.mock('@/composables/use-reading-position.js', () => ({ useReadingPosition: vi.fn() }));
vi.mock('@/composables/use-topic-subscriptions.js', () => ({ useTopicSubscriptions: () => ({ topics: ref([]) }) }));
vi.mock('@/composables/use-discussion-updates.js', () => ({ useDiscussionUpdates: () => ({ rows: ref([]) }) }));
vi.mock('@/utility/discussion-selection.js', () => ({ discussionToResume: () => null, discussionPreferences: () => ({ personalize: false, hidden: [] }) }));
vi.mock('@/stream.js', () => ({}));
vi.mock('@/cache.js', () => ({}));
vi.mock('@/os.js', () => ({}));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/pages/plaza-discussion.vue', () => ({ default: {} }));
vi.mock('@/ui/_common_/announcements.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/pages/explore.season.vue', () => ({ default: {} }));
vi.mock('@/components/MkPostForm.vue', () => ({ default: {} }));
vi.mock('@/components/MkStreamingNotesTimeline.vue', () => ({ default: {
	props: ['src', 'onlyFiles'],
	template: '<div data-testid="feed" :data-media-only="onlyFiles">{{ src }}</div>',
} }));

function open(initialFeed?: string, mobile = false) {
	return render(Timeline, {
		props: { initialFeed },
		global: {
			provide: { communityHome: ref(true), communityMobileLayout: ref(mobile) },
			stubs: {
				PageWithHeader: {
					props: ['tab', 'tabs'],
					template: `<div><button v-for="item in tabs" @click="$emit('update:tab', item.key)">{{ item.key }}</button><slot/></div>`,
				},
				MkA: true, MkTip: true,
			},
		},
	});
}

afterEach(() => {
	cleanup();
	prefer.r.homeDefaultFeed.value = 'local';
	prefer.r.homeFirstFeed.value = 'local';
	$i!.policies.ltlAvailable = true;
	vi.clearAllMocks();
});

test.each([true, false])('switching from following uses the original plaza URL (mobile: %s)', async mobile => {
	const following = open('home', mobile);
	expect(following.getByTestId('feed').textContent).toBe('home');
	await fireEvent.click(following.getByRole('button', { name: 'local' }));
	expect(replace).toHaveBeenCalledWith('/', { hash: undefined });
	following.unmount();
	const plaza = open(undefined, mobile);
	expect(plaza.getByTestId('feed').textContent).toBe('local');
	expect(plaza.getByTestId('feed').getAttribute('data-media-only')).toBe('false');
	await fireEvent.click(plaza.getByRole('button', { name: 'home' }));
	expect(replace).toHaveBeenLastCalledWith('/', { hash: 'home' });
});

test.each(['home', 'local'] as const)('default %s stays independent of tab order and temporary switches', async defaultFeed => {
	prefer.r.homeDefaultFeed.value = defaultFeed;
	for (const first of ['local', 'home'] as const) {
		prefer.r.homeFirstFeed.value = first;
		for (const mobile of [true, false]) {
			const view = open(undefined, mobile);
			const other = defaultFeed === 'local' ? 'home' : 'local';
			expect(view.getAllByRole('button')[0].textContent).toBe(first);
			expect(view.getByTestId('feed').textContent).toBe(defaultFeed);
			await fireEvent.click(view.getByRole('button', { name: other }));
			expect(replace).toHaveBeenLastCalledWith('/', { hash: other });
			view.unmount();
			const alternate = open(other, mobile);
			expect(alternate.getByTestId('feed').textContent).toBe(other);
			await fireEvent.click(alternate.getByRole('button', { name: defaultFeed }));
			expect(replace).toHaveBeenLastCalledWith('/', { hash: undefined });
			alternate.unmount();
			expect(save).not.toHaveBeenCalled();
			expect(prefer.r.homeDefaultFeed.value).toBe(defaultFeed);
		}
	}
});

test('a disabled plaza falls back to following without changing the saved default', () => {
	$i!.policies.ltlAvailable = false;
	const view = open('local');
	expect(view.getByTestId('feed').textContent).toBe('home');
	expect(view.queryByRole('button', { name: 'local' })).toBeNull();
	expect(prefer.r.homeDefaultFeed.value).toBe('local');
	expect(save).not.toHaveBeenCalled();
});

test('old #local links still use the plaza even when following is saved', () => {
	prefer.r.homeDefaultFeed.value = 'home';
	expect(open('local').getByTestId('feed').textContent).toBe('local');
	expect(replace).not.toHaveBeenCalled();
});

test('old #featured links open discovery without mounting a second feed or changing saved preferences', () => {
	expect(open('featured').queryByTestId('feed')).toBeNull();
	expect(replace).toHaveBeenCalledWith('/explore');
	expect(save).not.toHaveBeenCalled();
});

test('mobile work navigation returns to the canonical recommendation and topic pages', async () => {
	const view = render(KupingFrame, {
		props: { current: 'discover' },
		global: {
			provide: { communityMobileLayout: ref(true) },
			stubs: {
				PageWithHeader: {
					props: ['tabs'],
					template: `<div><button v-for="item in tabs" @click="$emit('update:tab', item.key)">{{ item.key }}</button></div>`,
				},
			},
		},
	});
	for (const tab of ['hot', 'topics', 'kuping']) await fireEvent.click(view.getByRole('button', { name: tab }));
	expect(push.mock.calls).toEqual([['/explore', { hash: undefined }], ['/explore', { hash: 'topics' }]]);
});
