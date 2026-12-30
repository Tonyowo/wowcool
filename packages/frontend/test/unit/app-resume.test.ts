/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { onAppResume } from '@/utility/app-resume.js';
import { initializeSw } from '@/utility/initialize-sw.js';

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

test('only a persisted pageshow counts, and a burst of wake signals is handled once', () => {
	vi.useFakeTimers();
	const refresh = vi.fn();
	const stop = onAppResume(refresh);
	window.dispatchEvent(new Event('pageshow'));
	vi.advanceTimersByTime(500);
	expect(refresh).not.toHaveBeenCalled();
	window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
	vi.advanceTimersByTime(500);
	expect(refresh).toHaveBeenCalledTimes(1);
	window.dispatchEvent(new Event('online'));
	window.document.dispatchEvent(new Event('visibilitychange'));
	window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
	vi.advanceTimersByTime(500);
	expect(refresh).toHaveBeenCalledTimes(2);
	window.dispatchEvent(new Event('online'));
	stop();
	window.dispatchEvent(new Event('online'));
	vi.advanceTimersByTime(500);
	expect(refresh).toHaveBeenCalledTimes(2);
});

test('does not start a refresh if the network went offline while waiting', () => {
	vi.useFakeTimers();
	const refresh = vi.fn();
	const stop = onAppResume(refresh);
	window.dispatchEvent(new Event('online'));
	vi.stubGlobal('navigator', { onLine: false });
	vi.advanceTimersByTime(500);
	expect(refresh).not.toHaveBeenCalled();
	stop();
});

test('a restricted browser denying service worker registration can still start online', async () => {
	const register = vi.fn().mockRejectedValue(new Error('denied'));
	vi.stubGlobal('navigator', { serviceWorker: { register } });
	await expect(initializeSw()).resolves.toBeUndefined();
	expect(register).toHaveBeenCalledTimes(1);
	expect(register).toHaveBeenCalledWith('/sw.js?v=82-63cf52721f9d', expect.objectContaining({ scope: '/', updateViaCache: 'none' }));
});

test('initializes the active service worker after registration', async () => {
	const postMessage = vi.fn();
	vi.stubGlobal('navigator', { serviceWorker: { register: vi.fn(), ready: Promise.resolve({ active: { postMessage } }) } });
	await initializeSw();
	expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ msg: 'initialize' }));
});
