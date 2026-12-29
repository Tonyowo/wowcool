/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import { mainRouter } from '@/router.js';
import { usePanelScroll } from '@/composables/use-panel-scroll.js';
import { visibleScrollAnchor } from '@/composables/use-scroll-position-keeper.js';

vi.mock('@/router.js', async () => {
	const { ref } = await import('vue');
	return { mainRouter: { currentRef: ref({ _parsedRoute: { fullPath: '/admin/users' } }) } };
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	window.history.replaceState(null, '', '/');
});

function setup(reuse = false) {
	vi.stubGlobal('navigation', undefined);
	window.history.replaceState({ fromApp: true }, '', '/admin/users');
	const route = mainRouter.currentRef.value._parsedRoute;
	route.fullPath = '/admin/users';
	const view = render(defineComponent({
		setup() {
			const root = ref<HTMLElement | null>(null);
			usePanelScroll(mainRouter, '/admin', root, panel => panel.firstElementChild as HTMLElement | null);
			return () => h('div', { ref: root }, [h('section', { key: reuse ? route.fullPath.split('#')[0] : route.fullPath })]);
		},
	}));
	const panel = view.container.firstElementChild!;
	const page = () => panel.firstElementChild as HTMLElement;
	const fill = () => {
		Object.defineProperties(page(), { clientHeight: { value: 400 }, scrollHeight: { value: 1200 } });
		page().appendChild(document.createElement('div'));
	};
	const go = async (path: string, state: unknown = {}) => {
		window.history.replaceState(state, '', path);
		route.fullPath = path;
		await nextTick();
		await nextTick();
	};
	return { page, fill, go };
}

test('nested forms restore the latest offset in both directions and never reuse a fresh link', async () => {
	const { page, fill, go } = setup();
	const users = window.history.state;
	expect(users.fromApp).toBe(true);
	page().scrollTop = 510;
	await go('/admin/verification');
	const verification = window.history.state;
	page().scrollTop = 123;
	await go('/admin/users', users);
	fill();
	await waitFor(() => expect(page().scrollTop).toBe(510));
	page().scrollTop = 0;
	await go('/admin/verification', verification);
	fill();
	await waitFor(() => expect(page().scrollTop).toBe(123));
	await go('/admin/users', users);
	fill();
	await nextTick();
	expect(page().scrollTop).toBe(0);
	await go('/admin/verification');
	fill();
	await nextTick();
	expect(page().scrollTop).toBe(0);
});

test('returning from a subsection restores an explicit zero in a shared scroller', async () => {
	const { page, fill, go } = setup(true);
	const users = window.history.state;
	fill();
	await go('/admin/users#details');
	const shared = page();
	shared.scrollTop = 300;
	await go('/admin/users', users);
	expect(page()).toBe(shared);
	expect(shared.scrollTop).toBe(0);
});

test.each(['wheel', 'pointerdown', 'keydown', 'touchstart'])('late panel results respect %s outside the form', async event => {
	const { page, fill, go } = setup();
	const users = window.history.state;
	page().scrollTop = 510;
	await go('/admin/verification');
	await go('/admin/users', users);
	document.body.dispatchEvent(new Event(event, { bubbles: true }));
	page().scrollTop = 30;
	fill();
	await new Promise(resolve => window.setTimeout(resolve, 10));
	expect(page().scrollTop).toBe(30);
});

test('a feed gap uses the card immediately above it and ignores unrelated panels', () => {
	const feed = document.createElement('div');
	const card = document.createElement('article');
	card.dataset.scrollAnchor = 'read';
	feed.appendChild(card);
	const other = card.cloneNode();
	const hit = vi.fn().mockReturnValueOnce(other).mockReturnValueOnce(card);
	const old = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
	Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hit });
	try {
		expect(visibleScrollAnchor(feed, new DOMRect(0, 0, 320, 600))).toBe(card);
		expect(hit.mock.calls).toEqual([[160, 300], [160, 284]]);
	} finally {
		if (old) Object.defineProperty(document, 'elementFromPoint', old);
		else Reflect.deleteProperty(document, 'elementFromPoint');
	}
});
