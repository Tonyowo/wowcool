/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { setTimeout } from 'node:timers/promises';
import * as Redis from 'ioredis';
import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { In } from 'typeorm';
import { ReplyError } from 'ioredis';
import { DI } from '@/di-symbols.js';
import type { MiUser } from '@/models/User.js';
import type { MiNotification } from '@/models/Notification.js';
import { bindThis } from '@/decorators.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { PushNotificationService } from '@/core/PushNotificationService.js';
import { NotificationEntityService } from '@/core/entities/NotificationEntityService.js';
import { NotificationReadService } from '@/core/NotificationReadService.js';
import { IdService } from '@/core/IdService.js';
import { CacheService } from '@/core/CacheService.js';
import type { Config } from '@/config.js';
import { UserListService } from '@/core/UserListService.js';
import { FilterUnionByProperty, groupedNotificationTypes, obsoleteNotificationTypes } from '@/types.js';
import { trackPromise } from '@/misc/promise-tracker.js';
import { checkWordMute } from '@/misc/check-word-mute.js';
import type { Packed } from '@/misc/json-schema.js';

const hardWordMuteTypes = new Set<MiNotification['type']>(['reply', 'mention', 'quote', 'note', 'pollEnded']);

// These events stay in the inbox and the live in-app stream.
const inAppOnly = new Set<MiNotification['type']>([
	'follow', 'receiveFollowRequest', 'followRequestAccepted', 'reply', 'mention',
	'renote', 'quote', 'reaction', 'workLike', 'workReply', 'pollEnded',
]);

@Injectable()
export class NotificationService implements OnApplicationShutdown {
	#shutdownController = new AbortController();

	constructor(
		@Inject(DI.config)
		private config: Config,

		@Inject(DI.redis)
		private redisClient: Redis.Redis,

		private notificationReadService: NotificationReadService,
		private notificationEntityService: NotificationEntityService,
		private idService: IdService,
		private globalEventService: GlobalEventService,
		private pushNotificationService: PushNotificationService,
		private cacheService: CacheService,
		private userListService: UserListService,
	) {
	}

	@bindThis
	public async readAllNotification(
		userId: MiUser['id'],
		force = false,
	) {
		await this.notificationReadService.getState(userId, 'all');
		return this.postReadAllNotifications(userId);
	}

	@bindThis
	public async readNotifications(userId: MiUser['id'], notificationIds: string[]) {
		const state = await this.notificationReadService.getState(userId, 'some', notificationIds);
		const marked = Array.isArray(state.marked) ? state.marked : [];
		this.globalEventService.publishMainStream(userId, 'notificationsRead', { notificationIds: marked, unreadCount: state.unreadCount });
		if (state.unreadCount === 0) this.postReadAllNotifications(userId);
		return { unreadCount: state.unreadCount };
	}

	@bindThis
	private postReadAllNotifications(userId: MiUser['id']) {
		this.globalEventService.publishMainStream(userId, 'readAllNotifications');
		this.pushNotificationService.pushNotification(userId, 'readAllNotifications', undefined);
	}

	@bindThis
	public createNotification<T extends MiNotification['type']>(
		notifieeId: MiUser['id'],
		type: T,
		data: Omit<FilterUnionByProperty<MiNotification, 'type', T>, 'type' | 'id' | 'createdAt' | 'notifierId'>,
		notifierId?: MiUser['id'] | null,
	) {
		trackPromise(
			this.#createNotificationInternal(notifieeId, type, data, notifierId),
		);
	}

	async #createNotificationInternal<T extends MiNotification['type']>(
		notifieeId: MiUser['id'],
		type: T,
		data: Omit<FilterUnionByProperty<MiNotification, 'type', T>, 'type' | 'id' | 'createdAt' | 'notifierId'>,
		notifierId?: MiUser['id'] | null,
	): Promise<MiNotification | null> {
		const profile = await this.cacheService.userProfileCache.fetch(notifieeId);

		// 古いMisskeyバージョンのキャッシュが残っている可能性がある
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		const recieveConfig = (profile.notificationRecieveConfig ?? {})[type];
		if (recieveConfig?.type === 'never') {
			return null;
		}

		if (notifierId) {
			if (notifieeId === notifierId) {
				return null;
			}

			const mutings = await this.cacheService.userMutingsCache.fetch(notifieeId);
			if (mutings.has(notifierId)) {
				return null;
			}

			if (recieveConfig?.type === 'following') {
				const isFollowing = await this.cacheService.userFollowingsCache.fetch(notifieeId).then(followings => Object.hasOwn(followings, notifierId));
				if (!isFollowing) {
					return null;
				}
			} else if (recieveConfig?.type === 'follower') {
				const isFollower = await this.cacheService.userFollowingsCache.fetch(notifierId).then(followings => Object.hasOwn(followings, notifieeId));
				if (!isFollower) {
					return null;
				}
			} else if (recieveConfig?.type === 'mutualFollow') {
				const [isFollowing, isFollower] = await Promise.all([
					this.cacheService.userFollowingsCache.fetch(notifieeId).then(followings => Object.hasOwn(followings, notifierId)),
					this.cacheService.userFollowingsCache.fetch(notifierId).then(followings => Object.hasOwn(followings, notifieeId)),
				]);
				if (!(isFollowing && isFollower)) {
					return null;
				}
			} else if (recieveConfig?.type === 'followingOrFollower') {
				const [isFollowing, isFollower] = await Promise.all([
					this.cacheService.userFollowingsCache.fetch(notifieeId).then(followings => Object.hasOwn(followings, notifierId)),
					this.cacheService.userFollowingsCache.fetch(notifierId).then(followings => Object.hasOwn(followings, notifieeId)),
				]);
				if (!isFollowing && !isFollower) {
					return null;
				}
			} else if (recieveConfig?.type === 'list') {
				const isMember = await this.userListService.membersCache.fetch(recieveConfig.userListId).then(members => members.has(notifierId));
				if (!isMember) {
					return null;
				}
			}
		}

		const notification = {
			id: this.idService.gen(),
			createdAt: new Date(),
			type,
			...(notifierId ? { notifierId } : {}),
			...data,
		} as unknown as FilterUnionByProperty<MiNotification, 'type', T>;

		// Use only the recipient's visible text, including reply-gated and private posts.
		// Check before XADD so muted items cannot create unread badges.
		let preview: Packed<'Notification'> | null = null;
		if (hardWordMuteTypes.has(type) && profile.hardMutedWords?.length) {
			preview = await this.notificationEntityService.pack(notification, notifieeId, {});
			if (preview == null) return null;
			if ('note' in preview && preview.note.userId !== notifieeId && !preview.note.isHidden) {
				for (const note of [preview.note, preview.note.reply, preview.note.renote]) {
					if (note == null || note.isHidden || note.deletedAt) continue;
					if (await checkWordMute(note, { id: notifieeId }, profile.hardMutedWords)) return null;
				}
			}
		}

		do {
			try {
				await this.redisClient.xadd(
					`notificationTimeline:${notifieeId}`,
					'MAXLEN', '~', this.config.perUserNotificationsMaxCount.toString(),
					this.toXListId(notification.id),
					'data', JSON.stringify(notification));
			} catch (e) {
				// The ID specified in XADD is equal or smaller than the target stream top item で失敗することがあるのでリトライ
				if (e instanceof ReplyError) {
					notification.id = this.idService.gen();
					continue;
				}
				throw e;
			}

			break;
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		} while (true);

		const packed = preview ?? await this.notificationEntityService.pack(notification, notifieeId, {});

		if (packed == null) return null;
		// XADD retries can change the final ID after the mute check.
		if (preview != null) packed.id = notification.id;

		// A request can be withdrawn while the notification is being packed.
		if (notification.type === 'receiveFollowRequest' && (await this.notificationReadService.hiddenIds(notifieeId, [notification])).size) return null;

		// Publish notification event
		this.globalEventService.publishMainStream(notifieeId, 'notification', packed);

		// 2秒経っても(今回作成した)通知が既読にならなかったら「未読の通知がありますよ」イベントを発行する
		// テスト通知の場合は即時発行
		const interval = notification.type === 'test' ? 0 : 2000;
		trackPromise(setTimeout(interval, 'unread notification', { signal: this.#shutdownController.signal }).then(async () => {
			const readState = await this.notificationReadService.getState(notifieeId, 'raw');
			if (readState.states[notification.id] !== false) return;
			if (notification.type === 'receiveFollowRequest' && (await this.notificationReadService.hiddenIds(notifieeId, [notification])).size) return;

			this.globalEventService.publishMainStream(notifieeId, 'unreadNotification', packed);
			// Keep account decisions off lock screens.
			if (!inAppOnly.has(type) && !('disciplineId' in notification && notification.disciplineId)) {
				this.pushNotificationService.pushNotification(notifieeId, 'notification', packed);
			}
		}, () => { /* aborted, ignore it */ }));

		return notification;
	}

	@bindThis
	public async flushAllNotifications(userId: MiUser['id']) {
		await Promise.all([
			this.redisClient.del(`notificationTimeline:${userId}`),
			this.redisClient.del(`latestReadNotification:${userId}`),
			this.redisClient.del(`seenNotifications:${userId}`),
		]);
		this.globalEventService.publishMainStream(userId, 'notificationFlushed');
	}

	@bindThis
	public dispose(): void {
		this.#shutdownController.abort();
	}

	private toXListId(id: string): string {
		const { date, additional } = this.idService.parseFull(id);
		// Redis Stream sequenceはunit64制約があるため、収まらない場合は下位64bitを取る
		return date.toString() + '-' + BigInt.asUintN(64, additional).toString();
	}

	@bindThis
	public async getNotifications(
		userId: MiUser['id'],
		{
			sinceId,
			untilId,
			limit = 20,
			includeTypes,
			excludeTypes,
		}: {
			sinceId?: string,
			untilId?: string,
			limit?: number,
			// any extra types are allowed, those are no-op
			includeTypes?: (MiNotification['type'] | string)[],
			excludeTypes?: (MiNotification['type'] | string)[],
		},
	): Promise<MiNotification[]> {
		let sinceTime = sinceId ? this.toXListId(sinceId) : null;
		let untilTime = untilId ? this.toXListId(untilId) : null;

		const notifications: MiNotification[] = [];
		const forward = !!sinceId && !untilId;
		const key = `notificationTimeline:${userId}`;
		let batch = limit;
		while (notifications.length < limit) {
			const rows = forward
				? await this.redisClient.xrange(key, '(' + sinceTime, '+', 'COUNT', batch)
				: await this.redisClient.xrevrange(key, untilTime ? '(' + untilTime : '+', sinceTime ? '(' + sinceTime : '-', 'COUNT', batch);
			if (!rows.length) break;
			const candidates = rows.map(row => JSON.parse(row[1][1]) as MiNotification)
				.filter(item => includeTypes?.length ? includeTypes.includes(item.type) : !excludeTypes?.includes(item.type));
			const hidden = await this.notificationReadService.hiddenIds(userId, candidates);
			notifications.push(...candidates.filter(item => !hidden.has(item.id)).slice(0, limit - notifications.length));
			if (rows.length < batch) break;
			// Advance using the raw stream boundary, even when every row was filtered out.
			if (forward) sinceTime = rows[rows.length - 1][0];
			else untilTime = rows[rows.length - 1][0];
			batch = 100;
		}
		if (!notifications.length) return [];
		const readState = await this.notificationReadService.getState(userId, 'raw');
		return notifications.map(notification => ({ ...notification, isRead: readState.states[notification.id] ?? true }));
	}

	@bindThis
	public onApplicationShutdown(signal?: string | undefined): void {
		this.dispose();
	}
}
