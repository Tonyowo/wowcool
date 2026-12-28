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

	function clearGesture() {
		finishTouchDrag(false);
	}

	function onScroll(ev: Event) {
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
		if (options.locked?.()) return clearGesture();
		tiles = Array.from(options.rootEl.value?.querySelectorAll<HTMLElement>('[data-grid-sort-id]') ?? []);
		// Use fixed slots for hit testing: the displaced thumbnails must not move the targets.
		slots = tiles.map(tile => tile.getBoundingClientRect());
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
					tile.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
						duration: 160, easing: 'cubic-bezier(.2,0,0,1)',
					});
				}
			});
		}
	}

	function move(x: number, y: number) {
		touchDragOffsetX.value = x - startX;
		touchDragOffsetY.value = y - startY;
		touchDropTargetItemId.value = findDropTargetItemId(x, y);
	}

	function onItemMouseDown(item: T, ev: MouseEvent) {
		if (!options.composer?.() || options.locked?.() || ev.button !== 0 || activeTouchId != null || options.getItems().length < 2) return;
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
		if (touchDraggingItemId.value) move(touch.clientX, touch.clientY);
		finishTouchDrag(true);
	}

	function onWindowTouchCancel(ev: TouchEvent) {
		if (getTrackedTouch(ev) == null) return;
		finishTouchDrag(false);
	}

	function onItemTouchStart(item: T, ev: TouchEvent) {
		if (options.locked?.() || options.getItems().length < 2 || ev.touches.length !== 1 || touchDraggingItemId.value != null) return;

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
