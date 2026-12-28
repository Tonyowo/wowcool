/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { test, expect } from 'vitest';
import { mergeCalendarRead, subtitleSeen } from '@/misc/public-work-subtitle.js';

test('old devices and withdrawn releases cannot resurrect a read subtitle', () => {
	const previous = 'subtitle:2026-12-28:1798437816392';
	const next = 'subtitle:2026-12-28:1798437816450';
	expect(mergeCalendarRead(next, previous)).toBe(next);
	expect(mergeCalendarRead(previous, next)).toBe(next);
	expect(mergeCalendarRead(next, 'plan:2026-12-28:4')).toBe('plan:2026-12-28:4|' + next);
	expect(subtitleSeen(next, 1798437816392)).toBe(true);
	expect(subtitleSeen(previous, 1798437816450)).toBe(false);
	expect(subtitleSeen('episode:2026-12-28:4', 0)).toBe(false);
	expect(subtitleSeen(null, 0)).toBe(false);
});
