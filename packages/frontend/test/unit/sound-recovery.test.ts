/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { loadAudio } from '@/utility/sound.js';

vi.mock('@/preferences.js', () => ({ prefer: { s: {} } }));
vi.mock('@/preferences/manager.js', () => ({ getInitialPrefValue: vi.fn() }));

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

test('a failed notification sound can be loaded again after reconnect', async () => {
	const url = '/client-assets/sounds/retry.mp3';
	const decoded = { duration: 1 };
	const decode = vi.fn().mockRejectedValueOnce(new Error('truncated')).mockResolvedValue(decoded);
	vi.stubGlobal('AudioContext', class {
		decodeAudioData = decode;
	});
	const fetch = vi.spyOn(window, 'fetch')
		.mockResolvedValueOnce(new Response(null, { status: 503 }))
		.mockResolvedValueOnce(new Response(new ReadableStream({ start(controller) {
			controller.error(new Error('disconnected'));
		} })))
		.mockImplementation(async () => new Response('audio'));
	vi.useFakeTimers();
	window.dispatchEvent(new Event('beforeunload'));
	expect(await loadAudio(url)).toBeUndefined();
	expect(fetch).not.toHaveBeenCalled();
	vi.advanceTimersByTime(1600);
	expect(await loadAudio(url)).toBeUndefined();
	expect(fetch).toHaveBeenCalledTimes(1);
	window.dispatchEvent(new Event('beforeunload'));
	window.dispatchEvent(new Event('pageshow'));
	const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
	expect(await loadAudio(url)).toBeUndefined();
	expect(fetch).toHaveBeenCalledTimes(1);
	online.mockReturnValue(true);
	for (let i = 0; i < 2; i++) expect(await loadAudio(url)).toBeUndefined();
	expect(await loadAudio(url)).toBe(decoded);
	expect(await loadAudio(url)).toBe(decoded);
	expect(fetch).toHaveBeenCalledTimes(4);
	expect(decode).toHaveBeenCalledTimes(2);
});
