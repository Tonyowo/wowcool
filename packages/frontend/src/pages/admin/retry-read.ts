/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { onActivated, onDeactivated, ref, watch } from 'vue';
import { onAppResume } from '@/utility/app-resume.js';

// Do not keep staff snapshots or repeat a request after an API permission error.
export function isInterruptedRead(error: unknown) {
	return error instanceof TypeError || (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError'));
}

export function useRetryRead(interrupted: () => boolean, retry: () => void) {
	const active = ref(true);
	onDeactivated(() => active.value = false);
	onActivated(() => active.value = true);
	watch(() => active.value && interrupted(), (needsRetry, _, cleanup) => {
		if (needsRetry) cleanup(onAppResume(retry));
	});
}
