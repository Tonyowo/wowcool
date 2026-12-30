/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { onActivated, onBeforeUnmount, onDeactivated, onMounted, watch } from 'vue';
import type { Ref } from 'vue';
import { getScrollContainer } from '@@/js/scroll.js';
import { isNavigationActivation, visibleScrollAnchor } from '@/composables/use-scroll-position-keeper.js';
import { $i } from '@/i.js';
import { mainRouter, useRouter } from '@/router.js';

type Position = { key: string; index: number; id: string; nextId?: string; top: number; order?: string[] };

// Read only the filter stored with this exact account and history entry.
// Callers still need to validate it against the available filters.
export function readingScope(): string | undefined {
	const router = useRouter();
	const key = window.history.state?.communityPosition?.key;
	if (router !== mainRouter || typeof key !== 'string') return;
	try {
		const parts: unknown = JSON.parse(key);
		if (Array.isArray(parts) && parts.length === 3 && parts[0] === ($i?.id ?? null) &&
			parts[1] === router.getCurrentFullPath() && typeof parts[2] === 'string') return parts[2];
	} catch {
		// An older or invalid entry should open the default view.
	}
	return undefined;
}

// Only the current history entry may reorder fresh, still-visible results.
// Never retain post objects or use a position from another account or panel.
export function recommendationReturnOrder(scope: 'hot' | 'topics' = 'hot'): string[] {
	const router = useRouter();
	const path = router.getCurrentFullPath();
	if (router !== mainRouter || path.split('#')[0] !== '/explore') return [];
	const entry = window.history.state?.communityPosition;
	if (entry?.key !== JSON.stringify([$i?.id, path, scope]) || !Array.isArray(entry.order)) return [];
	return entry.order.slice(0, 60).filter((id: unknown) => typeof id === 'string');
}

// The footer pushes a new entry and tab switches replace the current one.
// Keep only two anchors in memory, never posts or a cross-account history.
const timelines = new Map<string, Position>();

// Cold pages need to wait for the list and late image layout.
export function useReadingPosition(
	root: Ref<HTMLElement | null>,
	scope: () => string | undefined,
	loadMore?: (distance: number) => Promise<void> | undefined,
) {
	const router = useRouter();
	if (router !== mainRouter) return;
	let detach: (() => void) | undefined;

	function attach() {
		if (detach || !root.value || !scope()) return;
		const content = root.value;
		const scroller = getScrollContainer(content);
		if (!scroller) return;
		const container = scroller;
		const path = router.getCurrentFullPath();
		const tab = scope();
		const key = JSON.stringify([$i?.id, path, tab]);
		const timeline = $i && (tab === 'local' || tab === 'home') && ['/', '/#local', '/#home'].includes(path) ? tab : null;
		const recommendation = (tab === 'hot' || tab === 'topics') && path.split('#')[0] === '/explore';
		const memoryKey = JSON.stringify([$i?.id, tab]);
		const previous = timeline ? timelines.get(timeline) : undefined;
		const entry = window.history.state?.communityPosition;
		const saved = entry?.key === key ? entry : previous?.key === memoryKey ? previous : undefined;
		const entries = () => [...content.querySelectorAll<HTMLElement>('[data-scroll-anchor]')];
		const current = () => content.isConnected && router.getCurrentFullPath() === window.location.pathname + window.location.search + window.location.hash
			&& path === router.getCurrentFullPath() && tab === scope();
		let restoring = saved != null && Number.isSafeInteger(saved.index) && saved.index >= 0 && Number.isFinite(saved.top);
		let loading = false;
		// Search pages can contain just 15 results. Budget by depth, with a hard
		// ceiling even for stale history entries or an unavailable target.
		let remaining = restoring ? Math.min(40, 2 + Math.ceil(saved.index / 15)) : 0;
		let timer: number | undefined;
		let settledCapture: number | undefined;
		let settling = false;
		const checks: number[] = [];
		let pageFrame: number | undefined;
		const observer = new ResizeObserver(() => { void restore(false, true); });
		// On a cold return a timeline can replace its placeholder before the next
		// ResizeObserver pass. Align the first batch before the browser paints it.
		let firstBatch: MutationObserver | undefined;

		function finishSettling() {
			firstBatch?.disconnect();
			if (timeline) delete content.dataset.restoringReadingPosition;
		}

		const stop = () => {
			if (!restoring) return;
			restoring = false;
			finishSettling();
			if (pageFrame != null) window.cancelAnimationFrame(pageFrame);
			for (const check of checks) window.clearTimeout(check);
			observer.disconnect();
		};

		async function restore(alignOnly = false, fromResize = false) {
			if (!restoring || loading || !current()) return;
			const list = entries();
			const pastTarget = recommendation || list.length > saved.index + 15 || remaining === 0;
			const previousId = recommendation && Array.isArray(saved.order) ? saved.order[saved.index - 1] : undefined;
			const anchor = list.find(item => item.dataset.scrollAnchor === saved.id)
				?? (pastTarget && saved.nextId ? list.find(item => item.dataset.scrollAnchor === saved.nextId) : undefined)
				?? (previousId ? list.find(item => item.dataset.scrollAnchor === previousId) : undefined);
			if (anchor) {
				// Swapping placeholders for real cards can shift the anchor without
				// changing the outer box. Check again after layout and image decode.
				if (!settling) {
					if (saved === previous) {
						// Give a fresh footer entry its own reload/back position.
						writeHistory({ ...window.history.state, communityPosition: { ...saved, key } });
					}
					settling = true;
					firstBatch?.disconnect();
					// A discussion card can arrive just after the first posts. Watch
					// only insertions next to the anchor, not changes inside posts.
					if (anchor.parentElement) firstBatch?.observe(anchor.parentElement, { childList: true });
					checks.push(window.setTimeout(() => { void restore(); }, 80));
					checks.push(window.setTimeout(() => {
						firstBatch?.disconnect();
						void restore();
					}, 300));
					checks.push(window.setTimeout(() => { void restore(); }, 900));
					checks.push(window.setTimeout(() => {
						void restore();
						finishSettling();
					}, 2000));
				}
				const delta = anchor.getBoundingClientRect().top - container.getBoundingClientRect().top - saved.top;
				if (Math.abs(delta) <= 1) return;
				const target = container.scrollTop + delta;
				container.scrollTop = target;
				// The anchor can be on the last row of a partially restored page.
				if (container.scrollTop >= target - 1) return;
			}
			// New posts can move an old anchor just past the original page.
			if (alignOnly || !list.length || pastTarget || !loadMore) return;
			// Align visible items before paint. Switching the paging button to
			// a spinner changes the observed height, so recheck the need for
			// another page outside this ResizeObserver delivery cycle.
			if (fromResize) {
				pageFrame ??= window.requestAnimationFrame(() => {
					pageFrame = undefined;
					void restore();
				});
				return;
			}
			const page = loadMore(Math.max(0, saved.index + 1 - list.length));
			if (!page) return;
			remaining--;
			loading = true;
			try {
				await page;
			} catch {
				// The list owns the error and its retry UI.
				stop();
				return;
			} finally {
				loading = false;
			}
			if (entries().length > list.length) await restore();
		}

		function capture(target?: EventTarget | null) {
			window.clearTimeout(timer);
			timer = undefined;
			if (restoring || !current()) return;
			const bounds = container.getBoundingClientRect();
			const card = recommendation && target instanceof Element ? target.closest<HTMLElement>('[data-scroll-anchor]') : null;
			const selected = card && content.contains(card) ? card : null;
			if (selected) {
				window.clearTimeout(settledCapture);
				settledCapture = undefined;
			}
			const list = container.scrollTop > 0 || selected ? entries() : [];
			const visible = selected ?? (list.length ? visibleScrollAnchor(content, bounds) : null);
			const index = visible ? list.indexOf(visible) : list.findLastIndex(el => el.offsetHeight && el.getBoundingClientRect().top <= bounds.top + bounds.height / 2);
			const anchor = list[index];
			const state = { ...window.history.state };
			if (anchor?.dataset.scrollAnchor) {
				const position: Position = { key, index, id: anchor.dataset.scrollAnchor, nextId: list[index + 1]?.dataset.scrollAnchor, top: anchor.getBoundingClientRect().top - bounds.top };
				if (recommendation) position.order = list.slice(0, 60).map(el => el.dataset.scrollAnchor ?? '');
				if (timeline) timelines.set(timeline, { ...position, key: memoryKey });
				const old = state.communityPosition;
				if (old?.key === key && old.id === position.id && old.index === index && old.top === position.top && old.nextId === position.nextId &&
					(!recommendation || JSON.stringify(old.order) === JSON.stringify(position.order))) return;
				state.communityPosition = position;
			} else {
				if (timeline) timelines.delete(timeline);
				if (!state.communityPosition) return;
				delete state.communityPosition;
			}
			writeHistory(state);
		}

		function writeHistory(state: unknown) {
			try {
				window.history.replaceState(state, '');
			} catch {
				// Browser history quotas must never interrupt scrolling.
			}
		}

		const delayed = () => {
			if (restoring) return;
			window.clearTimeout(timer);
			timer = window.setTimeout(capture, 150);
			// Offscreen card swaps can change the reading offset after scrolling stops.
			window.clearTimeout(settledCapture);
			settledCapture = window.setTimeout(() => {
				settledCapture = undefined;
				capture();
			}, 650);
		};
		const events = new AbortController();
		const options = { signal: events.signal, passive: true };
		container.addEventListener('scroll', delayed, options);
		const reset = () => {
			stop();
			// Discard both old samples even if a smooth return to the top has not started.
			window.clearTimeout(timer);
			window.clearTimeout(settledCapture);
			timer = settledCapture = undefined;
			if (timeline) timelines.delete(timeline);
			if (window.history.state?.communityPosition?.key === key) {
				const state = { ...window.history.state };
				delete state.communityPosition;
				writeHistory(state);
			}
		};
		router.on('same', reset);
		container.addEventListener('wheel', stop, options);
		window.document.addEventListener('keydown', event => {
			if (event.target instanceof Node && container.contains(event.target)) stop();
			if (isNavigationActivation(event)) capture(event.target);
		}, { ...options, capture: true });
		// Bottom navigation and tab controls are outside the scroll pane.
		window.document.addEventListener('pointerdown', event => {
			if (event.target instanceof Node && container.contains(event.target)) stop();
			capture(event.target);
		}, { ...options, capture: true });
		// Mobile Safari can suspend a standalone window before pagehide or the
		// delayed scroll sample. Preserve an explicit card selection when idle.
		const flushScroll = () => {
			if (timer != null || settledCapture != null) capture();
		};
		window.document.addEventListener('visibilitychange', () => {
			if (window.document.hidden) flushScroll();
		}, options);
		window.addEventListener('pagehide', flushScroll, options);
		const timeout = restoring ? window.setTimeout(stop, remaining > 8 ? 20000 : 6000) : undefined;
		if (restoring) {
			if (timeline || recommendation) {
				// Measuring cards during a reordering animation would store their
				// temporary translated coordinates and cause a second scroll.
				if (timeline) content.dataset.restoringReadingPosition = '';
				firstBatch = new MutationObserver(() => { void restore(true); });
				firstBatch.observe(content, { childList: true, subtree: true });
				void restore(true);
			}
			observer.observe(content);
		}
		detach = () => {
			stop();
			router.off('same', reset);
			events.abort();
			window.clearTimeout(timeout);
			window.clearTimeout(settledCapture);
			window.clearTimeout(timer);
			detach = undefined;
		};
	}

	watch(scope, () => {
		detach?.();
		if (root.value?.isConnected) attach();
	}, { flush: 'post' });
	onMounted(attach);
	onActivated(attach);
	onDeactivated(() => detach?.());
	onBeforeUnmount(() => detach?.());
}
