/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { MoreThanOrEqual } from 'typeorm';
import type { DataSource } from 'typeorm';
import type { IdService } from '@/core/IdService.js';
import { MiCommunityReview } from '@/models/CommunityPulse.js';
import { communityGrowth, sampleThreshold as threshold } from './community-growth.js';
import { dayMs, excludedAccounts, monday, shanghaiDay, weekMs } from './community-pulse.js';

type Fact = { user: string; id: string };
type Pulse = { user: string; day: string; read: boolean; impressions: number; memberImpressions: number; officialImpressions: number; overlaps: number; reports: number; hides: number; batches: number; authors: number };
const local = 'u.host IS NULL AND NOT u."isBot" AND NOT u."isDeleted" AND u.id <> ALL($1::varchar[])';
const member = `${local} AND NOT u."isSuspended" AND u.verification->>'kind' IS DISTINCT FROM 'official'
	AND NOT EXISTS (SELECT 1 FROM system_account s WHERE s."userId" = u.id)
	AND NOT EXISTS (SELECT 1 FROM meta m WHERE m."rootUserId" = u.id)
	AND NOT EXISTS (SELECT 1 FROM role_assignment a JOIN role r ON a."roleId" = r.id
		WHERE a."userId" = u.id AND r.target = 'manual' AND r."isModerator" AND NOT r."isAdministrator"
		AND (a."expiresAt" IS NULL OR a."expiresAt" > $3))`;
const original = (alias: string) => `${alias}.visibility = 'public' AND ${alias}."privateAudience" IS NULL AND ${alias}."replyId" IS NULL AND ${alias}."renoteId" IS NULL AND ${alias}."channelId" IS NULL`;

type PostFact = Fact & { first: boolean; response: string | null; feedback: string | null };
const pendingFeedback = new WeakMap<DataSource, { week: number; result: Promise<PostFact[]> }>();

// Share only overlapping aggregate reads for the same reporting week. Reviews
// (including their edit revisions) and authorization are always read separately.
async function postFeedback(db: DataSource, week: number, params: unknown[]) {
	const current = pendingFeedback.get(db);
	if (current?.week === week) return current.result;

	// Only return IDs. Compare normalized text in SQL, never copy it to telemetry.
	const result = db.query<PostFact[]>(`
		WITH roots AS (
			SELECT n.id, n."userId", NOT EXISTS (SELECT 1 FROM note prev WHERE prev."userId" = n."userId"
				AND prev.id < n.id AND ${original('prev')}) AS first
			FROM note n JOIN "user" u ON u.id = n."userId"
			WHERE ${member} AND n.id >= $2 AND ${original('n')}
		), replies AS (
			SELECT r.id, r."replyId", r."userId", lower(regexp_replace(coalesce(r.text,''), '[[:space:][:punct:]]+', '', 'g')) AS body
			FROM note r JOIN "user" u ON u.id = r."userId"
			WHERE ${local} AND NOT u."isSuspended" AND r.id >= $2 AND r.visibility = 'public' AND r."privateAudience" IS NULL
				AND r."channelId" IS NULL AND r."replyId" IS NOT NULL AND r."renoteId" IS NULL
		), candidates AS (
			SELECT *, row_number() OVER (PARTITION BY "userId", body ORDER BY id) AS seq FROM replies
			WHERE length(body) >= 3 AND body !~ '^(解锁|看看|支持|路过|求资源|打卡|签到|回复可见|评论可见|[0-9]+|(.)(\\2)+)$'
		), feedback AS (
			SELECT r."replyId" AS root, r.id FROM replies r JOIN roots n ON n.id = r."replyId" AND n."userId" <> r."userId"
			UNION ALL
			SELECT r."noteId", r.id FROM note_reaction r JOIN roots n ON n.id = r."noteId" AND n."userId" <> r."userId"
				JOIN "user" u ON u.id = r."userId" WHERE ${local} AND NOT u."isSuspended" AND r.id >= $2
		), answers AS (
			SELECT n.id, min(r.id) AS response FROM roots n JOIN candidates r
				ON r."replyId" = n.id AND r."userId" <> n."userId" AND r.seq = 1 WHERE n.first GROUP BY n.id
		)
		SELECT n.id, n."userId" AS "user", n.first, a.response, f.feedback FROM roots n
		LEFT JOIN answers a ON a.id = n.id
		LEFT JOIN (SELECT root, min(id) AS feedback FROM feedback GROUP BY root) f ON f.root = n.id`, params);
	pendingFeedback.set(db, { week, result });
	try {
		return await result;
	} finally {
		if (pendingFeedback.get(db)?.result === result) pendingFeedback.delete(db);
	}
}

// Fixed windows, no caller-controlled filters or per-account drill-down.
export async function communityPeriods(db: DataSource, ids: IdService, now: number) {
	const thisWeek = monday(now);
	const since = thisWeek - 8 * weekMs;
	const excluded = excludedAccounts();
	// The suffix of a generated ID is not a lower bound for its millisecond.
	const lowerBound = ids.gen(since - 1);
	const params = [excluded, lowerBound, new Date(now)];
	const date = (id: string) => ids.parse(id).date.getTime();
	const [accounts, actions, posts, pulses, reports, entries, reviews] = await Promise.all([
		db.query<{ id: string; member: boolean }[]>(`SELECT u.id, (${member}) AS member FROM "user" u WHERE u.host IS NULL AND u.id >= $2`, params),
		db.query<(Fact & { kind: string })[]>(`
			WITH cohort AS (SELECT id FROM "user" u WHERE ${member} AND id >= $2)
			SELECT c.id AS "user", f.id, 'join' AS kind FROM cohort c JOIN following f ON f."followerId" = c.id
			UNION ALL SELECT c.id, r.id, 'join' FROM cohort c JOIN registry_item r ON r."userId" = c.id
				WHERE r.domain IS NULL AND r.scope = ARRAY['client','community','topics']::varchar[] AND jsonb_typeof(r.value) = 'string'
			UNION ALL SELECT c.id, r.id, 'act' FROM cohort c JOIN note_reaction r ON r."userId" = c.id
				JOIN note n ON n.id = r."noteId" AND n."userId" <> c.id AND n.visibility = 'public' AND n."privateAudience" IS NULL AND n."channelId" IS NULL
			UNION ALL SELECT c.id, n.id, CASE
					WHEN p."userId" <> c.id AND p.visibility = 'public' AND p."privateAudience" IS NULL AND p."channelId" IS NULL
						AND jsonb_array_length(p."replyVisibleContents") = 0 THEN 'reply'
					ELSE 'post' END
				FROM cohort c JOIN note n ON n."userId" = c.id LEFT JOIN note p ON p.id = n."replyId"
				WHERE n.visibility = 'public' AND n."privateAudience" IS NULL AND n."renoteId" IS NULL AND n."channelId" IS NULL`, params),
		postFeedback(db, thisWeek, params),
		db.query<Pulse[]>(`SELECT u.id AS "user", day::text, read, impressions, "memberImpressions", "officialImpressions", "overlaps", hides, reports, batches, authors
			FROM community_pulse p JOIN "user" u ON u.id = p."userId" WHERE ${member} AND day >= $2`, [excluded, shanghaiDay(since), new Date(now)]),
		db.query<(Fact & { resolved: boolean; reviewed: boolean; changed: boolean; helpful: boolean | null })[]>(`
			SELECT r.id, u.id AS "user", resolved, "reviewedAt" IS NOT NULL AS reviewed,
				"reviewedAt" IS NOT NULL AND "initialResolvedAs" IS DISTINCT FROM "resolvedAs" AS changed, helpful
			FROM abuse_user_report r JOIN "user" u ON u.id = r."reporterId" WHERE ${local} AND r.id >= $2`, [excluded, lowerBound]),
		db.query<{ user: string; at: string; status: string }[]>(`
			SELECT u.id AS "user", h->>'at' AS at, h->>'status' AS status
			FROM event_entry e JOIN note n ON n.id = e."noteId" JOIN "user" u ON u.id = n."userId"
			CROSS JOIN LATERAL jsonb_array_elements(e.history) h
			WHERE ${local} AND h->>'at' >= $2`, [excluded, new Date(since).toISOString()]),
		db.manager.findBy(MiCommunityReview, { week: MoreThanOrEqual(shanghaiDay(since)) }),
	]);
	const people = accounts.map(p => ({ ...p, created: date(p.id) }));
	const opened = new Set(pulses.map(p => p.user + ':' + p.day));
	const reads = new Set(pulses.filter(p => p.read).map(p => p.user + ':' + p.day));
	const days = new Set(pulses.map(p => p.day));
	const joined = new Set<string>();
	const acted = new Set<string>();
	const posted = new Set<string>();
	for (const row of actions) {
		const time = date(row.id);
		const created = date(row.user);
		if (time >= created && time < created + dayMs) {
			if (row.kind === 'join') joined.add(row.user);
			if (row.kind === 'act' || row.kind === 'reply') acted.add(row.user);
		}
		if (row.kind === 'reply' || row.kind === 'post') posted.add(row.user + ':' + shanghaiDay(time));
	}

	function period(from: number, weeks: number) {
		const until = Math.min(now, from + weeks * weekMs);
		const start = shanghaiDay(from);
		const end = shanghaiDay(Math.max(from, until - 1));
		const includes = (time: number) => time >= from && time < until;
		const count = (n: number) => n >= threshold ? n : null;
		const localAccounts = people.filter(p => includes(p.created));
		const cohort = localAccounts.filter(p => p.member);
		const mature = cohort.filter(p => p.created + dayMs <= now);

		// D+n is the complete Shanghai calendar day, not a rolling n × 24 h window.
		// A gap in visit collection must never count as a missed visit.
		function retention(offset: number) {
			const eligible = cohort.map(p => ({ id: p.id, day: shanghaiDay(p.created + offset * dayMs) }))
				.filter(p => p.day < shanghaiDay(now));
			const covered = eligible.length >= threshold && eligible.every(p => days.has(p.day));
			const visits = (set: Set<string>) => covered ? eligible.filter(p => set.has(p.id + ':' + p.day)).length : null;
			return { eligible: count(eligible.length), opened: visits(opened), read: visits(reads), posted: visits(posted) };
		}

		const next = retention(1);
		const third = retention(3);
		const seventh = retention(7);
		const enough = (rows: { user: string }[]) => new Set(rows.map(p => p.user)).size >= threshold;
		const maturePosts = posts.filter(n => includes(date(n.id)) && date(n.id) + dayMs <= now);
		const roots = maturePosts.filter(n => n.first);
		const visits = pulses.filter(p => p.day >= start && p.day <= end);
		const visitDays = new Map<string, number>();
		for (const p of visits) visitDays.set(p.user, (visitDays.get(p.user) ?? 0) + 1);
		const coverageDays = new Set(visits.map(p => p.day)).size;
		const periodDays = Math.ceil((until - from) / dayMs);
		const exposures = visits.filter(p => p.impressions > 0);
		const visible = enough(exposures);
		const classified = enough(exposures.filter(p => p.memberImpressions + p.officialImpressions > 0));
		const sum = (key: 'impressions' | 'memberImpressions' | 'officialImpressions' | 'overlaps' | 'hides' | 'reports' | 'batches' | 'authors') =>
			visible ? exposures.reduce((total, p) => total + p[key], 0) : null;
		const cases = reports.filter(r => includes(date(r.id)));
		const ratings = cases.filter(r => r.helpful != null);
		const album = entries.filter(e => includes(Date.parse(e.at)));
		const authors = (status: string) => enough(album) ? new Set(album.filter(e => e.status === status).map(e => e.user)).size : null;
		const logs = reviews.filter(r => r.week >= start && r.week <= end);
		const review = weeks === 1 ? logs[0] : undefined;
		return {
			...(from === thisWeek ? { growth: communityGrowth(people, pulses, now) } : {}),
			localSignups: localAccounts.length,
			start, end, version: '3', covered: coverageDays === weeks * 7 && end < shanghaiDay(now),
			coverageDays, periodDays, visitors: count(visitDays.size),
			repeatVisitors: visitDays.size >= threshold && coverageDays > 1 ? [...visitDays.values()].filter(n => n > 1).length : null,
			signups: count(cohort.length), mature: count(mature.length),
			activated: mature.length >= threshold ? mature.filter(p => joined.has(p.id) && acted.has(p.id)).length : null,
			...next, eligible3: third.eligible, opened3: third.opened, eligible7: seventh.eligible, opened7: seventh.opened,
			originals: enough(maturePosts) ? maturePosts.length : null,
			responded: enough(maturePosts) ? maturePosts.filter(n => n.feedback && date(n.feedback) < date(n.id) + dayMs).length : null,
			first: count(roots.length),
			answered: roots.length >= threshold ? roots.filter(n => n.response && date(n.response) < date(n.id) + dayMs).length : null,
			memberImpressions: classified ? sum('memberImpressions') : null,
			officialImpressions: classified ? sum('officialImpressions') : null,
			viewers: count(new Set(exposures.map(p => p.user)).size),
			impressions: sum('impressions'), overlaps: sum('overlaps'), reports: sum('reports'), hides: sum('hides'),
			batches: sum('batches'), authors: sum('authors'),
			entries: authors('pending'), shown: authors('shown'), withdrawn: authors('withdrawn'), disputes: authors('disputed'),
			filed: enough(cases) ? cases.length : null, resolved: enough(cases) ? cases.filter(r => r.resolved).length : null,
			reviewed: enough(cases) ? cases.filter(r => r.reviewed).length : null, changed: enough(cases) ? cases.filter(r => r.changed).length : null,
			rated: enough(ratings) ? ratings.length : null, helpful: enough(ratings) ? ratings.filter(r => r.helpful).length : null,
			minutes: logs.length === weeks ? logs.reduce((total, log) => total + log.minutes, 0) : null,
			sampled: review?.sampled ?? null, valid: review?.valid ?? null, memo: review?.memo ?? '', decision: review?.decision ?? '', revision: review?.revision ?? 0,
		};
	}

	return [period(since, 4), period(since + 4 * weekMs, 4), ...Array.from({ length: 9 }, (_, i) => period(thisWeek - i * weekMs, 1))];
}
