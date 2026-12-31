/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { onActivated, onDeactivated, ref, watch } from 'vue';
import type { Ref } from 'vue';
import type { entities } from 'misskey-js';
import { prefer } from '@/preferences.js';
import { onAppResume } from '@/utility/app-resume.js';

function canRetry(file: entities.DriveFile, src: string | null) {
	if (!src || src !== file.thumbnailUrl || src === file.url || file.isSensitive || prefer.s.dataSaver.media) return false;
	if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return false;

	let url: URL;
	try {
		url = new URL(src, window.location.href);
	} catch {
		return false;
	}
	const local = url.origin === window.location.origin && url.pathname.startsWith('/files/');
	const cdn = window.location.origin === 'https://wowcool.moe' && url.origin === 'https://cdn.wowcool.moe';
	if ((!local && !cdn) || !/\/thumbnail-[a-z0-9.-]+$/i.test(url.pathname) || url.username || url.password) return false;

	// An image error gives no HTTP status. Use an existing timing entry when
	// available, without probing a file or bypassing the browser's cache.
	const entry = window.performance.getEntriesByName?.(url.href, 'resource').at(-1) as PerformanceResourceTiming | undefined;
	return !entry?.responseStatus || entry.responseStatus === 408 || entry.responseStatus >= 500;
}

export function useThumbnailRetry(file: () => entities.DriveFile, hidden: Ref<boolean>, src: () => string | null, failedPanel?: Readonly<Ref<HTMLElement | null>>) {
	const failed = ref(false);
	const active = ref(true);
	let retried = false;

	onDeactivated(() => { active.value = false; });
	onActivated(() => { active.value = true; });
	watch([src, hidden, () => file().id], () => {
		failed.value = false;
		retried = false;
	});

	watch([failed, active], ([error, enabled], _, cleanup) => {
		if (!error || !enabled || retried || hidden.value || !canRetry(file(), src())) return;
		// Remount the same thumbnail once. Only subscribe to resume events
		// when the page is still offline or hidden after the initial delay.
		let stop: (() => void) | undefined;

		function retry() {
			if (window.document.hidden || navigator.onLine === false) {
				stop ??= onAppResume(retry);
				return;
			}
			stop?.();
			if (failedPanel?.value?.contains(window.document.activeElement) || !canRetry(file(), src())) return;
			retried = true;
			failed.value = false;
		}

		const timer = window.setTimeout(retry, 1200);
		cleanup(() => {
			window.clearTimeout(timer);
			stop?.();
		});
	});

	return failed;
}
