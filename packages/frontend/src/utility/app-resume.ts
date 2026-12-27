/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/** Coalesce the events emitted together when a sleeping tab or standalone app returns. */
export function onAppResume(refresh: () => void) {
	let timer: number | undefined;
	let blurred = false;

	function blur() {
		blurred = true;
	}

	function focus() {
		// Switching between two visible windows need not change page visibility.
		if (blurred) schedule();
		blurred = false;
	}

	function schedule() {
		window.clearTimeout(timer);
		if (window.document.hidden || navigator.onLine === false) return;
		timer = window.setTimeout(() => {
			if (!window.document.hidden && navigator.onLine !== false) refresh();
		}, 160);
	}

	function restored(event: PageTransitionEvent) {
		if (event.persisted) schedule();
	}

	window.addEventListener('blur', blur);
	window.addEventListener('focus', focus);
	window.addEventListener('online', schedule);
	window.addEventListener('pageshow', restored);
	window.document.addEventListener('visibilitychange', schedule);
	return () => {
		window.clearTimeout(timer);
		window.removeEventListener('blur', blur);
		window.removeEventListener('focus', focus);
		window.removeEventListener('online', schedule);
		window.removeEventListener('pageshow', restored);
		window.document.removeEventListener('visibilitychange', schedule);
	};
}
