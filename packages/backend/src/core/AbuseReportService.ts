/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import { type EntityManager, In, IsNull, MoreThan, Not } from 'typeorm';
import { MiDiscipline } from '@/models/Discipline.js';
import { MiAbuseUserReport } from '@/models/AbuseUserReport.js';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import type { AbuseUserReportsRepository, InstancesRepository, MiUser, UsersRepository } from '@/models/_.js';
import { AbuseReportNotificationService } from '@/core/AbuseReportNotificationService.js';
import { QueueService } from '@/core/QueueService.js';
import { ApRendererService } from '@/core/activitypub/ApRendererService.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { SystemAccountService } from '@/core/SystemAccountService.js';
import { NotificationService } from './NotificationService.js';
import { UtilityService } from './UtilityService.js';
import { IdService } from './IdService.js';

@Injectable()
export class AbuseReportService {
	constructor(
		@Inject(DI.abuseUserReportsRepository)
		private abuseUserReportsRepository: AbuseUserReportsRepository,

		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		@Inject(DI.instancesRepository)
		private instancesRepository: InstancesRepository,

		private utilityService: UtilityService,
		private idService: IdService,
		private notificationService: NotificationService,
		private abuseReportNotificationService: AbuseReportNotificationService,
		private queueService: QueueService,
		private systemAccountService: SystemAccountService,
		private apRendererService: ApRendererService,
		private moderationLogService: ModerationLogService,
	) {
	}

	/**
	 * ユーザからの通報をDBに記録し、その内容を下記の手段で管理者各位に通知する.
	 * - 管理者用Redisイベント
	 * - EMail（モデレータ権限所有者ユーザ＋metaテーブルに設定されているメールアドレス）
	 * - SystemWebhook
	 *
	 * @param params 通報内容. もし複数件の通報に対応した時のために、あらかじめ複数件を処理できる前提で考える
	 * @see AbuseReportNotificationService.notify
	 */
	@bindThis
	public async report(params: {
		targetUserId: MiAbuseUserReport['targetUserId'],
		targetUserHost: MiAbuseUserReport['targetUserHost'],
		reporterId: MiAbuseUserReport['reporterId'],
		reporterHost: MiAbuseUserReport['reporterHost'],
		comment: string,
	}[]) {
		const entities = params.map(param => {
			return {
				id: this.idService.gen(),
				targetUserId: param.targetUserId,
				targetUserHost: param.targetUserHost,
				reporterId: param.reporterId,
				reporterHost: param.reporterHost,
				comment: param.comment,
			};
		});

		const reports = Array.of<MiAbuseUserReport>();
		for (const entity of entities) {
			if (entity.reporterHost != null || !entity.reporterId) {
				reports.push(await this.abuseUserReportsRepository.insertOne(entity));
				continue;
			}

			// A retry after a lost response can race the original insert on another worker.
			const report = await this.abuseUserReportsRepository.manager.transaction(async manager => {
				await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`report:${entity.reporterId}:${entity.targetUserId}`]);
				const pending = await manager.existsBy(MiAbuseUserReport, {
					reporterId: entity.reporterId, targetUserId: entity.targetUserId, resolved: false,
					comment: entity.comment, id: MoreThan(this.idService.gen(Date.now() - 5 * 60 * 1000)),
				});
				if (pending) return null;
				await manager.insert(MiAbuseUserReport, entity);
				return manager.findOneByOrFail(MiAbuseUserReport, { id: entity.id });
			});
			if (report) reports.push(report);
		}
		if (!reports.length) return;

		// Reports are durable at this point. A failed delivery must not prompt resubmission.
		const results = await Promise.allSettled([
			this.abuseReportNotificationService.notifyAdminStream(reports),
			this.abuseReportNotificationService.notifySystemWebhook(reports, 'abuseReport'),
			this.abuseReportNotificationService.notifyMail(reports),
		]);
		for (const [index, result] of results.entries()) {
			if (result.status === 'rejected') {
				const channel = ['stream', 'webhook', 'mail'][index];
				Logger.warn(`Report ${channel} delivery failed for ${reports.map(report => report.id).join(', ')}`, AbuseReportService.name);
			}
		}
	}

	/**
	 * 通報を解決し、その内容を下記の手段で管理者各位に通知する.
	 * - SystemWebhook
	 *
	 * @param params 通報内容. もし複数件の通報に対応した時のために、あらかじめ複数件を処理できる前提で考える
	 * @param moderator 通報を処理したユーザ
	 * @see AbuseReportNotificationService.notify
	 */
	@bindThis
	public async resolve(
		params: {
			reportId: string;
			resolvedAs: MiAbuseUserReport['resolvedAs'];
			reason?: string;
		}[],
		moderator: MiUser,
	) {
		const paramsMap = new Map(params.map(it => [it.reportId, it]));
		const reports = await this.abuseUserReportsRepository.findBy({
			id: In(params.map(it => it.reportId)),
		});

		const completed: MiAbuseUserReport[] = [];
		for (const report of reports) {
			const ps = paramsMap.get(report.id);
			if (!ps || report.resolved) continue;

			const snapshot = await this.abuseUserReportsRepository.manager.transaction(manager =>
				this.resolveInTransaction(manager, report, ps, moderator));

			if (!snapshot) continue;
			completed.push(snapshot);
			this.notifyReporter(snapshot, false);
		}

		if (completed.length) {
			await this.notifyResolvedWebhooks(completed);
		}
		return completed.length;
	}

	public async resolveInTransaction(manager: EntityManager, report: MiAbuseUserReport, ps: {
		resolvedAs: MiAbuseUserReport['resolvedAs']; reason?: string;
	}, moderator: MiUser) {
		if (report.targetUserId === moderator.id || report.reporterId === moderator.id) return null;
		const resolvedAt = new Date();
		const createdAt = this.idService.parse(report.id).date;
		const transition = await manager.update(MiAbuseUserReport, { id: report.id, resolved: false }, {
			resolved: true,
			assigneeId: moderator.id,
			resolvedAs: ps.resolvedAs,
			initialResolvedAs: ps.resolvedAs,
			resolvedAt,
			resolutionSeconds: Math.max(0, Math.floor((resolvedAt.getTime() - createdAt.getTime()) / 1000)),
			resolutionReason: ps.reason?.trim() || null,
		});
		if (transition.affected !== 1) return null;

		await this.moderationLogService.log(moderator, 'resolveAbuseReport', {
			reportId: report.id,
			report,
			resolvedAs: ps.resolvedAs,
		}, manager);
		// Capture the initial decision before a concurrent review can change it.
		return manager.findOneByOrFail(MiAbuseUserReport, { id: report.id });
	}

	private notifyReporter(report: MiAbuseUserReport, reviewed: boolean) {
		if (report.reporterHost == null && report.reporterId) {
			this.notificationService.createNotification(report.reporterId, 'abuseReportResolved', {
				reportId: report.id, decision: report.resolvedAs, reviewed,
			});
		}
	}

	public async notifyResolution(report: MiAbuseUserReport) {
		this.notifyReporter(report, false);
		await this.notifyResolvedWebhooks([report]);
	}

	private async notifyResolvedWebhooks(reports: MiAbuseUserReport[]) {
		try {
			await this.abuseReportNotificationService.notifySystemWebhook(reports, 'abuseReportResolved');
		} catch {
			Logger.warn('Failed to enqueue resolution webhook for ' + reports.map(report => report.id).join(', '), AbuseReportService.name);
		}
	}

	@bindThis
	public async review(reportId: string, decision: MiAbuseUserReport['resolvedAs'], reason: string, moderator: MiUser) {
		const updated = await this.abuseUserReportsRepository.manager.transaction(async manager => {
			const report = await manager.findOne(MiAbuseUserReport, {
				where: { id: reportId },
				lock: { mode: 'pessimistic_write' },
			});
			if (!report?.resolved || report.assigneeId === moderator.id || report.targetUserId === moderator.id || report.reporterId === moderator.id) return false;

			if (decision !== 'accept' && await manager.existsBy(MiDiscipline, { reportId, revokedAt: IsNull() })) return false;
			const result = await manager.update(MiAbuseUserReport, {
				id: report.id, resolved: true, resolvedAt: Not(IsNull()), reviewedAt: IsNull(),
			}, {
				resolvedAs: decision,
				reviewedAt: new Date(), helpful: null,
				reviewerId: moderator.id,
				reviewReason: reason.trim(),
			});
			if (result.affected !== 1) return false;

			await this.moderationLogService.log(moderator, 'reviewAbuseReport', {
				reportId: report.id, before: report.resolvedAs, after: decision,
			}, manager);
			report.resolvedAs = decision;
			return report;
		});
		if (updated) this.notifyReporter(updated, true);
		return !!updated;
	}

	@bindThis
	public async forward(
		reportId: MiAbuseUserReport['id'],
		moderator: MiUser,
	) {
		const report = await this.abuseUserReportsRepository.findOneByOrFail({ id: reportId });

		if (!report.targetUserHost || report.forwarded || !this.utilityService.isFederationAllowedHost(report.targetUserHost)) return false;

		const targetUser = await this.usersRepository.findOneBy({ id: report.targetUserId });
		if (!targetUser?.uri || targetUser.host !== report.targetUserHost || !targetUser.inbox) return false;
		const inbox = URL.parse(targetUser.inbox);
		if (!inbox || inbox.protocol !== 'https:' || inbox.username || inbox.password || !this.utilityService.isFederationAllowedUri(inbox.href)) return false;

		const instance = await this.instancesRepository.findOneBy({ host: this.utilityService.extractDbHost(inbox.href) });
		if (instance && (instance.suspensionState !== 'none' || this.utilityService.isDeliverSuspendedSoftware(instance))) return false;

		const actor = await this.systemAccountService.fetch('actor');
		const flag = this.apRendererService.renderFlag(actor, targetUser.uri, report.comment);
		const activity = this.apRendererService.addContext(flag);
		const claim = await this.abuseUserReportsRepository.update({ id: report.id, forwarded: false }, { forwarded: true });
		if (claim.affected !== 1) return false;

		try {
			await this.queueService.deliver(actor, activity, targetUser.inbox, false);
		} catch (error) {
			await this.abuseUserReportsRepository.update(report.id, { forwarded: false });
			throw error;
		}

		this.moderationLogService
			.log(moderator, 'forwardAbuseReport', {
				reportId: report.id,
				report: report,
			});
		return true;
	}

	@bindThis
	public async update(
		reportId: MiAbuseUserReport['id'],
		params: { moderationNote?: string; previousNote?: string },
		moderator: MiUser,
	) {
		return this.abuseUserReportsRepository.manager.transaction(async manager => {
			const report = await manager.findOne(MiAbuseUserReport, {
				where: { id: reportId }, lock: { mode: 'pessimistic_write' },
			});
			if (!report || report.targetUserId === moderator.id || report.reporterId === moderator.id) return 'unavailable';
			const note = params.moderationNote;
			if (note == null || report.moderationNote === note) return 'unchanged';
			// Older clients do not send a snapshot. New clients must compare under the same row lock as the write.
			if (params.previousNote != null && params.previousNote !== report.moderationNote) return 'conflict';

			await manager.update(MiAbuseUserReport, report.id, { moderationNote: note });
			await this.moderationLogService.log(moderator, 'updateAbuseReportNote', {
				reportId, report, before: report.moderationNote, after: note,
			}, manager);
			return 'updated';
		});
	}
}
