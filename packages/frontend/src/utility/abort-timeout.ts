/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Some WebViews support abortable fetch but lack the static timeout factory.
// Install before boot modules can start account and preference requests.
if (typeof AbortSignal.timeout !== 'function') {
	Object.defineProperty(AbortSignal, 'timeout', {
		configurable: true,
		writable: true,
		value(ms: number): AbortSignal {
			const controller = new AbortController();
			window.setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), ms);
			return controller.signal;
		},
	});
}

export {};
