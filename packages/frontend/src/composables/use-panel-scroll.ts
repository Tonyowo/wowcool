/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { nextTick, onBeforeUnmount, onDeactivated, onMounted, watch } from 'vue';
import type { Ref } from 'vue';
import { mainRouter } from '@/router.js';
import { randomId } from '@/utility/random-id.js';
import type { Router } from '@/router.js';

function entryKey(): string | undefined {
	const key = window.navigation?.currentEntry?.key ?? window.history.state?.panelKey;
	if (key) return key;
	// Older WebKit has no Navigation API. Keep only an opaque entry ID
	// in history, never the settings path, search terms or form data.
	try {
		const panelKey = randomId();
		window.history.replaceState({ ...window.history.state, panelKey }, '');
		return panelKey;
	} catch {
		return undefined;
	}
}

// NestedRouterView replaces the form (and sometimes its scroller) in place.
// Only restore the history entry we left. Fresh links and search anchors
// must still open at the top or at the requested field.
export function usePanelScroll(router: Router, prefix: '/admin' | '/settings', root: Ref<HTMLElement | null>, scroller: (panel: HTMLElement, path: string) => HTMLElement | null) {
	if (router !== mainRouter) return;

	let pending: AbortController | undefined;
	const cancel = () => pending?.abort();
	onBeforeUnmount(cancel);
	onDeactivated(cancel);

	const offsets = new Map<string, number>();
	let current: string | undefined;
	onMounted(() => {
		current = entryKey();
	});

	// Run after the browser entry changes but before Vue replaces the old
	// form. Back and Forward must both save the latest position, even zero.
	watch(() => router.currentRef.value._parsedRoute.fullPath, (path, previous) => {
		cancel();
		const panel = root.value;
		if (!panel?.isConnected || (path !== prefix && !path.startsWith(prefix + '/'))) return;
		const oldPage = scroller(panel, previous);
		if (current && oldPage) {
			offsets.set(current, oldPage.scrollTop);
			if (offsets.size > 32) offsets.delete(offsets.keys().next().value!);
		}
		const last = current;
		current = entryKey();
		if (!current || current === last) return;
		const top = offsets.get(current);
		if (top == null || top < 0) return;

		const controller = new AbortController();
		pending = controller;
		const signal = controller.signal;
		const restore = () => {
			if (signal.aborted || !panel.isConnected) return;
			const page = scroller(panel, path);
			if (!page || !page.clientHeight || (top > 0 && page.scrollHeight <= page.clientHeight)) return;
			page.scrollTop = top;
			if (Math.abs(page.scrollTop - top) < 1) controller.abort();
		};

		// Suspense may show a short placeholder before the list arrives.
		// Stop as soon as the user takes over, including during slow loads.
		void nextTick(() => {
			if (signal.aborted) return;
			restore();
			if (signal.aborted) return;
			const observer = new MutationObserver(restore);
			observer.observe(panel, { childList: true, subtree: true });
			const timer = window.setTimeout(() => controller.abort(), 3000);
			for (const event of ['pointerdown', 'wheel', 'touchstart', 'keydown']) {
				window.addEventListener(event, cancel, { capture: true, passive: true, signal });
			}
			signal.addEventListener('abort', () => {
				window.clearTimeout(timer);
				observer.disconnect();
			});
		});
	});
}
