/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import type { SummalyResult } from '@misskey-dev/summaly';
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

type PreviewResult = { status: number; info: SummalyResult | null };
type PreviewRequest = {
	controller: AbortController;
	readers: number;
	result: Promise<PreviewResult>;
};
const pending = new Map<string, PreviewRequest>();

async function requestPreview(endpoint: string, signal: AbortSignal): Promise<PreviewResult> {
	const response = await window.fetch(endpoint, { signal });
	const info = response.ok && response.status !== 204 ? await response.json() : null;
	if (!signal.aborted) {
		failedPreviews.delete(endpoint);
		if (response.status === 422) {
			if (failedPreviews.size >= 64) failedPreviews.delete(failedPreviews.keys().next().value!);
			failedPreviews.set(endpoint, Date.now() + 60000);
		}
	}
	return { status: response.status, info };
}

// Share only concurrent reads (including body parsing). Each card retains
// its own timeout and may leave without cancelling another visible card.
export async function fetchPreview(endpoint: string, signal: AbortSignal, detail: boolean): Promise<PreviewResult | null> {
	if (signal.aborted) return null;
	const until = failedPreviews.get(endpoint);
	if (!detail && until && until > Date.now()) return null;

	let request = pending.get(endpoint);
	if (!request) {
		const controller = new AbortController();
		const result = requestPreview(endpoint, controller.signal).finally(() => {
			if (pending.get(endpoint)?.controller === controller) pending.delete(endpoint);
		});
		request = { controller, readers: 0, result };
		pending.set(endpoint, request);
	}

	request.readers++;
	const current = request;

	function release() {
		if (--current.readers === 0 && pending.get(endpoint) === current) {
			pending.delete(endpoint);
			current.controller.abort();
		}
	}

	let cancel: () => void;
	const cancelled = new Promise<null>(resolve => {
		cancel = () => {
			release();
			resolve(null);
		};
		signal.addEventListener('abort', cancel, { once: true });
	});
	try {
		const result = await Promise.race([request.result, cancelled]);
		return signal.aborted ? null : result;
	} finally {
		signal.removeEventListener('abort', cancel!);
		if (!signal.aborted) release();
	}
}
