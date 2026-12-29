/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { nextTick, onBeforeUnmount, ref } from 'vue';
import type { CSSProperties, Ref } from 'vue';

type SortableItem = {
	id: string;
};

export function useLongPressGridSort<T extends SortableItem>(options: {
	rootEl: Ref<HTMLElement | null>;
	getItems: () => T[];
	onReorder: (items: T[]) => void;
	locked?: () => boolean;
	composer?: () => boolean;
	longPressDelayMs?: number;
	moveTolerancePx?: number;
}) {
	const longPressDelayMs = options.longPressDelayMs ?? 280;
	const moveTolerancePx = options.moveTolerancePx ?? 10;

	const touchDraggingItemId = ref<string | null>(null);
	const touchDropTargetItemId = ref<string | null>(null);
	const touchDragOffsetX = ref(0);
	const touchDragOffsetY = ref(0);

	let activeTouchId: number | null = null;
	let pressTimer: number | null = null;
	let pendingItemId: string | null = null;
	let startX = 0;
	let startY = 0;
	let suppressActivationUntil = 0;
	let previousBodyUserSelect: string | null = null;
	let slots: DOMRect[] = [];
	let tiles: HTMLElement[] = [];
	const settling = new Set<Animation>();
	let scrollBox: HTMLElement | null = null;
	let initialScroll = 0;
	let pointerX = 0;
	let pointerY = 0;
	let frame: number | null = null;
	let lastFrame = 0;

	function findScrollBox() {
		for (let el = options.rootEl.value?.parentElement; el; el = el.parentElement) {
			if (el.scrollHeight > el.clientHeight && /^(auto|scroll)$/.test(window.getComputedStyle(el).overflowY)) return el;
		}
		return null;
	}

	function scrollDelta() {
		return scrollBox ? scrollBox.scrollTop - initialScroll : 0;
	}

	function updatePreview() {
		touchDragOffsetX.value = pointerX - startX;
		touchDragOffsetY.value = pointerY - startY + scrollDelta();
		touchDropTargetItemId.value = findDropTargetItemId(pointerX, pointerY);
	}

	function scrollAtEdge(time: number) {
		frame = null;
		const box = scrollBox;
		if (!box || !touchDraggingItemId.value || !slots.length) return;
		const rect = box.getBoundingClientRect();
		const top = Math.max(0, rect.top);
		const bottom = Math.min(window.innerHeight, rect.bottom);
		const edge = Math.min(72, (bottom - top) / 5);
		const distance = Math.min(pointerY - top, bottom - pointerY);
		if (pointerX < rect.left || pointerX > rect.right || distance < 0 || distance >= edge) return;

		// Stop at the first/last row, keeping a valid drop slot under the pointer.
		const up = pointerY - top < edge;
		const remaining = up ? top - slots[0].top + scrollDelta() : slots[slots.length - 1].bottom - scrollDelta() - bottom;
		if (remaining < 1) return;
		const elapsed = Math.min(32, Math.max(1, time - lastFrame));
		lastFrame = time;
		const step = elapsed * (0.1 + 0.85 * (1 - distance / edge) ** 2);
		const before = box.scrollTop;
		box.scrollTop += (up ? -1 : 1) * Math.min(remaining, Math.max(1, step));
		if (box.scrollTop === before) return;
		updatePreview();
		frame = window.requestAnimationFrame(scrollAtEdge);
	}

	function clearGesture() {
		finishTouchDrag(false);
	}

	function onScroll(ev: Event) {
		if (scrollBox && ev.target === scrollBox) {
			updatePreview();
			return;
		}
		if (ev.target === window || (ev.target instanceof Node && ev.target.contains(options.rootEl.value))) clearGesture();
	}

	function onKey(ev: KeyboardEvent) {
		if (ev.key !== 'Escape' || (!pendingItemId && !touchDraggingItemId.value)) return;
		ev.preventDefault();
		ev.stopPropagation();
		clearGesture();
	}

	function cancelMultiTouch(ev: TouchEvent) {
		if (ev.touches.length > 1) clearGesture();
	}

	function clearPressTimer() {
		if (pressTimer != null) {
			window.clearTimeout(pressTimer);
			pressTimer = null;
		}
	}

	function removeWindowListeners() {
		window.removeEventListener('mousemove', onMouseMove);
		window.removeEventListener('mouseup', onMouseUp);
		window.removeEventListener('blur', clearGesture);
		window.removeEventListener('resize', clearGesture);
		window.removeEventListener('scroll', onScroll, true);
		window.removeEventListener('keydown', onKey, true);
		window.removeEventListener('touchstart', cancelMultiTouch, true);
		window.removeEventListener('touchmove', onWindowTouchMove);
		window.removeEventListener('touchend', onWindowTouchEnd);
		window.removeEventListener('touchcancel', onWindowTouchCancel);
	}

	function addWindowListeners() {
		removeWindowListeners();
		window.addEventListener('blur', clearGesture);
		window.addEventListener('resize', clearGesture);
		window.addEventListener('scroll', onScroll, true);
		window.addEventListener('keydown', onKey, true);
		if (activeTouchId == null) {
			window.addEventListener('mousemove', onMouseMove);
			window.addEventListener('mouseup', onMouseUp);
			return;
		}
		window.addEventListener('touchstart', cancelMultiTouch, true);
		window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
		window.addEventListener('touchend', onWindowTouchEnd, { passive: false });
		window.addEventListener('touchcancel', onWindowTouchCancel, { passive: false });
	}

	function resetTouchState() {
		if (frame != null) window.cancelAnimationFrame(frame);
		frame = null;
		scrollBox = null;
		clearPressTimer();
		removeWindowListeners();
		activeTouchId = null;
		pendingItemId = null;
		touchDraggingItemId.value = null;
		touchDropTargetItemId.value = null;
		touchDragOffsetX.value = 0;
		touchDragOffsetY.value = 0;
		if (previousBodyUserSelect != null) window.document.body.style.userSelect = previousBodyUserSelect;
		previousBodyUserSelect = null;
		slots = [];
		tiles = [];
	}

	function startTouchDrag(itemId: string) {
		clearPressTimer();
		if (options.locked?.() || !options.getItems().some(item => item.id === itemId)) return clearGesture();
		// A second quick drag must measure the final slots, not the previous animation.
		for (const animation of settling) animation.cancel();
		settling.clear();
		tiles = Array.from(options.rootEl.value?.querySelectorAll<HTMLElement>('[data-grid-sort-id]') ?? []);
		// Use fixed slots for hit testing: the displaced thumbnails must not move the targets.
		slots = tiles.map(tile => tile.getBoundingClientRect());
		scrollBox = options.composer?.() ? findScrollBox() : null;
		initialScroll = scrollBox?.scrollTop ?? 0;
		pointerX = startX;
		pointerY = startY;
		pendingItemId = null;
		touchDraggingItemId.value = itemId;
		touchDropTargetItemId.value = null;
		touchDragOffsetX.value = 0;
		touchDragOffsetY.value = 0;
		previousBodyUserSelect = window.document.body.style.userSelect;
		window.document.body.style.userSelect = 'none';
	}

	function moveItem(items: T[], sourceId: string, targetId: string): T[] {
		const fromIndex = items.findIndex(item => item.id === sourceId);
		const toIndex = items.findIndex(item => item.id === targetId);

		if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
			return items;
		}

		const nextItems = [...items];
		const [draggedItem] = nextItems.splice(fromIndex, 1);
		nextItems.splice(toIndex, 0, draggedItem);
		return nextItems;
	}

	function getTrackedTouch(ev: TouchEvent): Touch | null {
		if (activeTouchId == null) return null;

		for (const touch of Array.from(ev.touches)) {
			if (touch.identifier === activeTouchId) return touch;
		}

		for (const touch of Array.from(ev.changedTouches)) {
			if (touch.identifier === activeTouchId) return touch;
		}

		return null;
	}

	function findDropTargetItemId(clientX: number, clientY: number): string | null {
		const rootEl = options.rootEl.value;
		if (rootEl == null) return null;

		for (const element of window.document.elementsFromPoint(clientX, clientY)) {
			const targetEl = element.closest<HTMLElement>('[data-grid-sort-id]');
			if (targetEl && !rootEl.contains(targetEl)) return null;
			const targetId = targetEl?.dataset.gridSortId ?? null;

			if (!options.composer?.() && targetId) return targetId;
		}

		// Slot coordinates stay in the original grid, hit testing above uses viewport coordinates.
		clientY += scrollDelta();
		let nearestId: string | null = null;
		let nearestDistance = Number.POSITIVE_INFINITY;

		for (const [i, tileEl] of tiles.entries()) {
			const targetId = tileEl.dataset.gridSortId ?? null;
			if (targetId == null) continue;

			// The group can use display: contents and have no box of its own.
			const rect = slots[i];
			if (!rect.width || !rect.height) continue;
			if (clientX < rect.left - 24 || clientX > rect.right + 24 ||
				clientY < rect.top - 24 || clientY > rect.bottom + 24) continue;

			const centerX = rect.left + rect.width / 2;
			const centerY = rect.top + rect.height / 2;
			const distance = (centerX - clientX) ** 2 + (centerY - clientY) ** 2;

			if (distance < nearestDistance) {
				nearestDistance = distance;
				nearestId = targetId;
			}
		}

		// A short final row still has valid empty columns. Releasing there
		// appends the tile, but releasing outside the grid cancels the drag.
		const last = slots.at(-1);
		if (nearestId == null && options.composer?.() && last && clientY >= last.top && clientY <= last.bottom &&
			slots.some(rect => clientX >= rect.left && clientX <= rect.right)) {
			nearestId = tiles.at(-1)?.dataset.gridSortId ?? null;
		}
		return nearestId === touchDraggingItemId.value ? null : nearestId;
	}

	function finishTouchDrag(applyDrop: boolean) {
		const draggedItemId = touchDraggingItemId.value;
		const dropTargetItemId = touchDropTargetItemId.value;

		const settle = draggedItemId && options.composer?.() && options.rootEl.value?.isConnected
			? tiles.map(tile => ({ tile, rect: tile.getBoundingClientRect() })) : [];
		if (applyDrop && !options.locked?.() && draggedItemId != null && dropTargetItemId != null && draggedItemId !== dropTargetItemId) {
			const currentItems = options.getItems();
			const unchanged = currentItems.length === tiles.length && currentItems.every((item, i) => item.id === tiles[i].dataset.gridSortId);
			const nextItems = unchanged ? moveItem(currentItems, draggedItemId, dropTargetItemId) : currentItems;
			if (nextItems !== currentItems) {
				options.onReorder(nextItems);
			}
		}

		if (draggedItemId != null) {
			suppressActivationUntil = Date.now() + 350;
		}

		resetTouchState();
		if (settle.length) {
			void nextTick(() => {
				for (const { tile, rect } of settle) {
					if (!tile.isConnected || !tile.animate || touchDraggingItemId.value) continue;
					const end = tile.getBoundingClientRect();
					const x = rect.left - end.left;
					const y = rect.top - end.top;
					if (Math.abs(x) + Math.abs(y) < 1) continue;
					const animation = tile.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
						duration: 160, easing: 'cubic-bezier(.2,0,0,1)',
					});
					settling.add(animation);
					animation.onfinish = animation.oncancel = () => settling.delete(animation);
				}
			});
		}
	}

	function move(x: number, y: number) {
		pointerX = x;
		pointerY = y;
		updatePreview();
		if (scrollBox && frame == null) {
			lastFrame = window.performance.now();
			frame = window.requestAnimationFrame(scrollAtEdge);
		}
	}

	function onItemMouseDown(item: T, ev: MouseEvent) {
		if (ev.button !== 0 || activeTouchId != null) return;
		suppressActivationUntil = 0;
		if (!options.composer?.() || options.locked?.() || options.getItems().length < 2) return;
		pendingItemId = item.id;
		startX = ev.clientX;
		startY = ev.clientY;
		addWindowListeners();
	}

	function onMouseMove(ev: MouseEvent) {
		if (ev.buttons === 0) return clearGesture();
		if (pendingItemId && Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 5) startTouchDrag(pendingItemId);
		if (touchDraggingItemId.value) move(ev.clientX, ev.clientY);
	}

	function onMouseUp(ev: MouseEvent) {
		if (ev.button !== 0) return;
		if (touchDraggingItemId.value) move(ev.clientX, ev.clientY);
		finishTouchDrag(true);
	}

	function onWindowTouchMove(ev: TouchEvent) {
		const touch = getTrackedTouch(ev);
		if (touch == null) return;

		const offsetX = touch.clientX - startX;
		const offsetY = touch.clientY - startY;

		if (touchDraggingItemId.value == null) {
			if (Math.hypot(offsetX, offsetY) > moveTolerancePx) {
				clearPressTimer();
			}
			return;
		}

		ev.preventDefault();

		move(touch.clientX, touch.clientY);
	}

	function onWindowTouchEnd(ev: TouchEvent) {
		const touch = Array.from(ev.changedTouches).find(t => t.identifier === activeTouchId);
		if (!touch) return;
		if (touchDraggingItemId.value) {
			if (ev.cancelable) ev.preventDefault();
			move(touch.clientX, touch.clientY);
		}
		finishTouchDrag(true);
	}

	function onWindowTouchCancel(ev: TouchEvent) {
		if (getTrackedTouch(ev) == null) return;
		finishTouchDrag(false);
	}

	function onItemTouchStart(item: T, ev: TouchEvent) {
		if (ev.touches.length !== 1 || touchDraggingItemId.value != null) return;
		suppressActivationUntil = 0;
		if (options.locked?.() || options.getItems().length < 2) return;

		const touch = ev.changedTouches[0];
		if (touch == null) return;

		activeTouchId = touch.identifier;
		pendingItemId = item.id;
		startX = touch.clientX;
		startY = touch.clientY;

		addWindowListeners();
		clearPressTimer();
		pressTimer = window.setTimeout(() => {
			if (pendingItemId !== item.id) return;
			startTouchDrag(item.id);
		}, longPressDelayMs);
	}

	function shouldSuppressActivation(): boolean {
		return touchDraggingItemId.value != null || Date.now() < suppressActivationUntil;
	}

	function previewIndex(index: number) {
		const target = touchDropTargetItemId.value;
		if (!target || !options.composer?.()) return index;
		const from = tiles.findIndex(tile => tile.dataset.gridSortId === touchDraggingItemId.value);
		const to = tiles.findIndex(tile => tile.dataset.gridSortId === target);
		if (from < 0 || to < 0) return index;
		if (index === from) return to;
		if (index > from && index <= to) return index - 1;
		if (index < from && index >= to) return index + 1;
		return index;
	}

	function getTouchDragStyle(itemId: string): CSSProperties | undefined {
		if (touchDraggingItemId.value !== itemId) {
			if (!touchDropTargetItemId.value || !options.composer?.()) return undefined;
			const index = tiles.findIndex(tile => tile.dataset.gridSortId === itemId);
			const next = previewIndex(index);
			if (index < 0 || next === index) return undefined;
			return { transform: `translate(${slots[next].left - slots[index].left}px, ${slots[next].top - slots[index].top}px)` };
		}

		return {
			'--grid-drag-x': `${touchDragOffsetX.value}px`,
			'--grid-drag-y': `${touchDragOffsetY.value}px`,
		};
	}

	onBeforeUnmount(() => {
		finishTouchDrag(false);
	});

	return {
		touchDraggingItemId,
		touchDropTargetItemId,
		onItemTouchStart,
		onItemMouseDown,
		previewIndex,
		shouldSuppressActivation,
		getTouchDragStyle,
	};
}
