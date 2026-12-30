/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { DataSource } from 'typeorm';
import type { entities } from 'misskey-js';
import { MiAbuseUserReport } from '@/models/AbuseUserReport.js';
import { loadConfig } from '@/config.js';
import { IdService } from '@/core/IdService.js';
import { monday, shanghaiDay, dayMs } from '@/misc/community-pulse.js';
import { communityPeriods } from '@/misc/community-periods.js';
import { MiUser } from '@/models/User.js';
import { MiModerationLog } from '@/models/ModerationLog.js';
import { api, createAppToken, initTestDb, post, role, signup } from '../utils.js';

describe('community moderation', () => {
	let db: DataSource;
	let root: entities.SignupResponse;
	let reviewer: entities.SignupResponse;
	let reviewerRoleId: string;
	let reporter: entities.SignupResponse;
	let target: entities.SignupResponse;

	beforeAll(async () => {
		db = await initTestDb(true);
		root = await signup({ username: 'root' });
		reviewer = await signup();
		reporter = await signup();
		target = await signup();
		const mod = await role(root, { isModerator: true, name: 'Reviewer' });
		reviewerRoleId = mod.id;
		await api('admin/roles/assign', { userId: reviewer.id, roleId: mod.id }, root);
	});

	afterAll(async () => { await db.destroy(); });

	async function createReport(comment: string) {
		expect((await api('users/report-abuse', { userId: target.id, comment }, reporter)).status).toBe(204);
		return (await db.getRepository(MiAbuseUserReport).findOneByOrFail({ comment })).id;
	}

	async function actions(reportId: string) {
		return db.getRepository(MiModerationLog).createQueryBuilder('log')
			.where("log.info ->> 'reportId' = :reportId", { reportId }).getMany();
	}

	test('staff can see local totals while charts are empty', async () => {
		const { status, body } = await api('stats', {}, reviewer);
		expect(status).toBe(200);
		expect(body.originalUsersCount).toBeGreaterThanOrEqual(4);
		expect(body.originalNotesCount).toBeGreaterThanOrEqual(0);
		expect(body.usersCount).toBeGreaterThanOrEqual(body.originalUsersCount);
	});

	test('staff totals correct stale nonzero local charts without replacing remote counts or member stats', async () => {
		const hour = Math.floor(Date.now() / 3600000) * 3600;
		const [{ users, notes }] = await db.query<{ users: number; notes: number }[]>(`
			SELECT (SELECT count(*)::int FROM "user" WHERE host IS NULL) AS users,
				(SELECT count(*)::int FROM note WHERE "userHost" IS NULL) AS notes`);
		try {
			await db.query('INSERT INTO __chart__users (date, ___local_total, ___remote_total) VALUES ($1, 1, 7)', [hour]);
			await db.query('INSERT INTO __chart__notes (date, ___local_total, ___remote_total) VALUES ($1, 2, 11)', [hour]);
			for (const actor of [root, reviewer]) {
				expect((await api('stats', {}, actor)).body).toMatchObject({
					originalUsersCount: users, usersCount: users + 7, originalNotesCount: notes, notesCount: notes + 11,
				});
			}
			expect((await api('stats', {}, reporter)).body).toMatchObject({
				originalUsersCount: 1, usersCount: 8, originalNotesCount: 2, notesCount: 13,
			});
			expect((await api('stats', {})).status).toBe(401);
		} finally {
			await db.query('DELETE FROM __chart__users WHERE date = $1', [hour]);
			await db.query('DELETE FROM __chart__notes WHERE date = $1', [hour]);
		}
	});

	test('cohorts use Shanghai days, complete windows and actual per-user outcomes', async () => {
		const ids = new IdService(loadConfig());
		const now = Date.now();
		const start = monday(now) - 14 * dayMs + 23 * 3600000;
		const users: string[] = [];
		try {
			for (let index = 0; index < 6; index++) {
				const id = ids.gen(start + index);
				const name = 'pilot' + index;
				await db.query('INSERT INTO "user" (id, username, "usernameLower", "isBot") VALUES ($1,$2,$2,$3)', [id, name, index === 5]);
				users.push(id);
			}
			for (const [index, id] of users.entries()) {
				const targetId = users[(index + 1) % 5];
				const rootId = ids.gen(start + 100 + index);
				await db.query(`INSERT INTO note (id, "userId", visibility) VALUES ($1, $2, 'public')`, [rootId, id]);
				const text = ['这集配乐很好听', '评论可见', '晚了一天的留言', '自我回复', '这集配乐很好听', '机器人'][index];
				await db.query(`INSERT INTO note (id, "userId", "replyId", visibility, text) VALUES ($1,$2,$3,'public',$4)`,
					[ids.gen(start + 900 + index + (index === 2 || index === 3 ? dayMs : 0)), index === 3 ? id : users[1], rootId, text]);
				await db.query('INSERT INTO following (id,"followerId","followeeId") VALUES ($1,$2,$3)', [ids.gen(start + 400 + index), id, targetId]);
				await db.query('INSERT INTO note_reaction (id,"userId","noteId",reaction) VALUES ($1,$2,$3,$4)',
					[ids.gen(start + 600 + index + (index > 1 ? dayMs : 0)), targetId, rootId, '❤']);
				if (index < 4) await db.query('INSERT INTO community_pulse ("userId",day,read) VALUES ($1,$2,$3)', [id, shanghaiDay(start + 3600000), index < 3]);
			}
			// Local signups include the bot, official account and moderator. Only ordinary members count towards retention.
			const [official, moderator, remote] = [6, 7, 8].map(i => ids.gen(start + i));
			await db.getRepository(MiUser).insert([
				{ id: official, username: 'editor', usernameLower: 'editor', verification: { kind: 'official', revision: '1', description: 'news' } },
				{ id: moderator, username: 'staff', usernameLower: 'staff' },
				{ id: remote, username: 'remote', usernameLower: 'remote', host: 'remote.example' },
			]);
			users.push(official, moderator, remote);
			await db.query('INSERT INTO role_assignment (id, "userId", "roleId") VALUES ($1,$2,$3)', [ids.gen(start + 9), moderator, reviewerRoleId]);
			for (const id of [official, moderator, remote]) {
				await db.query('INSERT INTO community_pulse ("userId",day,read) VALUES ($1,$2,true)', [id, shanghaiDay(start + dayMs)]);
			}
			const results = await communityPeriods(db, ids, now);
			expect(results[4]).toMatchObject({
				localSignups: 8,
				signups: 5, mature: 5, activated: 2, first: 5, answered: 1, eligible: 5, opened: 4, read: 3, posted: 2,
				eligible3: 5, opened3: null, eligible7: 5, opened7: null,
				originals: 5, responded: 3, visitors: null, repeatVisitors: null,
			});
			expect(results[2].growth?.month.retention).toEqual([
				{ offset: 1, eligible: 5, opened: 4, missing: 0 },
				{ offset: 3, eligible: null, opened: null, missing: 5 },
				{ offset: 7, eligible: null, opened: null, missing: 5 },
			]);
			for (const [index, id] of users.slice(0, 5).entries()) {
				await db.query('INSERT INTO community_pulse ("userId", day, impressions, "memberImpressions", "officialImpressions") VALUES ($1,$2,4,1,2)',
					[id, shanghaiDay(start + 3 * dayMs)]);
				if (index === 1) await db.query('INSERT INTO community_pulse ("userId",day) VALUES ($1,$2)', [id, shanghaiDay(start + 7 * dayMs)]);
			}
			const { status, body } = await api('admin/community-pulse', {}, reviewer);
			expect(status).toBe(200);
			expect(body).toHaveLength(11);
			expect(body.filter(p => p.growth)).toHaveLength(1);
			const growth = body[2].growth;
			expect(growth?.daily).toHaveLength(31);
			expect(growth?.daily.find(d => d.day === shanghaiDay(start))).toEqual({ day: shanghaiDay(start), signups: 8, visitors: null });
			expect(growth?.daily.find(d => d.day === shanghaiDay(start + dayMs))).toMatchObject({ signups: 0, visitors: null });
			expect(growth?.daily.find(d => d.day === shanghaiDay(start + 3 * dayMs))).toMatchObject({ signups: 0, visitors: 5 });
			expect(growth?.week.signups).toBe(0);
			expect(growth?.month).toEqual({
				signups: 8, coverageDays: 3, visitors: 5, readers: 3, repeatVisitors: 4,
				retention: [
					{ offset: 1, eligible: 5, opened: 4, missing: 0 },
					{ offset: 3, eligible: 5, opened: 5, missing: 0 },
					{ offset: 7, eligible: 5, opened: 1, missing: 0 },
				],
			});
			expect(body[4]).toMatchObject({
				localSignups: 8, signups: 5,
				opened: 4, read: 3, opened3: 5, opened7: 1,
				visitors: 5, repeatVisitors: 4, memberImpressions: 5, officialImpressions: 10, impressions: 20,
				coverageDays: 2, periodDays: 7, covered: false,
			});
		} finally {
			await db.query('DELETE FROM following WHERE "followerId" = ANY($1::varchar[])', [users]);
			await db.query('DELETE FROM note WHERE "userId" = ANY($1::varchar[])', [users]);
			await db.query('DELETE FROM "user" WHERE id = ANY($1::varchar[])', [users]);
		}
	});

	test('weekly pulse is staff only, suppresses small samples and detects concurrent edits', async () => {
		expect((await api('admin/community-pulse', {})).body).toMatchObject({ error: { code: 'ACCESS_DENIED' } });
		expect((await api('admin/community-pulse', {}, reporter)).status).toBe(403);
		expect((await api('i/community-pulse', { read: true, impressions: 3, hides: 1 }, reporter)).status).toBe(204);
		expect((await api('i/community-pulse', { authors: 20 }, reporter)).status).toBe(204);
		expect((await db.query('SELECT batches, authors FROM community_pulse WHERE "userId" = $1', [reporter.id]))[0]).toEqual({ batches: 0, authors: 0 });
		expect((await api('i/community-pulse', { impressions: 4, memberImpressions: 1, officialImpressions: 2 }, reporter)).status).toBe(204);
		expect((await api('i/community-pulse', { impressions: 1, memberImpressions: 1, officialImpressions: 1 }, reporter)).status).toBe(204);
		const [split] = await db.query('SELECT impressions, "memberImpressions", "officialImpressions" FROM community_pulse WHERE "userId" = $1', [reporter.id]);
		expect(split).toEqual({ impressions: 8, memberImpressions: 1, officialImpressions: 2 });
		const result = await api('admin/community-pulse', {}, reviewer);
		expect(result.status).toBe(200);
		expect(result.body).toHaveLength(11);
		expect(result.body[2].impressions).toBeNull();
		expect(result.body[2].growth?.daily.at(-1)?.visitors).toBeNull();
		const entry = { week: result.body[2].start, sampled: 4, valid: 3, minutes: 60, memo: '共同复核', decision: 'observe', revision: 0 } as const;
		expect((await api('admin/community-review', entry, reporter)).status).toBe(403);
		expect((await api('admin/community-review', { ...entry, valid: 5 }, root)).status).toBe(400);
		expect((await api('admin/community-review', entry, reviewer)).status).toBe(204);
		expect((await api('admin/community-review', entry, root)).status).toBe(400);
		expect((await api('admin/community-pulse', {}, root)).body[2]).toMatchObject({ memo: entry.memo, start: entry.week, revision: 1, minutes: 60 });
	});

	test('summary and decisions are only available to moderators', async () => {
		const reportId = await createReport('ordinary');
		expect((await api('admin/abuse-report/summary', {}, reporter)).status).toBe(403);
		expect((await api('admin/review-abuse-user-report', { reportId, reason: 'test', resolvedAs: 'reject' }, target)).status).toBe(403);
		expect((await api('admin/review-abuse-user-report', { reportId, reason: 'test', resolvedAs: 'reject' }, reviewer)).status).toBe(409);
		expect((await api('admin/abuse-report/summary', {}, root)).body).toMatchObject({ unresolved: 1, reviewable: 0, averageSeconds: null });
	});

	test('a resolution and its independent review each produce one durable action', async () => {
		const previous = await createReport('earlier');
		const reportId = await createReport('disputed');
		const feedback = { reportId, reviewedAt: null, helpful: false };
		expect((await api('i/report-feedback', feedback, reporter)).status).toBe(400);
		const first = await api('i/abuse-reports', { limit: 1 }, reporter);
		expect(first.body).toEqual([{
			id: reportId, comment: 'disputed', helpful: null, createdAt: expect.any(String), resolved: false,
			resolvedAs: null, resolvedAt: null, reviewedAt: null,
		}]);
		expect((await api('i/abuse-reports', { limit: 1, untilId: reportId }, reporter)).body.map(r => r.id)).toEqual([previous]);
		expect((await api('i/abuse-reports', {}, target)).body).toEqual([]);
		expect((await api('i/abuse-reports', {}, root)).body).toEqual([]);
		const guest = await api('i/abuse-reports', {});
		expect(guest.status).toBe(400);
		expect(guest.body).toMatchObject({ error: { code: 'ACCESS_DENIED' } });
		const resolve = () => api('admin/resolve-abuse-user-report', { reportId, resolvedAs: 'accept', reason: ' internal rationale ' }, root);
		expect((await Promise.all([resolve(), resolve()])).map(r => r.status).sort()).toEqual([204, 409]);
		expect((await api('i/report-feedback', feedback, target)).status).toBe(400);
		expect((await api('i/report-feedback', feedback, reporter)).status).toBe(204);
		expect((await api('i/abuse-reports', { limit: 1 }, reporter)).body[0].helpful).toBe(false);
		const decision = { reportId, resolvedAs: 'reject', reason: 'after rechecking' } as const;
		expect((await api('admin/review-abuse-user-report', decision, root)).status).toBe(409);
		expect((await api('admin/review-abuse-user-report', { ...decision, reason: '   ' }, reviewer)).status).toBe(400);
		expect((await api('admin/abuse-report/summary', {}, root)).body.reviewable).toBe(0);
		expect((await api('admin/abuse-report/summary', {}, reviewer)).body.reviewable).toBe(1);
		const queue = await api('admin/abuse-user-reports', { state: 'reviewable' }, reviewer);
		expect(queue.body.map(item => item.id)).toEqual([reportId]);
		const single = await api('admin/abuse-user-reports', { reportId }, reviewer);
		expect(single.body.map(item => item.id)).toEqual([reportId]);
		const review = () => api('admin/review-abuse-user-report', decision, reviewer);
		expect((await Promise.all([review(), review()])).map(r => r.status).sort()).toEqual([204, 409]);
		const changed = await api('admin/abuse-user-reports', { state: 'changed' }, root);
		expect(changed.body[0]).toMatchObject({
			id: reportId, assigneeId: root.id, reviewerId: reviewer.id, initialResolvedAs: 'accept', resolvedAs: 'reject',
			resolutionReason: 'internal rationale', reviewReason: 'after rechecking',
			resolutionSeconds: expect.any(Number), resolvedAt: expect.any(String), reviewedAt: expect.any(String),
		});
		expect((await actions(reportId)).map(log => log.type).sort()).toEqual(['resolveAbuseReport', 'reviewAbuseReport']);
		expect((await api('admin/abuse-report/summary', {}, reviewer)).body).toMatchObject({
			resolved: 1, reviewed: 1, changed: 1, reviewable: 0, averageSeconds: expect.any(Number),
		});
		const notifications = await api('i/notifications', { markAsRead: false }, reporter);
		expect(JSON.stringify(notifications.body)).not.toContain('internal rationale');
		expect(JSON.stringify(notifications.body)).not.toContain('after rechecking');
		expect((await api('i/abuse-reports', { limit: 1 }, reporter)).body).toEqual([{
			id: reportId, comment: 'disputed', helpful: null, createdAt: expect.any(String), resolved: true,
			resolvedAs: 'reject', resolvedAt: expect.any(String), reviewedAt: expect.any(String),
		}]);
		expect((await api('i/report-feedback', feedback, reporter)).status).toBe(400);
		const { reviewedAt } = (await api('i/abuse-reports', { limit: 1 }, reporter)).body[0];
		expect((await api('i/report-feedback', { ...feedback, reviewedAt, helpful: true }, reporter)).status).toBe(204);
		const stored = await db.getRepository(MiAbuseUserReport).findOneByOrFail({ id: reportId });
		expect(stored.helpful).toBeUndefined();
		expect(stored.resolutionReason).toBeUndefined();
		expect(stored.reviewReason).toBeUndefined();
	});

	test('a later review uses its own date and treats a null original outcome as a decision', async () => {
		const start = (await api('admin/abuse-report/summary', {}, reviewer)).body;
		const reportId = await createReport('other');
		expect((await api('admin/resolve-abuse-user-report', { reportId }, root)).status).toBe(204);
		await db.getRepository(MiAbuseUserReport).update(reportId, { resolvedAt: new Date(Date.now() - 31 * 86400000) });
		expect((await api('admin/review-abuse-user-report', { reportId, resolvedAs: null, reason: 'unchanged' }, reviewer)).status).toBe(204);
		expect((await api('admin/abuse-report/summary', {}, reviewer)).body).toMatchObject({
			resolved: start.resolved, reviewed: start.reviewed + 1, changed: start.changed,
		});
		const nextId = await createReport('other changed');
		await api('admin/resolve-abuse-user-report', { reportId: nextId }, root);
		await api('admin/review-abuse-user-report', { reportId: nextId, resolvedAs: 'accept', reason: 'confirmed' }, reviewer);
		expect((await api('admin/abuse-report/summary', {}, reviewer)).body.changed).toBe(start.changed + 1);
	});

	test('legacy reports have no invented duration and cannot be re-decided', async () => {
		const reportId = await createReport('legacy');
		const start = (await api('admin/abuse-report/summary', {}, reviewer)).body;
		await db.getRepository(MiAbuseUserReport).update(reportId, { resolved: true, resolvedAs: 'accept' });
		const result = await api('admin/review-abuse-user-report', { reportId, reason: 'not eligible', resolvedAs: 'reject' }, reviewer);
		expect(result.status).toBe(409);
		expect((await api('admin/abuse-report/summary', {}, reviewer)).body).toEqual({ ...start, unresolved: start.unresolved - 1 });
	});

	test('only active public event announcements appear in discovery', async () => {
		const event = { title: '【活动】春日摄影', text: '#摄影', imageUrl: null };
		const visible = await api('admin/announcements/create', event, root);
		await api('admin/announcements/create', { ...event, title: '其他公告' }, root);
		await api('admin/announcements/create', { ...event, userId: reporter.id }, root);
		const existing = await api('admin/announcements/create', { ...event, forExistingUsers: true }, root);
		const newcomer = await signup();
		expect((await api('announcements', { communityEvents: true }, reporter)).body.map(a => a.id)).toEqual([existing.body.id, visible.body.id]);
		expect((await api('announcements', { communityEvents: true }, newcomer)).body.map(a => a.id)).toEqual([visible.body.id]);
		expect((await api('announcements', { communityEvents: true })).status).toBe(401);
	});

	test('prioritizes interest matches while respecting user filters', async () => {
		const tags = await signup();
		const other = await signup();
		const me = await signup();
		for (const user of [tags, other]) {
			await db.getRepository(MiUser).update(user.id, { tags: user === tags ? ['摄影'] : [], updatedAt: new Date(), isExplorable: true });
		}
		const suggested = async () => (await api('users/recommendation', { interests: ['摄影'] }, me)).body.map(u => u.id);
		expect((await suggested())[0]).toBe(tags.id);
		expect(await suggested()).not.toContain(me.id);
		await api('mute/create', { userId: tags.id }, me);
		expect(await suggested()).not.toContain(tags.id);
		expect(await suggested()).toContain(other.id);
		await api('blocking/create', { userId: me.id }, other);
		expect(await suggested()).not.toContain(other.id);
	});

	test('only the reporter can retrieve their result after the original post is deleted', async () => {
		const note = await post(target, { text: '第 12 集' });
		const comment = `【举报帖子 · 未标剧透】 @${target.username}\nhttps://example.test/notes/${note.id}`;
		const reportId = await createReport(comment);
		expect((await api('notes/delete', { noteId: note.id }, target)).status).toBe(204);
		expect((await api('admin/resolve-abuse-user-report', { reportId, resolvedAs: 'accept', reason: 'internal' }, root)).status).toBe(204);
		expect((await api('i/abuse-reports', { limit: 1 }, reporter)).body).toEqual([{
			id: reportId, comment, createdAt: expect.any(String), resolved: true,
			helpful: null, resolvedAs: 'accept', resolvedAt: expect.any(String), reviewedAt: null,
		}]);
		for (const user of [target, reviewer, root]) {
			expect((await api('i/abuse-reports', {}, user)).body).toEqual([]);
		}
	});

	test('official verification does not grant moderation and moderators cannot operate infrastructure or punish staff', async () => {
		const official = await signup();
		expect((await api('admin/update-verification', { userId: official.id, revision: null, kind: 'official', description: '哇酷游戏' }, root)).status).toBe(204);
		expect((await api('admin/abuse-user-reports', {}, official)).status).toBe(403);
		expect((await api('admin/community-pulse', {}, official)).status).toBe(403);
		expect((await api('admin/suspend-user', { userId: target.id }, official)).status).toBe(403);
		expect((await api('admin/relays/list', {}, reviewer)).status).toBe(403);
		expect((await api('admin/queue/stats', {}, reviewer)).status).toBe(403);
		expect((await api('admin/system-webhook/list', {}, reviewer)).status).toBe(403);
		expect((await api('admin/show-user', { userId: root.id }, reviewer)).status).toBe(403);
		expect((await api('admin/show-user', { userId: reviewer.id }, root)).body).toMatchObject({ isAdministrator: false, isModerator: true });
		for (const userId of [root.id, reviewer.id]) {
			expect((await api('admin/suspend-user', { userId }, reviewer)).status).toBe(403);
			expect((await api('admin/unset-user-avatar', { userId }, reviewer)).status).toBe(403);
			expect((await api('admin/delete-account', { userId }, root)).status).toBe(403);
			expect((await api('admin/delete-all-files-of-a-user', { userId }, root)).status).toBe(403);
		}
		expect((await api('admin/suspend-user', { userId: official.id }, reviewer)).status).toBe(204);
		expect((await api('admin/unsuspend-user', { userId: official.id }, reviewer)).status).toBe(204);
	});

	test('parties cannot see, annotate, decide or review their own cases in the staff queue', async () => {
		const before = (await api('admin/abuse-report/summary', {}, reviewer)).body;
		for (const [from, to] of [[reporter, reviewer], [reviewer, target]]) {
			const comment = 'conflict-' + from.id;
			expect((await api('users/report-abuse', { userId: to.id, comment }, from)).status).toBe(204);
			const reportId = (await db.getRepository(MiAbuseUserReport).findOneByOrFail({ comment })).id;
			expect((await api('admin/abuse-user-reports', { reportId }, reviewer)).body).toEqual([]);
			expect((await api('admin/update-abuse-user-report', { reportId, moderationNote: 'note' }, reviewer)).status).toBe(404);
			expect((await api('admin/resolve-abuse-user-report', { reportId }, reviewer)).status).toBe(404);
			expect((await api('admin/resolve-abuse-user-report', { reportId }, root)).status).toBe(204);
			expect((await api('admin/review-abuse-user-report', { reportId, resolvedAs: null, reason: 'conflict' }, reviewer)).status).toBe(409);
		}
		expect((await api('admin/abuse-report/summary', {}, reviewer)).body).toEqual(before);
	});

	test('delegation permits ordinary assignments but not changing staff or granting privileges', async () => {
		const delegated = await role(root, { canEditMembersByModerator: true });
		const privileged = await role(root, { isModerator: true, canEditMembersByModerator: true });
		for (const userId of [reviewer.id, root.id]) {
			const params = { roleId: delegated.id, userId };
			expect((await api('admin/roles/assign', params, reviewer)).body).toMatchObject({ error: { code: 'ACCESS_DENIED' } });
			expect((await api('admin/roles/unassign', params, reviewer)).body).toMatchObject({ error: { code: 'ACCESS_DENIED' } });
		}
		expect((await api('admin/roles/assign', { roleId: privileged.id, userId: target.id }, reviewer)).body).toMatchObject({ error: { code: 'ACCESS_DENIED' } });
		const params = { roleId: delegated.id, userId: target.id };
		expect((await api('admin/roles/assign', params, reviewer)).status).toBe(204);
		expect((await api('admin/roles/unassign', params, reviewer)).status).toBe(204);
	});

	test('internal notes compare under lock and log only committed edits', async () => {
		const reportId = await createReport('concurrent internal notes');
		const save = (moderationNote: string, previousNote?: string) =>
			api('admin/update-abuse-user-report', { reportId, previousNote, moderationNote }, reviewer);
		const results = await Promise.all([save('first', ''), save('second', '')]);
		expect(results.map(r => r.status).sort()).toEqual([204, 409]);
		const winner = results[0].status === 204 ? 'first' : 'second';
		expect((await save(winner, '')).status).toBe(204);
		expect((await save('merged', winner)).status).toBe(204);
		expect((await save('legacy')).status).toBe(204);
		const logs = (await actions(reportId)).filter(row => row.type === 'updateAbuseReportNote');
		expect(logs).toHaveLength(3);
		expect(logs.map(log => log.info)).toContainEqual(expect.objectContaining({ before: winner, after: 'merged' }));
		expect((await api('i/abuse-reports', { reportId }, reporter)).body[0]).not.toHaveProperty('moderationNote');
	});

	test('timed restrictions, appeals and independent review preserve account access', async () => {
		const user = await signup();
		const issue = { action: 'mute', hours: 24, userId: user.id, reason: 'repeated ads', requestId: randomUUID() } as const;
		expect((await api('admin/discipline', issue, reporter)).status).toBe(403);
		expect((await api('admin/discipline', { ...issue, userId: root.id }, reviewer)).status).toBe(403);
		expect((await api('admin/discipline', { ...issue, reason: '   ' }, reviewer)).status).toBe(409);
		const first = await api('admin/discipline', issue, reviewer);
		expect(first.status).toBe(200);
		const recordId = first.body[0].id;
		expect((await api('admin/discipline', issue, reviewer)).body).toHaveLength(1);
		expect((await api('admin/discipline', { ...issue, requestId: randomUUID() }, reviewer)).status).toBe(409);
		expect((await api('notes/create', { text: 'muted' }, user)).status).toBe(403);
		expect((await api('i', {}, user)).status).toBe(200);
		expect((await api('i/discipline', { action: 'list' }, user)).body[0]).not.toHaveProperty('actorId');
		const appeal = { action: 'appeal', recordId, reason: 'mistaken identity' } as const;
		expect((await api('i/discipline', appeal, reporter)).status).toBe(409);
		expect((await api('i/discipline', appeal, user)).status).toBe(200);
		expect((await api('i/discipline', appeal, user)).status).toBe(409);
		expect((await api('admin/discipline', { action: 'pending' }, reviewer)).body).toEqual([]);
		expect((await api('admin/discipline', { action: 'pending' }, root)).body[0].id).toBe(recordId);
		const review = { action: 'accept', recordId, userId: user.id, reason: 'confirmed' } as const;
		for (const staff of [reviewer, root]) {
			expect((await api('admin/discipline', { ...review, action: 'revoke' }, staff)).status).toBe(409);
			expect((await api('admin/discipline', { action: 'list', userId: user.id }, staff)).body[0].canRevoke).toBe(false);
		}
		expect((await api('admin/discipline', review, reviewer)).status).toBe(409);
		expect((await api('admin/discipline', review, root)).body[0].active).toBe(false);
		expect((await api('admin/discipline', review, root)).status).toBe(409);
		expect((await api('notes/create', { text: 'restored' }, user)).status).toBe(200);
		const query = { action: 'list', recordId } as const;
		expect((await api('i/discipline', query, reporter)).body).toEqual([]);
		expect((await api('i/discipline', query, user)).body).toMatchObject([{ id: recordId, decision: 'accept' }]);
		const reader = { token: await createAppToken(user, ['read:notifications']) };
		for (const endpoint of ['i/notifications', 'i/notifications-grouped'] as const) {
			const params = { markAsRead: false, includeTypes: ['app' as const] };
			await expect.poll(async () => (await api(endpoint, params, user)).body.map(item =>
				item.type === 'app' && item.disciplineId === recordId ? item.disciplineAction : null).sort()).toEqual(['accept', 'mute']);
			const delegated = await api(endpoint, params, reader);
			expect(delegated.status).toBe(200);
			expect(delegated.body).toHaveLength(2);
			expect(JSON.stringify(delegated.body)).not.toContain(recordId);
			expect(JSON.stringify(delegated.body)).not.toContain('disciplineAction');
		}
	});

	test('warnings allow posting and interaction restrictions expire without a worker', async () => {
		const user = await signup();
		const data = { userId: user.id, reason: 'reason', requestId: randomUUID() };
		expect((await api('admin/discipline', { ...data, action: 'warn' }, root)).status).toBe(200);
		expect((await api('notes/create', { text: 'warned' }, user)).status).toBe(200);
		const result = await api('admin/discipline', { ...data, requestId: randomUUID(), action: 'freeze', hours: 1 }, root);
		expect(result.status).toBe(200);
		expect((await api('following/create', { userId: target.id }, user)).status).toBe(403);
		expect((await api('i/import-following', { fileId: target.id }, user)).status).toBe(403);
		expect((await api('chat/messages/create-to-user', { toUserId: target.id, text: 'blocked' }, user)).status).toBe(403);
		expect((await api('users/report-abuse', { userId: target.id, comment: 'still allowed' }, user)).status).toBe(204);
		await db.query('UPDATE discipline SET "expiresAt" = NOW() WHERE id = $1', [result.body[0].id]);
		expect((await api('notes/create', { text: 'expired' }, user)).status).toBe(200);
	});
	test('retries merge only identical recent open reports from the same reporter', async () => {
		const comment = 'same evidence and explanation';
		const send = (text: string, user = reporter) => api('users/report-abuse', { userId: target.id, comment: text }, user);
		const repo = db.getRepository(MiAbuseUserReport);
		const match = { reporterId: reporter.id, targetUserId: target.id, comment };
		const responses = await Promise.all([send(comment), send(' ' + comment + ' ')]);
		expect(responses.map(r => r.status)).toEqual([204, 204]);
		expect(await repo.countBy(match)).toBe(1);
		expect((await send(comment, reviewer)).status).toBe(204);
		expect((await send(comment + ' new evidence')).status).toBe(204);
		expect(await repo.countBy({ comment })).toBe(2);
		expect(await repo.countBy({ ...match, comment: comment + ' new evidence' })).toBe(1);
		await repo.update(match, { resolved: true });
		expect((await send(comment)).status).toBe(204);
		const pending = { ...match, resolved: false };
		expect(await repo.countBy(pending)).toBe(1);
		const old = new IdService(loadConfig()).gen(Date.now() - 10 * 60 * 1000);
		await repo.update(pending, { id: old });
		expect((await send(comment)).status).toBe(204);
		expect(await repo.countBy(pending)).toBe(2);
	});

	test('the reporter cannot read or decide a linked appeal even with staff permissions', async () => {
		const user = await signup();
		const comment = 'staff filing a personal complaint';
		const userId = user.id;
		expect((await api('users/report-abuse', { userId, comment }, reviewer)).status).toBe(204);
		const reportId = (await db.getRepository(MiAbuseUserReport).findOneByOrFail({ comment })).id;
		const issue = { action: 'warn', userId, reason: 'notice', reportId, resolutionReason: 'action taken', requestId: randomUUID() } as const;
		const recordId = (await api('admin/discipline', issue, root)).body[0].id;
		expect((await api('i/discipline', { action: 'appeal', recordId, reason: 'private appeal' }, user)).status).toBe(200);
		expect((await api('admin/discipline', { action: 'list', userId }, reviewer)).body).toEqual([]);
		expect((await api('admin/discipline', { action: 'pending' }, reviewer)).body.some(r => r.id === recordId)).toBe(false);
		const review = { userId, recordId, reason: 'checked' };
		for (const action of ['uphold', 'accept'] as const) {
			expect((await api('admin/discipline', { ...review, action }, reviewer)).status).toBe(409);
		}
		const independent = await signup();
		await api('admin/roles/assign', { roleId: reviewerRoleId, userId: independent.id }, root);
		expect((await api('admin/discipline', { action: 'pending' }, independent)).body.some(r => r.id === recordId && r.canReview)).toBe(true);
		expect((await api('admin/discipline', { ...review, action: 'accept' }, independent)).status).toBe(200);
		expect((await api('i/discipline', { action: 'list' }, user)).body[0].decision).toBe('accept');
	});

	test('administrator who filed a report must also recuse from revocation', async () => {
		const userId = (await signup()).id;
		const comment = 'filed by administrator';
		expect((await api('users/report-abuse', { userId, comment }, root)).status).toBe(204);
		const reportId = (await db.getRepository(MiAbuseUserReport).findOneByOrFail({ comment })).id;
		const issue = { action: 'warn', userId, reason: 'notice', reportId, resolutionReason: 'checked', requestId: randomUUID() } as const;
		const recordId = (await api('admin/discipline', issue, reviewer)).body[0].id;
		const revoke = { action: 'revoke', userId, recordId, reason: 'withdrawn' } as const;
		expect((await api('admin/discipline', revoke, root)).status).toBe(409);
		expect((await api('admin/discipline', revoke, reviewer)).status).toBe(200);
	});

	test('links a single sanction to the reported account and keeps internal reasons private', async () => {
		const reportId = await createReport('linked decision');
		const issue = {
			action: 'mute', hours: 24, userId: target.id, reportId, requestId: randomUUID(),
			reason: 'public explanation', resolutionReason: 'internal finding',
		} as const;
		expect((await api('admin/discipline', issue, reporter)).status).toBe(403);
		expect((await api('admin/discipline', { ...issue, userId: reporter.id }, reviewer)).status).toBe(409);
		expect((await actions(reportId))).toHaveLength(0);
		const results = await Promise.all([issue, { ...issue, requestId: randomUUID() }].map(data => api('admin/discipline', data, reviewer)));
		expect(results.map(r => r.status).sort()).toEqual([200, 409]);
		const row = results.find(r => r.status === 200)!.body[0];
		expect(row.reportId).toBe(reportId);
		expect((await actions(reportId)).map(l => l.type).sort()).toEqual(['discipline', 'resolveAbuseReport']);
		const personal = (await api('i/discipline', { action: 'list' }, target)).body[0];
		expect(personal).not.toHaveProperty('reportId');
		expect(JSON.stringify(personal)).not.toContain('internal finding');
		expect((await api('i/abuse-reports', { reportId }, target)).body).toEqual([]);
		const history = (await api('i/abuse-reports', { reportId }, reporter)).body;
		expect(history).toHaveLength(1);
		expect(history[0].resolvedAs).toBe('accept');
		expect(JSON.stringify(history)).not.toContain('public explanation');
		const review = { reportId, resolvedAs: 'reject', reason: 'rechecked' } as const;
		expect((await api('admin/review-abuse-user-report', review, root)).status).toBe(409);
		expect((await api('admin/discipline', { userId: target.id, action: 'revoke', recordId: row.id, reason: 'withdrawn' }, root)).status).toBe(200);
		expect((await api('admin/review-abuse-user-report', review, root)).status).toBe(204);
		await expect.poll(async () => (await api('i/notifications', { markAsRead: false, limit: 50 }, reporter)).body
			.filter(n => n.type === 'abuseReportResolved' && n.reportId === reportId)
			.map(n => 'decision' in n ? n.decision : null).sort()).toEqual(['accept', 'reject']);
		expect(await actions(reportId)).toHaveLength(4);
	});
});
