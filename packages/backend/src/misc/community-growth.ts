/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { dayMs, shanghaiDay } from './community-pulse.js';

export const sampleThreshold = 5;
type Registration = { id: string; member: boolean; created: number };
type Visit = { user: string; day: string; read: boolean };

// Keep today's partial counts out of both comparisons. The input is already
// bounded by the weekly report, with one pulse per ordinary member and day.
export function communityGrowth(people: Registration[], pulses: Visit[], now: number) {
	const today = shanghaiDay(now);
	const dates = Array.from({ length: 31 }, (_, i) => shanghaiDay(now + (i - 30) * dayMs));
	const counts = new Map<string, number>();
	const opened = new Map<string, Set<string>>();
	for (const person of people) {
		if (person.created >= now) continue;
		const day = shanghaiDay(person.created);
		counts.set(day, (counts.get(day) ?? 0) + 1);
	}
	for (const p of pulses) {
		if (!opened.has(p.day)) opened.set(p.day, new Set());
		opened.get(p.day)?.add(p.user);
	}
	const daily = dates.map(day => {
		const visitors = opened.get(day)?.size ?? 0;
		return { day, signups: counts.get(day) ?? 0, visitors: visitors >= sampleThreshold ? visitors : null };
	});

	function summarize(length: number) {
		const days = daily.slice(-length - 1, -1);
		const from = days[0].day;
		const coverageDays = days.filter(d => opened.has(d.day)).length;
		const visits = new Map<string, number>();
		const readers = new Set<string>();
		for (const p of pulses) {
			if (p.day < from || p.day >= today) continue;
			visits.set(p.user, (visits.get(p.user) ?? 0) + 1);
			if (p.read) readers.add(p.user);
		}
		const visible = visits.size >= sampleThreshold;
		const members = people.filter(p => p.member);
		const retention = [1, 3, 7].map(offset => {
			let eligible = 0;
			let returned = 0;
			let missing = 0;
			for (const p of members) {
				const day = shanghaiDay(p.created + offset * dayMs);
				// Anchor on the return date so even the seven-day view has mature D7 cohorts.
				if (day < from || day >= today) continue;
				const visitors = opened.get(day);
				if (!visitors) {
					missing++;
					continue;
				}
				eligible++;
				if (visitors.has(p.id)) returned++;
			}
			const enough = eligible >= sampleThreshold;
			return { offset, eligible: enough ? eligible : null, opened: enough ? returned : null, missing };
		});
		return {
			signups: days.reduce((sum, d) => sum + d.signups, 0),
			coverageDays,
			visitors: visible ? visits.size : null,
			readers: visible ? readers.size : null,
			repeatVisitors: visible && coverageDays > 1 ? [...visits.values()].filter(n => n > 1).length : null,
			retention,
		};
	}

	return { daily, week: summarize(7), month: summarize(30) };
}
