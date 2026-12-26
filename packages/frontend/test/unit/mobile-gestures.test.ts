/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ref } from 'vue';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { afterEach, expect, test, vi } from 'vitest';
import MkPullToRefresh from '@/components/MkPullToRefresh.vue';
import MkSwiper from '@/components/MkSwiper.vue';
import { haptic } from '@/utility/haptic.js';
import { isHorizontalSwipeSwiping } from '@/utility/touch.js';

vi.mock('@/preferences.js', () => ({ prefer: { r: { enableHorizontalSwipe: { value: true }, animation: { get value() { return animation.value; } } } } }));
vi.mock('@/utility/feedback.js', () => ({ toast: vi.fn() }));
vi.mock('@/utility/haptic.js', () => ({ haptic: vi.fn() }));
vi.mock('@@/js/scroll.js', () => ({ getScrollContainer: (el: HTMLElement) => el }));

const animation = ref(false);

afterEach(() => {
	animation.value = false;
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

function touch(el: Element, type: string, x: number, y: number) {
	const point = { clientX: x, clientY: y } as Touch;
	return fireEvent(el, new TouchEvent(type, {
		bubbles: true,
		touches: type === 'touchend' || type === 'touchcancel' ? [] : [point],
		changedTouches: [point],
	}));
}

test('tab taps replace the outgoing pane immediately and keep the viewport still', async () => {
	animation.value = true;
	const view = render(MkSwiper, { props: { tab: 'local', tabs: [{ key: 'local', title: 'A' }, { key: 'home', title: 'B' }] } });
	const root = view.container.firstElementChild!;
	const old = root.firstElementChild!;
	await view.rerender({ tab: 'home' });
	expect(old.isConnected).toBe(false);
	expect(root.children.length).toBe(1);
	expect(root.firstElementChild?.classList.contains('_contentReady')).toBe(true);
	const pane = root.firstElementChild!;
	await touch(pane, 'touchstart', 80, 100);
	await touch(pane, 'touchmove', 200, 100);
	await touch(pane, 'touchend', 200, 100);
	await view.rerender({ tab: 'local' });
	expect(root.firstElementChild?.classList.contains('_contentReady')).toBe(false);
	expect((root.firstElementChild as HTMLElement).style.getPropertyValue('--offset')).toBe('-24px');
	animation.value = false;
	await view.rerender({ tab: 'home' });
	expect(root.firstElementChild?.classList.contains('_contentReady')).toBe(false);
});

test('a fast swipe changes tabs once, while edge, vertical and interrupted gestures do not', async () => {
	const view = render(MkSwiper, { props: { tab: 'local', tabs: [{ key: 'local', title: 'A' }, { key: 'home', title: 'B' }] } });
	const el = view.container.firstElementChild!.firstElementChild!;
	for (const [x, y, end] of [[window.innerWidth - 4, 100, 'touchend'], [300, 400, 'touchend'], [300, 100, 'touchcancel']] as const) {
		await touch(el, 'touchstart', x, 100);
		await touch(el, 'touchmove', x - 190, y);
		await touch(el, end, x - 190, y);
		expect(isHorizontalSwipeSwiping.value).toBe(false);
		expect(view.emitted('swiped')).toBeUndefined();
	}
	await touch(el, 'touchstart', 300, 100);
	await touch(el, 'touchmove', 80, 100);
	await touch(el, 'touchend', 80, 100);
	expect(view.emitted('swiped')).toEqual([['home', 'left']]);
});

test('cancel clears the pull prompt and only a released pull refreshes, even after failure', async () => {
	const refresher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	const view = render(MkPullToRefresh, { props: { refresher }, global: { stubs: { MkLoading: true } } });
	const el = view.container.firstElementChild!;
	const pull = async () => {
		await touch(el, 'touchstart', 80, 100);
		await touch(el, 'touchmove', 80, 270);
		await touch(el, 'touchmove', 80, 220);
		await touch(el, 'touchmove', 80, 300);
	};
	await pull();
	expect(haptic).toHaveBeenCalledTimes(1);
	await touch(el, 'touchcancel', 80, 300);
	expect(el.childElementCount).toBe(0);
	expect(refresher).not.toHaveBeenCalled();
	for (const count of [1, 2]) {
		await pull();
		await touch(el, 'touchend', 80, 300);
		await waitFor(() => expect(el.childElementCount).toBe(0));
		expect(refresher).toHaveBeenCalledTimes(count);
	}
	expect(warn).toHaveBeenCalledWith('Pull to refresh failed', expect.any(Error));
});

test('edge swipes and offline pulls leave the current list intact', async () => {
	const refresher = vi.fn();
	const view = render(MkPullToRefresh, { props: { refresher }, global: { stubs: { MkLoading: true } } });
	const el = view.container.firstElementChild!;
	vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
	for (const x of [8, window.innerWidth - 8, 120]) {
		await touch(el, 'touchstart', x, 100);
		await touch(el, 'touchmove', x, 305);
		expect(el.childElementCount).toBe(x === 120 ? 1 : 0);
		await touch(el, 'touchend', x, 305);
		await waitFor(() => expect(el.childElementCount).toBe(0));
	}
	expect(refresher).not.toHaveBeenCalled();
});
