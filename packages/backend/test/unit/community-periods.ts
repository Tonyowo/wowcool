/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import type { IdService } from '@/core/IdService.js';
import { communityPeriods } from '@/misc/community-periods.js';
import { weekMs } from '@/misc/community-pulse.js';

test('overlapping reports share only post feedback for the same week and release failed reads', async () => {
	const now = Date.parse('2026-12-31T12:00:00Z');
	const feedback = vi.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValue([]);
	const reviews = vi.fn().mockResolvedValue([]);
	const db = {
		query: (sql: string) => sql.includes('WITH roots') ? feedback() : Promise.resolve([]),
		manager: { findBy: reviews },
	} as unknown as DataSource;
	const ids = { gen: String } as unknown as IdService;
	const report = (time = now) => communityPeriods(db, ids, time);

	const errors = await Promise.allSettled([report(), report()]);
	expect(errors.map(e => e.status)).toEqual(['rejected', 'rejected']);
	expect(feedback).toHaveBeenCalledTimes(1);

	const [a, b, next] = await Promise.all([report(), report(), report(now + weekMs)]);
	expect(a).toEqual(b);
	expect(next).not.toEqual(a);
	expect(feedback).toHaveBeenCalledTimes(3);
	await report(now + weekMs);
	expect(feedback).toHaveBeenCalledTimes(4);
	expect(reviews).toHaveBeenCalledTimes(6);
});
