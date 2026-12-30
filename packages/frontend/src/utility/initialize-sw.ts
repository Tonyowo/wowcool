/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { lang } from '@@/js/config.js';

export async function initializeSw() {
	if (!('serviceWorker' in navigator)) return;

	try {
		await navigator.serviceWorker.register('/sw.js?v=82-63cf52721f9d', { scope: '/', type: 'classic', updateViaCache: 'none' });
		const registration = await navigator.serviceWorker.ready;
		registration.active?.postMessage({
			msg: 'initialize',
			lang,
		});
	} catch {
		// WebKit may expose the API but deny registration in a restricted window.
		// The app can continue online without offline navigation.
	}
}
