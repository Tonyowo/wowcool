/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { mainRouter } from '@/router.js';
import { readingScope, recommendationReturnOrder, useReadingPosition } from '@/composables/use-reading-position.js';
import { useScrollPositionKeeper } from '@/composables/use-scroll-position-keeper.js';

vi.mock('@/i.js', () => ({ $i: { id: 'reader' } }));
vi.mock('@/router.js', () => {
	const mainRouter = { on: vi.fn(), off: vi.fn(), getCurrentFullPath: () => window.location.pathname + window.location.search + window.location.hash };
	return { mainRouter, useRouter: () => mainRouter };
});
vi.mock('@@/js/scroll.js', () => ({ getScrollContainer: (el: HTMLElement) => el }));

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	window.history.replaceState(null, '');
});

test('only returns a saved filter for the matching account, path and tab', () => {
	const path = '/explore#subscriptions';
	const scope = JSON.stringify(['subscriptions', '摄影']);
	try {
		for (const key of ['broken', JSON.stringify(['other', path, scope]), JSON.stringify(['reader', '/explore#topics', scope]), JSON.stringify(['reader', path, []])]) {
			window.history.replaceState({ communityPosition: { key } }, '', path);
			expect(readingScope()).toBeUndefined();
		}
		window.history.replaceState({ communityPosition: { key: JSON.stringify(['reader', path, scope]) } }, '', path);
		expect(readingScope()).toBe(scope);
	} finally {
		window.history.replaceState(null, '', '/');
	}
});

function setup(account = 'reader', index = 0, pages = 1, deleted = false) {
	let resize!: () => void;
	vi.stubGlobal('ResizeObserver', class {
		constructor(callback: () => void) {
			resize = callback;
		}

		observe() {}
		disconnect() {}
	});
	const key = JSON.stringify([account, window.location.pathname, 'popular']);
	window.history.replaceState({ communityPosition: { key, id: deleted ? 'gone' : 'saved', nextId: 'saved', index, top: 100 } }, '');
	const root = ref<HTMLElement | null>(null);
	const more = vi.fn(async () => {
		const el = document.createElement('div');
		el.dataset.scrollAnchor = --pages ? String(pages) : 'saved';
		el.getBoundingClientRect = () => new DOMRect(0, 480 - root.value!.scrollTop, 320, 120);
		root.value!.appendChild(el);
	});
	render(defineComponent({
		setup() {
			useReadingPosition(root, () => 'popular', more);
			return () => h('div', { ref: root }, [h('div', { 'data-scroll-anchor': 'new' })]);
		},
	}));
	return { root, resize, more };
}

test.each(['keydown', 'wheel', 'pointerdown', 'none', 'top'])('cached page restoration respects %s during layout settling', async input => {
	vi.useFakeTimers();
	const shown = ref(true);
	const root = ref<HTMLElement | null>(null);
	const Page = defineComponent({
		setup() {
			useScrollPositionKeeper(root);
			return () => h('div', { ref: root }, [h('button')]);
		},
	});
	render(defineComponent({
		setup: () => () => h(KeepAlive, null, { default: () => shown.value ? h(Page) : null }),
	}));
	await nextTick();
	const el = root.value!;
	el.scrollTop = 375;
	el.dispatchEvent(new Event('scroll'));
	el.scrollTop = input === 'top' ? 0 : 111;
	el.dispatchEvent(new Event('scroll'));
	shown.value = false;
	// The browser drops scrollTop when KeepAlive detaches the scroller.
	el.scrollTop = 0;
	await nextTick();
	shown.value = true;
	await nextTick();
	await nextTick();
	expect(el.scrollTop).toBe(input === 'top' ? 0 : 111);
	if (input !== 'none' && input !== 'top') {
		const event = input === 'keydown' ? new KeyboardEvent(input, { key: 'Home', bubbles: true }) : new Event(input, { bubbles: true });
		el.firstElementChild!.dispatchEvent(event);
		el.scrollTop = 0;
	}
	vi.advanceTimersByTime(150);
	expect(el.scrollTop).toBe(input === 'none' ? 111 : 0);
});

test.each(['Enter', ' ', 'pointerdown', 'external'])('restores the latest scroll when leaving via %s between anchor samples', async key => {
	vi.useFakeTimers();
	const shown = ref(true);
	const root = ref<HTMLElement | null>(null);
	const Page = defineComponent({
		setup() {
			useScrollPositionKeeper(root);
			useReadingPosition(root, () => 'popular');
			return () => h('div', { ref: root }, [h('button', { 'data-scroll-anchor': 'card' })]);
		},
	});
	render(defineComponent({
		setup: () => () => h(KeepAlive, null, { default: () => shown.value ? h(Page) : null }),
	}));
	await nextTick();
	const el = root.value!;
	const card = el.firstElementChild as HTMLElement;
	Object.defineProperty(card, 'offsetHeight', { value: 480 });
	el.getBoundingClientRect = () => new DOMRect(0, 0, 320, 600);
	card.getBoundingClientRect = () => new DOMRect(0, 978 - el.scrollTop, 320, 480);
	card.addEventListener('keydown', event => event.stopPropagation());
	card.addEventListener('pointerdown', event => event.stopPropagation());
	for (const top of [766, 846]) {
		el.scrollTop = top;
		el.dispatchEvent(new Event('scroll'));
		vi.advanceTimersByTime(80);
	}
	if (key === 'external') document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
	else if (key === 'pointerdown') card.dispatchEvent(new Event('pointerdown', { bubbles: true }));
	else card.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
	expect(window.history.state?.communityPosition?.top).toBe(132);
	shown.value = false;
	el.scrollTop = 0;
	await nextTick();
	shown.value = true;
	await nextTick();
	await nextTick();
	vi.advanceTimersByTime(150);
	expect(el.scrollTop).toBe(846);
});

test('loads a displaced anchor and stops compensating as soon as the reader scrolls', async () => {
	const { root, resize, more } = setup();
	resize();
	await vi.waitFor(() => expect(root.value!.scrollTop).toBe(380));
	expect(more).toHaveBeenCalledOnce();
	root.value!.dispatchEvent(new Event('wheel'));
	root.value!.scrollTop = 20;
	resize();
	expect(root.value!.scrollTop).toBe(20);
});

test('does not page through another account’s reading position', () => {
	const { more, resize } = setup('another');
	resize();
	expect(more).not.toHaveBeenCalled();
});

test('restores beyond eight pages and realigns after late layout without another resize', async () => {
	const { root, more, resize } = setup('reader', 480, 32);
	resize();
	await vi.waitFor(() => expect(root.value!.scrollTop).toBe(380));
	expect(more).toHaveBeenCalledTimes(32);
	root.value!.scrollTop -= 64;
	await vi.waitFor(() => expect(root.value!.scrollTop).toBe(380));
});

test('coalesces resize notifications and cancels deferred paging when the reader takes over', () => {
	vi.useFakeTimers();
	const { root, resize, more } = setup('reader', 480, 32);
	const schedule = vi.spyOn(window, 'requestAnimationFrame');
	try {
		resize();
		resize();
		expect(schedule).toHaveBeenCalledOnce();
		expect(more).not.toHaveBeenCalled();
		root.value!.dispatchEvent(new Event('wheel'));
		vi.advanceTimersByTime(32);
		expect(more).not.toHaveBeenCalled();
	} finally {
		schedule.mockRestore();
	}
});

test('stops requesting history when scrolling starts during a page fetch', async () => {
	vi.useFakeTimers();
	const { root, resize, more } = setup('reader', 480, 32);
	resize();
	vi.advanceTimersToNextFrame();
	expect(more).toHaveBeenCalledOnce();
	root.value!.dispatchEvent(new Event('wheel'));
	await Promise.resolve();
	resize();
	expect(more).toHaveBeenCalledOnce();
});

test('bounds requests for an unreachable deep anchor', async () => {
	const { resize, more } = setup('reader', 9000, 100);
	resize();
	await vi.waitFor(() => expect(more).toHaveBeenCalledTimes(40));
	resize();
	expect(more).toHaveBeenCalledTimes(40);
});

test('uses the next visible neighbour if the original post disappeared', async () => {
	const { root, resize } = setup('reader', 0, 1, true);
	resize();
	await vi.waitFor(() => expect(root.value!.scrollTop).toBe(380));
});

test('returning to the top explicitly cancels delayed reading restoration', async () => {
	const { root, resize } = setup();
	resize();
	await vi.waitFor(() => expect(root.value!.scrollTop).toBe(380));
	const listener = vi.mocked(mainRouter.on).mock.calls.at(-1);
	expect(listener?.[0]).toBe('same');
	(listener?.[1] as () => void)();
	expect(window.history.state.communityPosition).toBeUndefined();
	root.value!.scrollTop = 0;
	resize();
	expect(root.value!.scrollTop).toBe(0);
});

test('remembers each feed across footer navigation and cache eviction, and forgets the top', () => {
	let resize!: () => void;
	vi.stubGlobal('ResizeObserver', class {
		constructor(callback: () => void) {
			resize = callback;
		}

		observe() {}
		disconnect() {}
	});
	const mount = (scope: string) => {
		window.history.replaceState({ fromApp: true }, '', '/');
		const root = ref<HTMLElement | null>(null);
		const view = render(defineComponent({
			setup() {
				useReadingPosition(root, () => scope);
				return () => h('div', { ref: root }, [h('div', { 'data-scroll-anchor': scope })]);
			},
		}));
		const el = root.value!;
		const card = el.firstElementChild as HTMLElement;
		Object.defineProperty(card, 'offsetHeight', { value: 200 });
		card.getBoundingClientRect = () => new DOMRect(0, 100 - el.scrollTop, 320, 200);
		resize();
		return { el, leave: () => {
			document.body.dispatchEvent(new Event('pointerdown'));
			view.unmount();
		} };
	};
	const plaza = mount('local');
	plaza.el.scrollTop = 250;
	plaza.leave();
	expect(window.history.state.fromApp).toBe(true);
	const following = mount('home');
	expect(following.el.scrollTop).toBe(0);
	following.el.scrollTop = 390;
	following.leave();
	const again = mount('local');
	expect(again.el.scrollTop).toBe(250);
	again.el.dispatchEvent(new Event('wheel'));
	again.el.scrollTop = 0;
	again.leave();
	expect(mount('local').el.scrollTop).toBe(0);
	expect(mount('home').el.scrollTop).toBe(390);
});

test.each(['wheel', 'pointerdown', 'keydown', 'settled', 'unmount'])('repositions a fresh feed before the next resize and releases motion on %s', async reason => {
	vi.useFakeTimers();
	const key = JSON.stringify(['reader', window.location.pathname, 'local']);
	window.history.replaceState({ communityPosition: { key, id: 'saved', index: 0, top: 90 } }, '', '/');
	const root = ref<HTMLElement | null>(null);
	const loadMore = vi.fn();
	const view = render(defineComponent({
		setup() {
			useReadingPosition(root, () => 'local', loadMore);
			return () => h('div', { ref: root });
		},
	}));
	const el = root.value!;
	const saved = document.createElement('article');
	saved.dataset.scrollAnchor = 'saved';
	saved.getBoundingClientRect = () => new DOMRect(0, (saved.previousSibling ? 704 : 610) - el.scrollTop, 320, 180);
	el.appendChild(saved);
	await nextTick();
	expect(el.scrollTop).toBe(520);
	el.prepend(document.createElement('section'));
	await nextTick();
	expect(el.scrollTop).toBe(614);
	expect(loadMore).not.toHaveBeenCalled();
	expect(el.dataset.restoringReadingPosition).toBeDefined();
	if (reason === 'unmount') view.unmount();
	else if (reason === 'settled') vi.advanceTimersByTime(2100);
	else el.dispatchEvent(new Event(reason, { bubbles: true }));
	expect(el.dataset.restoringReadingPosition).toBeUndefined();
	el.scrollTop = 130;
	el.firstElementChild?.remove();
	await nextTick();
	vi.advanceTimersByTime(2200);
	expect(el.scrollTop).toBe(130);
});

test.each(['hot', 'topics'] as const)('a %s card opened below the midpoint takes precedence over a delayed scroll sample', scope => {
	vi.useFakeTimers();
	const path = scope === 'topics' ? '/explore#topics' : '/explore';
	window.history.replaceState(null, '', path);
	try {
		const root = ref<HTMLElement | null>(null);
		render(defineComponent({
			setup() {
				useReadingPosition(root, () => scope);
				return () => h('div', { ref: root }, ['center', 'opened', 'last'].map(id =>
					h('article', { 'data-scroll-anchor': id }, [h('a', 'private text')])));
			},
		}));
		const el = root.value!;
		el.getBoundingClientRect = () => new DOMRect(0, 0, 390, 844);
		for (const [i, card] of [...el.children].entries()) {
			Object.defineProperty(card, 'offsetHeight', { value: 170 });
			card.getBoundingClientRect = () => new DOMRect(0, 320 + 170 * i, 390, 170);
		}
		el.scrollTop = 140;
		el.dispatchEvent(new Event('scroll'));
		window.dispatchEvent(new Event('pagehide'));
		expect(window.history.state.communityPosition.id).toBe('center');
		vi.advanceTimersByTime(160);
		el.children[0].getBoundingClientRect = () => new DOMRect(0, 340, 390, 170);
		window.dispatchEvent(new Event('pagehide'));
		expect(window.history.state.communityPosition.top).toBe(340);
		el.children[1].firstElementChild!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		vi.advanceTimersByTime(700);
		window.dispatchEvent(new Event('pagehide'));
		expect(window.history.state.communityPosition.id).toBe('opened');
		expect(window.history.state.communityPosition.top).toBe(490);
		expect(recommendationReturnOrder(scope)).toEqual(['center', 'opened', 'last']);
		expect(recommendationReturnOrder(scope === 'hot' ? 'topics' : 'hot')).toEqual([]);
		expect(JSON.stringify(window.history.state)).not.toContain('private text');
		window.history.replaceState({ communityPosition: { ...window.history.state.communityPosition, key: JSON.stringify(['other', path, scope]) } }, '');
		expect(recommendationReturnOrder(scope)).toEqual([]);
	} finally {
		window.history.replaceState(null, '', '/');
	}
});

test.each([true, false])('a short recommendation list restores the next or previous neighbour (next available: %s)', next => {
	const key = JSON.stringify(['reader', '/explore', 'hot']);
	const position = { key, id: 'gone', index: 1, nextId: 'after', top: 70, order: ['before', 'gone', 'after'] };
	window.history.replaceState({ communityPosition: position }, '', '/explore');
	try {
		const root = ref<HTMLElement | null>(null);
		const loadMore = vi.fn();
		render(defineComponent({
			setup() {
				useReadingPosition(root, () => 'hot', loadMore);
				return () => h('div', { ref: root }, (next ? ['before', 'after'] : ['before']).map((id, index) =>
					h('article', { 'data-scroll-anchor': id, onVnodeMounted: vnode => {
						const el = vnode.el as HTMLElement;
						el.getBoundingClientRect = () => new DOMRect(0, 270 + index * 170 - root.value!.scrollTop, 390, 170);
					} })));
			},
		}));
		expect(root.value!.scrollTop).toBe(next ? 370 : 200);
		expect(loadMore).not.toHaveBeenCalled();
	} finally {
		window.history.replaceState(null, '', '/');
	}
});

test('a pending scroll sample cannot undo an explicit return to the top', () => {
	vi.useFakeTimers();
	const { root } = setup('different');
	const pane = root.value!;
	const card = pane.firstElementChild as HTMLElement;
	Object.defineProperty(card, 'offsetHeight', { value: 150 });
	pane.scrollTop = 90;
	pane.dispatchEvent(new Event('scroll'));
	const reset = vi.mocked(mainRouter.on).mock.calls.at(-1)![1] as () => void;
	reset();
	vi.advanceTimersByTime(700);
	expect(window.history.state.communityPosition?.id).not.toBe('new');
});
