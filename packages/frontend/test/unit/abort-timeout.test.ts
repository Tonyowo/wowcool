/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.resetModules();
});

test('older browsers abort a stalled request at the specified deadline', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('AbortSignal', class {});
	await import('@/utility/abort-timeout.js');
	const signal = AbortSignal.timeout(15000);
	await vi.advanceTimersByTimeAsync(14999);
	expect(signal.aborted).toBe(false);
	await vi.advanceTimersByTimeAsync(1);
	expect(signal.aborted).toBe(true);
	expect(signal.reason.name).toBe('TimeoutError');
});

test('keeps the native timeout implementation', async () => {
	const timeout = vi.fn();
	vi.stubGlobal('AbortSignal', { timeout });
	await import('@/utility/abort-timeout.js');
	expect(AbortSignal.timeout).toBe(timeout);
});
