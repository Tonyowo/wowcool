/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { UserPreview } from '@/directives/user-preview.js';
import { popup } from '@/os.js';

const device = vi.hoisted(() => ({ isTouchUsing: false }));
vi.mock('@/utility/touch.js', () => device);
vi.mock('@/os.js', () => ({ popup: vi.fn(() => ({ dispose: vi.fn() })) }));

afterEach(() => {
	device.isTouchUsing = false;
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

test.each([
	{ hover: false, touch: false, expected: 0 },
	{ hover: true, touch: true, expected: 0 },
	{ hover: true, touch: false, expected: 1 },
])('avatar preview with hover=$hover and touch starting during delay=$touch', ({ hover, touch, expected }) => {
	vi.useFakeTimers();
	vi.stubGlobal('matchMedia', () => ({ matches: !hover }));
	const avatar = document.body.appendChild(document.createElement('a'));
	const preview = new UserPreview(avatar, 'alice');
	try {
		avatar.dispatchEvent(new MouseEvent('mouseover'));
		device.isTouchUsing = touch;
		vi.advanceTimersByTime(550);
		expect(popup).toHaveBeenCalledTimes(expected);
	} finally {
		preview.dispose();
		avatar.remove();
	}
});
