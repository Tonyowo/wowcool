/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { communityGrowth } from '@/misc/community-growth.js';

const now = Date.parse('2026-12-31T16:30:00Z'); // Jan 1, 00:30 in Shanghai

function cohort(day: string, size: number) {
	return Array.from({ length: size }, (_, i) => ({
		id: day + '-' + i,
		created: Date.parse(day + 'T00:00:00+08:00'),
		member: true,
	}));
}

function visits(day: string, people: { id: string }[], read = false) {
	return people.map(person => ({ day, user: person.id, read }));
}

test('bins all local registrations at Shanghai midnight and keeps today out of both complete periods', () => {
	const people = [
		'2026-12-01T15:59:59.999Z',
		'2026-12-01T16:00:00Z',
		'2026-12-24T15:59:59.999Z',
		'2026-12-24T16:00:00Z',
		'2026-12-31T15:59:59.999Z',
		'2026-12-31T16:00:00Z',
		'2026-12-31T16:31:00Z', // same calendar day, after the snapshot
	].map((stamp, i) => ({ id: String(i), member: i % 2 === 0, created: Date.parse(stamp) }));
	const { daily, week, month } = communityGrowth(people, [], now);
	expect(daily).toHaveLength(31);
	expect(daily[0]).toMatchObject({ day: '2026-12-02', signups: 1 });
	expect(daily[1]).toMatchObject({ day: '2026-12-03', signups: 0, visitors: null });
	expect(daily.at(-1)).toMatchObject({ day: '2027-01-01', signups: 1 });
	expect(week.signups).toBe(2);
	expect(month.signups).toBe(4);
	expect(daily.slice(0, -1).reduce((sum, point) => sum + point.signups, 0)).toBe(month.signups);
});

test('counts distinct visitors and readers per period, even when individual days are suppressed', () => {
	const people = cohort('2026-11-01', 7);
	const { daily, week, month } = communityGrowth(people, [
		...visits('2026-12-24', people, true),
		...visits('2026-12-25', people.slice(0, 4), true),
		...visits('2026-12-31', people.slice(2, 5), true),
		...visits('2027-01-01', people),
	], now);
	expect(week).toMatchObject({ visitors: 5, readers: 5, repeatVisitors: 2, coverageDays: 2 });
	expect(month).toMatchObject({ visitors: 7, readers: 7, repeatVisitors: 5, coverageDays: 3 });
	expect(daily.at(-2)).toMatchObject({ day: '2026-12-31', visitors: null });
	expect(daily.at(-1)).toMatchObject({ visitors: 7 });
});

test('suppresses small audiences before publishing their read and return counts', () => {
	const people = cohort('2026-12-24', 4);
	const { week } = communityGrowth(people, [
		...visits('2026-12-25', people, true),
		...visits('2026-12-26', people, true),
	], now);
	expect(week).toMatchObject({ visitors: null, readers: null, repeatVisitors: null, coverageDays: 2 });
	expect(week.retention).toContainEqual({ offset: 1, eligible: null, opened: null, missing: 0 });
});

test('distinguishes no data, a single observed day, and a genuine zero on two observed days', () => {
	const people = cohort('2026-12-24', 5);
	const others = cohort('2026-11-01', 10);
	const firstDay = visits('2026-12-25', others.slice(0, 5));
	const absent = communityGrowth(people, [], now).week;
	expect(absent).toMatchObject({ visitors: null, readers: null, repeatVisitors: null, coverageDays: 0 });
	expect(absent.retention).toContainEqual({ offset: 1, eligible: null, opened: null, missing: 5 });
	const partial = communityGrowth(people, firstDay, now).week;
	expect(partial).toMatchObject({ visitors: 5, readers: 0, repeatVisitors: null, coverageDays: 1 });
	expect(partial.retention).toContainEqual({ offset: 1, eligible: 5, opened: 0, missing: 0 });
	const observed = communityGrowth(people, [...firstDay, ...visits('2026-12-26', others.slice(5))], now).week;
	expect(observed).toMatchObject({ visitors: 10, readers: 0, repeatVisitors: 0, coverageDays: 2 });
});

test('anchors D1, D3 and D7 on the target day and separates missing observations from non-returns', () => {
	const d1 = cohort('2026-12-24', 5);
	const d3 = cohort('2026-12-22', 5);
	const d7 = cohort('2026-12-18', 5);
	const today = cohort('2026-12-25', 5);
	const { week } = communityGrowth([
		...d1, ...d3, ...d7, ...today,
		...cohort('2026-12-19', 2), // D7 due Dec 26, no observations
		{ id: 'staff', created: d7[0].created, member: false },
	], [
		...visits('2026-12-25', [...d1.slice(0, 1), ...d3.slice(0, 2), ...d7.slice(0, 3)]),
		...visits('2027-01-01', today), // D7 due today, outside both windows
	], now);
	expect(week.retention).toEqual([
		{ offset: 1, eligible: 5, opened: 1, missing: 5 },
		{ offset: 3, eligible: 5, opened: 2, missing: 10 },
		{ offset: 7, eligible: 5, opened: 3, missing: 12 },
	]);
});

test('includes registrations before the visible chart only when their target day falls inside the period', () => {
	const first = cohort('2026-11-25', 5);
	const earlier = cohort('2026-11-24', 5);
	const { month } = communityGrowth([...first, ...earlier], [
		...visits('2026-12-01', earlier),
		...visits('2026-12-02', first),
	], now);
	expect(month).toMatchObject({ signups: 0, coverageDays: 1, visitors: 5 });
	expect(month.retention).toContainEqual({ offset: 7, eligible: 5, opened: 5, missing: 0 });
});

test('counts next-day visits across midnight even when the target day visitor count is hidden', () => {
	const people = cohort('2026-12-30', 5).map(person => ({
		...person, created: Date.parse('2026-12-30T23:59:59.999+08:00'),
	}));
	const { daily, week } = communityGrowth(people, [
		...visits('2026-12-30', people),
		...visits('2026-12-31', people.slice(0, 1)),
	], now);
	expect(daily.at(-2)).toMatchObject({ day: '2026-12-31', visitors: null });
	expect(week.retention).toContainEqual({ offset: 1, eligible: 5, opened: 1, missing: 0 });
});
