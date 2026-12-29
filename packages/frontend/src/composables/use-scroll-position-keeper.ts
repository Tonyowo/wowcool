/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { throttle } from 'throttle-debounce';
import { nextTick, onActivated, onDeactivated, onUnmounted, watch } from 'vue';
import type { Ref } from 'vue';

// note render skippingがオンだとズレるため、遷移直前にスクロール範囲に表示されているdata-scroll-anchor要素を特定して、復元時に当該要素までスクロールするようにする

// Most touches land on a visible card. Avoid measuring the offscreen tail
// of a long feed. Probe just above narrow card gaps before falling back to a full scan.
export function visibleScrollAnchor(container: HTMLElement, rect: DOMRect): HTMLElement | null {
	const x = rect.left + rect.width / 2;
	const y = rect.top + rect.height / 2;
	for (const offset of [0, 16]) {
		const hit = window.document.elementFromPoint?.(x, y - offset);
		const anchor = hit?.closest<HTMLElement>('[data-scroll-anchor]');
		if (anchor && container.contains(anchor)) return anchor;
	}
	return null;
}

export function isNavigationActivation(event: KeyboardEvent): boolean {
	if (event.isComposing || event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return false;
	const target = event.target;
	return !(target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]')));
}

export function useScrollPositionKeeper(scrollContainerRef: Ref<HTMLElement | null | undefined>): void {
	let anchorId: string | null = null;
	// キャプチャ時のアンカー要素上端のコンテナ上端からの距離
	let anchorContainerLocalY = 0;
	let savedScrollTop = 0;
	let ready = true;
	let generation = 0;
	let timer: number | undefined;

	function cancelRestore() {
		generation++;
		window.clearTimeout(timer);
		ready = true;
	}

	onUnmounted(cancelRestore);

	watch(scrollContainerRef, (el, _, cleanup) => {
		if (!el) return;

		const captureAnchor = () => {
			if (!el) return;
			if (!ready || !el.isConnected) return;
			savedScrollTop = el.scrollTop;
			anchorId = null;

			if (savedScrollTop < 100) {
				// 上部にいるときはanchorを参照するとズレの原因になるし位置復元するメリットも乏しいため設定しない
				return;
			}

			const scrollContainerRect = el.getBoundingClientRect();
			const viewPosition = scrollContainerRect.top + scrollContainerRect.height / 2;

			const visible = visibleScrollAnchor(el, scrollContainerRect);
			const anchorEls = visible ? [visible] : el.querySelectorAll<HTMLElement>('[data-scroll-anchor]');
			for (let i = anchorEls.length - 1; i > -1; i--) { // 下から見た方が速い
				const anchorEl = anchorEls[i];
				const anchorTop = anchorEl.getBoundingClientRect().top;
				// 上端が viewPosition 以下の最初の要素（＝中央を跨ぐか、中央より上にある中で最も近いもの）を選択する
				// 最下部スクロール時に min-height による空白に viewPosition が入った場合も最後のアイテムをキャプチャできる
				if (anchorTop <= viewPosition) {
					anchorId = anchorEl.getAttribute('data-scroll-anchor');
					anchorContainerLocalY = anchorTop - scrollContainerRect.top;
					break;
				}
			}
		};

		// ほんとはscrollイベントじゃなくてonBeforeDeactivatedでやりたい
		// https://github.com/vuejs/vue/issues/9454
		// https://github.com/vuejs/rfcs/pull/284
		const captureOnScroll = throttle(1000, captureAnchor);
		// KeepAlive detaches the element before onDeactivated. Browsers then
		// report zero even if the user left the page partway down a list.
		const onScroll = () => {
			if (!ready || !el.isConnected) return;
			// A tab switch or swipe back may happen between throttled captures.
			// Never let an older anchor override the more recent pixel position.
			if (savedScrollTop !== el.scrollTop) anchorId = null;
			savedScrollTop = el.scrollTop;
			if (savedScrollTop >= 100) captureOnScroll();
		};
		el.addEventListener('scroll', onScroll, { passive: true });
		// スクロール後すぐにクリックするとthrottleによりanchorIdが古いまま残るため、
		// pointerdownで遷移直前のアンカーを同期的に取得する
		const beforeInput = () => {
			cancelRestore();
			captureAnchor();
		};
		// Cards stop propagation when opening a post. Save before their handlers run.
		const onKeyDown = (event: KeyboardEvent) => {
			if (isNavigationActivation(event)) beforeInput();
			else cancelRestore();
		};
		el.addEventListener('pointerdown', beforeInput, { capture: true, passive: true });
		el.addEventListener('wheel', cancelRestore, { passive: true });
		el.addEventListener('keydown', onKeyDown, true);
		cleanup(() => {
			captureOnScroll.cancel();
			el.removeEventListener('scroll', onScroll);
			el.removeEventListener('pointerdown', beforeInput, true);
			el.removeEventListener('wheel', cancelRestore);
			el.removeEventListener('keydown', onKeyDown, true);
		});
	}, {
		immediate: true,
	});

	const restore = () => {
		const scrollContainer = scrollContainerRef.value;
		if (!scrollContainer) return;
		const scrollAnchorEl = anchorId && scrollContainer.querySelector<HTMLElement>(`[data-scroll-anchor="${CSS.escape(anchorId)}"]`);
		if (!scrollAnchorEl) {
			if (scrollContainer.scrollTop === 0 && savedScrollTop > 0) scrollContainer.scrollTop = savedScrollTop;
			return;
		}
		const anchorRect = scrollAnchorEl.getBoundingClientRect();
		// anchorContentY: コンテンツ先頭からのアンカー要素上端の距離（scrollTopに依存しない）
		const anchorContentY = scrollContainer.scrollTop + anchorRect.top - scrollContainer.getBoundingClientRect().top;
		// キャプチャ時と同じ scrollTop になるよう直接セット（コンテナ高さ変化に依存しない）
		scrollContainer.scrollTop = anchorContentY - anchorContainerLocalY;
	};

	onDeactivated(() => {
		cancelRestore();
		ready = false;
	});

	onActivated(() => {
		if (ready) return;
		const current = ++generation;
		restore();
		nextTick(() => {
			if (current !== generation) return;
			restore();
			timer = window.setTimeout(() => {
				restore();
				ready = true;
			}, 100);
		});
	});
}
