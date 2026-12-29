/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { computed } from 'vue';
import { hostname } from '@@/js/config.js';
import { instance } from '@/instance.js';
import { prefer } from '@/preferences.js';

export const isEnabledUrlPreview = computed(() => (instance.enableUrlPreview && !prefer.r.dataSaver.value.disableUrlPreview));

export function transformPlayerUrl(url: string): string {
	const urlObj = new URL(url);
	if (!['https:', 'http:'].includes(urlObj.protocol)) throw new Error('Invalid protocol');

	const urlParams = new URLSearchParams(urlObj.search);

	if (urlObj.hostname === 'player.twitch.tv' || urlObj.hostname === 'clips.twitch.tv') {
		// TwitchはCSPの制約あり
		// https://dev.twitch.tv/docs/embed/video-and-clips/
		urlParams.set('parent', hostname);
		urlParams.set('allowfullscreen', '');

		urlParams.set('autoplay', prefer.s.autoplayEmbededPlayerOfUrlPreview ? 'true' : 'false');
	} else {
		urlParams.set('autoplay', prefer.s.autoplayEmbededPlayerOfUrlPreview ? '1' : '0');
		urlParams.set('auto_play', prefer.s.autoplayEmbededPlayerOfUrlPreview ? '1' : 'false');
	}
	urlObj.search = urlParams.toString();

	return urlObj.toString();
}

// Virtualized cards can mount repeatedly while scrolling. Back off only
// on an explicit preview failure, never on network errors or cancellation.
const failedPreviews = new Map<string, number>();
export async function fetchPreview(endpoint: string, signal: AbortSignal, detail: boolean): Promise<Response | null> {
	const until = failedPreviews.get(endpoint);
	if (!detail && until && until > Date.now()) return null;
	const response = await window.fetch(endpoint, { signal });
	if (signal.aborted) return null;
	failedPreviews.delete(endpoint);
	if (response.status === 422) {
		if (failedPreviews.size >= 64) failedPreviews.delete(failedPreviews.keys().next().value!);
		failedPreviews.set(endpoint, Date.now() + 60000);
	}
	return response;
}
