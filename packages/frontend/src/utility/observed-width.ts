/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Older WebViews only supply contentRect. Include padding and borders in both paths.
export function observedWidth(entry: ResizeObserverEntry): number {
	return entry.borderBoxSize?.[0]?.inlineSize ?? (entry.target instanceof HTMLElement ? entry.target.offsetWidth : entry.contentRect.width);
}
