/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { getHTMLElementOrNull } from '@/utility/get-dom-node-or-null.js';

type FocusTrapOptions = {
	zIndex: number;
	opener?: HTMLElement | null;
	hasInteractionWithOtherFocusTrappedEls?: boolean;
};

const focusTrapElements = new Map<HTMLElement, FocusTrapOptions>();
const ignoreElements = [
	'script',
	'style',
];

function containsFocusTrappedElements(el: HTMLElement): boolean {
	return Array.from(focusTrapElements.keys()).some((focusTrapElement) => {
		return el.contains(focusTrapElement);
	});
}

function getHighestZIndexElement(): { el: HTMLElement; zIndex: number; } | null {
	let highestZIndexElement: HTMLElement | null = null;
	let highestZIndex = -Infinity;

	focusTrapElements.forEach(({ zIndex }, el) => {
		if (zIndex > highestZIndex) {
			highestZIndex = zIndex;
			highestZIndexElement = el;
		}
	});

	return highestZIndexElement == null ? null : {
		el: highestZIndexElement,
		zIndex: highestZIndex,
	};
}

// When a transient popup opens a dialog, the selected row will be gone by the
// time that dialog closes. Retain the original trigger instead.
export function modalOpener(target: HTMLElement | null): HTMLElement | null {
	const menu = target?.closest('[role="menu"]');
	if (menu) {
		for (const [root, { opener }] of focusTrapElements) {
			if (opener && root.contains(menu)) return opener;
		}
	}
	return target;
}

export function isTopFocusTrap(el: HTMLElement): boolean {
	return getHighestZIndexElement()?.el === el && !el.closest('[inert]');
}

function releaseFocusTrap(el: HTMLElement): void {
	focusTrapElements.delete(el);
	if (el.inert === true) {
		el.inert = false;
	}

	if (el.parentElement != null && el !== window.document.body) {
		const highestZIndexElement = getHighestZIndexElement();

		el.parentElement.childNodes.forEach((siblingNode) => {
			const siblingEl = getHTMLElementOrNull(siblingNode);
			if (!siblingEl) return;
			if (
				siblingEl !== el &&
				(
					highestZIndexElement == null ||
					siblingEl === highestZIndexElement.el ||
					siblingEl.contains(highestZIndexElement.el)
				)
			) {
				siblingEl.inert = false;
			} else if (
				highestZIndexElement != null &&
				siblingEl !== highestZIndexElement.el &&
				!siblingEl.contains(highestZIndexElement.el) &&
				!ignoreElements.includes(siblingEl.tagName.toLowerCase())
			) {
				siblingEl.inert = true;
			} else {
				siblingEl.inert = false;
			}
		});
		releaseFocusTrap(el.parentElement);
	}
}

function applyFocusTrap(el: HTMLElement, hasInteractionWithOtherFocusTrappedEls: boolean): void {
	if (el.inert === true) {
		el.inert = false;
	}

	if (el.parentElement != null && el !== window.document.body) {
		el.parentElement.childNodes.forEach((siblingNode) => {
			const siblingEl = getHTMLElementOrNull(siblingNode);
			if (!siblingEl) return;
			if (
				siblingEl !== el &&
				(
					hasInteractionWithOtherFocusTrappedEls === false ||
					(!focusTrapElements.has(siblingEl) && !containsFocusTrappedElements(siblingEl))
				) &&
				!ignoreElements.includes(siblingEl.tagName.toLowerCase())
			) {
				siblingEl.inert = true;
			}
		});
		applyFocusTrap(el.parentElement, hasInteractionWithOtherFocusTrappedEls);
	}
}

export function focusTrap(el: HTMLElement, options: FocusTrapOptions): { release: () => void; } {
	const highestZIndexElement = getHighestZIndexElement();
	const { zIndex, hasInteractionWithOtherFocusTrappedEls = false } = options;

	if (highestZIndexElement != null && zIndex < highestZIndexElement.zIndex) {
		// Keep the lower layer registered so it can become active when the higher layer is released.
		focusTrapElements.set(el, options);
		applyFocusTrap(highestZIndexElement.el, hasInteractionWithOtherFocusTrappedEls);
	} else {
		applyFocusTrap(el, hasInteractionWithOtherFocusTrappedEls);
		focusTrapElements.set(el, options);
	}

	return {
		release: () => {
			releaseFocusTrap(el);
		},
	};
}
