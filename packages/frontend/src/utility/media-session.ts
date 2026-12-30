/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// A renewable, HttpOnly credential keeps account tokens out of media URLs,
// copied links, referrer headers and service worker cache keys.
export async function mediaSession(token?: string): Promise<boolean> {
	const controller = new AbortController();
	const timeout = window.setTimeout(() => controller.abort(), 3500);
	try {
		const response = await window.fetch('/media/session', {
			method: 'POST',
			credentials: 'same-origin',
			headers: token ? { Authorization: 'Bearer ' + token } : { 'X-Media-Logout': '1' },
			cache: 'no-store',
			redirect: 'error',
			signal: controller.signal,
		});
		return response.status === 204;
	} catch {
		return false;
	} finally {
		window.clearTimeout(timeout);
	}
}
