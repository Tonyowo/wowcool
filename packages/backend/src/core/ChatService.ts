/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import * as mfm from 'mfm-js';
import * as Redis from 'ioredis';
import { Brackets, EntityManager, EntityNotFoundError, In, IsNull, MoreThan, QueryFailedError } from 'typeorm';
import { DI } from '@/di-symbols.js';
import Logger from '@/logger.js';
import type { Config } from '@/config.js';
import { QueueService } from '@/core/QueueService.js';
import { IdService } from '@/core/IdService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import { ChatEntityService } from '@/core/entities/ChatEntityService.js';
import { ApRendererService } from '@/core/activitypub/ApRendererService.js';
import { PushNotificationService } from '@/core/PushNotificationService.js';
import { bindThis } from '@/decorators.js';
import type { ChatApprovalsRepository, ChatMessagesRepository, ChatRoomBansRepository, ChatRoomInviteLinksRepository, ChatRoomInvitationsRepository, ChatRoomJoinRequestsRepository, ChatRoomMembershipsRepository, ChatRoomsRepository, MiChatRoom, MiChatRoomBan, MiChatRoomInviteLink, MiChatRoomMembership, MiDriveFile, MiUser, UsersRepository } from '@/models/_.js';
import { CacheService } from '@/core/CacheService.js';
import { UserBlockingService } from '@/core/UserBlockingService.js';
import { QueryService } from '@/core/QueryService.js';
import { RoleService } from '@/core/RoleService.js';
import { UserFollowingService } from '@/core/UserFollowingService.js';
import { MiModerationLog } from '@/models/ModerationLog.js';
import { MiChatRoomInvitation } from '@/models/ChatRoomInvitation.js';
import { MiChatRoomJoinRequest } from '@/models/ChatRoomJoinRequest.js';
import { chatRoomAdminPermissions, type ChatRoomAdminPermission, type ChatRoomDiscoverability, type ChatRoomJoinPolicy } from '@/models/ChatRoom.js';
import { MiChatMessageReceipt } from '@/models/ChatMessageReceipt.js';
import { canQuoteMessage, MiChatMessage, type ChatMessageSystemEvent } from '@/models/ChatMessage.js';
import type { ChatRoomMembershipRole } from '@/models/ChatRoomMembership.js';
import { Packed } from '@/misc/json-schema.js';
import { sqlLikeEscape } from '@/misc/sql-like-escape.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import { emojiRegex } from '@/misc/emoji-regex.js';
import { NotificationService } from '@/core/NotificationService.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { L_CHARS, secureRndstr } from '@/misc/secure-rndstr.js';
import { extractMentions } from '@/misc/extract-mentions.js';

export class ChatMessageAccessError extends Error {}

const logger = new Logger('chat');
const DEFAULT_ROOM_MAX_MEMBERS = 50;
const DEFAULT_INVITATION_EXPIRATION_MS = 1000 * 60 * 60 * 24 * 7;
const ROOM_INVITE_LINK_CODE_LENGTH = 12;
const MAX_REACTIONS_PER_MESSAGE = 100;
const ROOM_MENTION_ALL_COOLDOWN_MS = 1000 * 60 * 10;
const isCustomEmojiRegexp = /^:([\w+-]+)(?:@\.)?:$/;
const mentionAllRegexp = /(^|[\s\u3000])@(all|everyone|全员|全体成员|全體成員|全員)(?=$|[\s\u3000.,!?，。！？:：;；])/i;

// Keep the latest-ID keys for rolling upgrades. Index only outstanding IDs until
// read: a fixed-size tail loses unread state after a batch of deletions.
const recordUnread = `
	local function track(key, tail)
		local previous = redis.call('GET', key)
		if not previous then
			redis.call('UNLINK', tail)
			redis.call('ZADD', tail, 0, ARGV[2])
		else
			-- Include the previous marker even when upgrading from a marker-only key.
			redis.call('ZADD', tail, 0, previous, 0, ARGV[2])
		end
		redis.call('SET', key, redis.call('ZREVRANGE', tail, 0, 0)[1])
	end
	local stride = tonumber(ARGV[3]) or 3
	for i = 1, #KEYS, stride do
		track(KEYS[i+1], KEYS[i+2])
		if stride == 5 then track(KEYS[i+3], KEYS[i+4]) end
		redis.call('SADD', KEYS[i], ARGV[1])
	end
`;

const forgetUnread = `
	local function forget(key, tail)
		redis.call('ZREM', tail, ARGV[2])
		if redis.call('GET', key) ~= ARGV[2] then return end
		local previous = redis.call('ZREVRANGE', tail, 0, 0)[1]
		if previous then
			redis.call('SET', key, previous)
		else
			redis.call('DEL', key)
		end
	end
	forget(KEYS[2], KEYS[3])
	if KEYS[4] then forget(KEYS[4], KEYS[5]) end
	if redis.call('EXISTS', KEYS[2]) == 0 then redis.call('SREM', KEYS[1], ARGV[1]) end
	return redis.call('SCARD', KEYS[1])
`;

// TODO: ReactionServiceのやつと共通化
function normalizeEmojiString(x: string) {
	const match = emojiRegex.exec(x);
	if (match) {
		// 合字を含む1つの絵文字
		const unicode = match[0];

		// 異体字セレクタ除去
		return unicode.match('\u200d') ? unicode : unicode.replace(/\ufe0f/g, '');
	} else {
		throw new Error('invalid emoji');
	}
}

export class ChatReplyUnavailableError extends Error {}
export class ChatMessageConflictError extends Error {}

export class ChatNotAllowedError extends Error {}

@Injectable()
export class ChatService implements OnApplicationShutdown {
	#shutdownController = new AbortController();

	constructor(
		@Inject(DI.config)
		private config: Config,

		@Inject(DI.redis)
		private redisClient: Redis.Redis,

		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		@Inject(DI.chatMessagesRepository)
		private chatMessagesRepository: ChatMessagesRepository,

		@Inject(DI.chatApprovalsRepository)
		private chatApprovalsRepository: ChatApprovalsRepository,

		@Inject(DI.chatRoomsRepository)
		private chatRoomsRepository: ChatRoomsRepository,

		@Inject(DI.chatRoomInvitationsRepository)
		private chatRoomInvitationsRepository: ChatRoomInvitationsRepository,

		@Inject(DI.chatRoomInviteLinksRepository)
		private chatRoomInviteLinksRepository: ChatRoomInviteLinksRepository,

		@Inject(DI.chatRoomBansRepository)
		private chatRoomBansRepository: ChatRoomBansRepository,

		@Inject(DI.chatRoomJoinRequestsRepository)
		private chatRoomJoinRequestsRepository: ChatRoomJoinRequestsRepository,

		@Inject(DI.chatRoomMembershipsRepository)
		private chatRoomMembershipsRepository: ChatRoomMembershipsRepository,

		private cacheService: CacheService,
		private userEntityService: UserEntityService,
		private chatEntityService: ChatEntityService,
		private idService: IdService,
		private globalEventService: GlobalEventService,
		private apRendererService: ApRendererService,
		private queueService: QueueService,
		private pushNotificationService: PushNotificationService,
		private notificationService: NotificationService,
		private userBlockingService: UserBlockingService,
		private queryService: QueryService,
		private roleService: RoleService,
		private userFollowingService: UserFollowingService,
		private customEmojiService: CustomEmojiService,
		private moderationLogService: ModerationLogService,
	) {
	}

	private getUserUnreadMarkerKey(userId: MiUser['id'], otherId: MiUser['id']) {
		return `newUserChatMessageExists:${userId}:${otherId}`;
	}

	private getRoomUnreadMarkerKey(userId: MiUser['id'], roomId: MiChatRoom['id']) {
		return `newRoomChatMessageExists:${userId}:${roomId}`;
	}

	private getRoomMentionUnreadMarkerKey(userId: MiUser['id'], roomId: MiChatRoom['id']) {
		return `newRoomChatMentionExists:${userId}:${roomId}`;
	}

	private getUnreadConversationIndexKey(userId: MiUser['id']) {
		return `newChatMessagesExists:${userId}`;
	}

	private unreadKeys(userId: string, marker: string, mention?: string) {
		const keys = [this.getUnreadConversationIndexKey(userId), marker, marker + ':tail'];
		if (mention) keys.push(mention, mention + ':tail');
		return keys;
	}

	private getRoomMentionAllCooldownKey(userId: MiUser['id'], roomId: MiChatRoom['id']) {
		return `chatRoomMentionAllCooldown:${userId}:${roomId}`;
	}

	@bindThis
	public async getChatAvailability(userId: MiUser['id']): Promise<{ read: boolean; write: boolean; }> {
		const policies = await this.roleService.getUserPolicies(userId);

		switch (policies.chatAvailability) {
			case 'available':
				return {
					read: true,
					write: true,
				};
			case 'readonly':
				return {
					read: true,
					write: false,
				};
			case 'unavailable':
				return {
					read: false,
					write: false,
				};
			default:
				throw new Error('invalid chat availability (unreachable)');
		}
	}

	/** getChatAvailabilityの糖衣。主にAPI呼び出し時に走らせて、権限的に問題ない場合はそのまま続行する */
	@bindThis
	public async checkChatAvailability(userId: MiUser['id'], permission: 'read' | 'write') {
		const policy = await this.getChatAvailability(userId);
		if (policy[permission] === false) {
			throw new Error('ROLE_PERMISSION_DENIED');
		}
	}

	// The receipt and the message commit together. ON CONFLICT waits for a concurrent
	// sender, then the next statement can read the winner on the same primary.
	private async storeMessage(message: Partial<MiChatMessage> & Pick<MiChatMessage, 'id' | 'fromUserId'>, clientMessageId?: string) {
		if (!clientMessageId && !message.replyId && !message.toRoomId) {
			return { inserted: await this.chatMessagesRepository.insertOne(message), replay: false };
		}

		let reservedKey: string | undefined;
		return await this.chatMessagesRepository.manager.transaction('READ COMMITTED', async manager => {
			if (clientMessageId) {
				const key = { fromUserId: message.fromUserId, clientMessageId };
				const result = await manager.createQueryBuilder().insert().into(MiChatMessageReceipt)
					.values({ ...key, messageId: message.id }).orIgnore().returning(['messageId']).execute();
				if (result.raw.length === 0) {
					const receipt = await manager.findOneByOrFail(MiChatMessageReceipt, key);
					const original = await manager.findOneBy(MiChatMessage, { id: receipt.messageId, fromUserId: key.fromUserId });
					if (!original || original.toUserId !== (message.toUserId ?? null) || original.toRoomId !== (message.toRoomId ?? null)
						|| original.replyId !== (message.replyId ?? null) || original.text !== message.text || original.fileId !== message.fileId) {
						throw new ChatMessageConflictError();
					}
					return { inserted: original, replay: true };
				}
			}

			if (message.toRoomId) {
				// Replays have already returned above. Limit repeated promotional links across rooms.
				const link = message.text?.match(/https?:\/\/[^\s?#]+/i)?.[0].toLowerCase();
				if (link) {
					const key = 'chat:link:' + message.fromUserId + ':' + createHash('sha256').update(link).digest('hex');
					const [count] = await this.redisClient.eval("local n=redis.call('incr',KEYS[1]); if n==1 then redis.call('expire',KEYS[1],60) end; return {n}", 1, key) as number[];
					if (count > 3) throw new Error('repeated link');
				}
				const room = await manager.getRepository(this.chatRoomsRepository.target).findOne({
					where: { id: message.toRoomId }, select: { id: true, isArchived: true, ownerId: true }, lock: { mode: 'pessimistic_read' },
				});
				if (!room || room.isArchived) throw new Error('room paused');
				if (room.ownerId !== message.fromUserId) {
					const member = await manager.getRepository(this.chatRoomMembershipsRepository.target).findOne({
						where: { roomId: room.id, userId: message.fromUserId }, lock: { mode: 'pessimistic_read' },
					});
					if (!member) throw new ChatNotAllowedError();
					if (this.isRoomSpeakMuted(member)) throw new Error('you are muted in the room');
					if (message.mentionAll && member.role !== 'admin') throw new Error('mention all is forbidden');
				}
			}
			if (message.replyId) {
				const original = await manager.findOne(MiChatMessage, {
					where: { id: message.replyId },
					lock: { mode: 'pessimistic_read' },
				});
				if (!original || !canQuoteMessage(message, original)) throw new ChatReplyUnavailableError();
				if (message.toRoomId && await this.isBlockedPair(message.fromUserId, original.fromUserId)) throw new ChatReplyUnavailableError();
			}
			await manager.insert(MiChatMessage, message);
			const inserted = await manager.findOneByOrFail(MiChatMessage, { id: message.id });
			// Reserve only after validation and receipt replay, across all server workers.
			if (message.mentionAll && message.toRoomId) {
				const key = this.getRoomMentionAllCooldownKey(message.fromUserId, message.toRoomId);
				if (!await this.redisClient.set(key, message.id, 'PX', ROOM_MENTION_ALL_COOLDOWN_MS, 'NX')) {
					throw new Error('mention all is rate limited');
				}
				reservedKey = key;
			}
			return { inserted, replay: false };
		}).catch(async (error: unknown) => {
			if (reservedKey) {
				await this.redisClient.eval("if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0", 1, reservedKey, message.id);
			}
			throw error;
		});
	}

	@bindThis
	public async createMessageToUser(fromUser: { id: MiUser['id']; host: MiUser['host']; }, toUser: MiUser, params: {
		text?: string | null;
		file?: MiDriveFile | null;
		uri?: string | null;
		clientMessageId?: string;
		replyId?: string;
	}): Promise<Packed<'ChatMessageLiteFor1on1'>> {
		if (fromUser.id === toUser.id) {
			throw new Error('yourself');
		}

		const approvals = await this.chatApprovalsRepository.createQueryBuilder('approval')
			.where(new Brackets(qb => { // 自分が相手を許可しているか
				qb.where('approval.userId = :fromUserId', { fromUserId: fromUser.id })
					.andWhere('approval.otherId = :toUserId', { toUserId: toUser.id });
			}))
			.orWhere(new Brackets(qb => { // 相手が自分を許可しているか
				qb.where('approval.userId = :toUserId', { toUserId: toUser.id })
					.andWhere('approval.otherId = :fromUserId', { fromUserId: fromUser.id });
			}))
			.take(2)
			.getMany();

		const otherApprovedMe = approvals.some(approval => approval.userId === toUser.id);
		const iApprovedOther = approvals.some(approval => approval.userId === fromUser.id);

		if (!otherApprovedMe) {
			if (toUser.chatScope === 'none') {
				throw new ChatNotAllowedError();
			} else if (toUser.chatScope === 'followers') {
				const isFollower = await this.userFollowingService.isFollowing(fromUser.id, toUser.id);
				if (!isFollower) {
					throw new ChatNotAllowedError();
				}
			} else if (toUser.chatScope === 'following') {
				const isFollowing = await this.userFollowingService.isFollowing(toUser.id, fromUser.id);
				if (!isFollowing) {
					throw new ChatNotAllowedError();
				}
			} else if (toUser.chatScope === 'mutual') {
				const isMutual = await this.userFollowingService.isMutual(fromUser.id, toUser.id);
				if (!isMutual) {
					throw new ChatNotAllowedError();
				}
			}
		}

		if (!(await this.getChatAvailability(toUser.id)).write) {
			throw new ChatNotAllowedError();
		}

		if (await this.isBlockedPair(fromUser.id, toUser.id)) {
			throw new ChatNotAllowedError();
		}

		const message = {
			id: this.idService.gen(),
			fromUserId: fromUser.id,
			toUserId: toUser.id,
			text: params.text ? params.text.trim() : null,
			replyId: params.replyId ?? null,
			fileId: params.file ? params.file.id : null,
			mentions: [],
			mentionAll: false,
			reads: [],
			uri: params.uri ?? null,
		} satisfies Partial<MiChatMessage>;

		const { inserted, replay } = await this.storeMessage(message, params.clientMessageId);
		if (replay) return await this.chatEntityService.packMessageLiteFor1on1(inserted);

		// 相手を許可しておく
		if (!iApprovedOther) {
			await this.chatApprovalsRepository.createQueryBuilder().insert().values({
				id: this.idService.gen(),
				userId: fromUser.id,
				otherId: toUser.id,
			}).orIgnore().execute();
		}

		const packedMessage = await this.chatEntityService.packMessageLiteFor1on1(inserted);

		if (this.userEntityService.isLocalUser(toUser)) {
			const keys = this.unreadKeys(toUser.id, this.getUserUnreadMarkerKey(toUser.id, fromUser.id));
			await this.redisClient.eval(recordUnread, keys.length, ...keys, `user:${fromUser.id}`, message.id);
		}

		if (this.userEntityService.isLocalUser(fromUser)) {
			// 自分のストリーム
			this.globalEventService.publishMainStream(fromUser.id, 'chatHistoryChanged');
			this.globalEventService.publishChatUserStream(fromUser.id, toUser.id, 'message', packedMessage);
		}

		if (this.userEntityService.isLocalUser(toUser)) {
			// 相手のストリーム
			this.globalEventService.publishMainStream(toUser.id, 'chatHistoryChanged');
			this.globalEventService.publishChatUserStream(toUser.id, fromUser.id, 'message', packedMessage);
		}

		// 3秒経っても既読にならなかったらイベント発行
		if (this.userEntityService.isLocalUser(toUser)) {
			setTimeout(3000, undefined, { signal: this.#shutdownController.signal }).then(async () => {
				const marker = await this.redisClient.get(this.getUserUnreadMarkerKey(toUser.id, fromUser.id));

				if (marker !== message.id || !await this.chatMessagesRepository.existsBy({ id: message.id })) return;

				if (await this.isBlockedPair(fromUser.id, toUser.id)) return;
				const packedMessageForTo = await this.chatEntityService.packMessageDetailed(inserted, toUser);
				this.globalEventService.publishMainStream(toUser.id, 'newChatMessage', packedMessageForTo);
				await this.pushNotificationService.pushNotification(toUser.id, 'newChatMessage', packedMessageForTo);
			}, () => { /* aborted, ignore it */ }).catch(() => logger.warn('Unable to check delayed chat notification'));
		}

		return packedMessage;
	}

	private async isBlockedPair(userId: string, otherId: string) {
		const [blocking, blocked] = await Promise.all([
			this.cacheService.userBlockingCache.fetch(userId),
			this.cacheService.userBlockedCache.fetch(userId),
		]);
		return blocking.has(otherId) || blocked.has(otherId);
	}

	private resolveRoomMentionIds(text: string | null | undefined, members: { userId: MiUser['id']; user?: MiUser | null }[], fromUser: { host: MiUser['host']; }) {
		if (!text) return [];

		const memberByAcct = new Map<string, MiUser['id']>();
		for (const member of members) {
			if (member.user == null) continue;
			const host = member.user.host ?? '';
			memberByAcct.set(`${member.user.username.toLowerCase()}@${host.toLowerCase()}`, member.userId);
			if (member.user.host == null) {
				memberByAcct.set(`${member.user.username.toLowerCase()}@${this.config.host.toLowerCase()}`, member.userId);
			}
		}

		const tokens = mfm.parse(text);
		const mentionIds = extractMentions(tokens)
			.map(mention => {
				const host = mention.host ?? fromUser.host ?? '';
				return memberByAcct.get(`${mention.username.toLowerCase()}@${host.toLowerCase()}`) ?? null;
			})
			.filter((id): id is MiUser['id'] => id != null);

		return [...new Set(mentionIds)];
	}

	private textMentionsAllMembers(text: string | null | undefined) {
		if (!text) return false;
		return mentionAllRegexp.test(text);
	}

	private canMentionAll(memberships: { userId: MiUser['id']; role: 'owner' | ChatRoomMembershipRole }[], userId: MiUser['id']) {
		const actor = memberships.find(member => member.userId === userId);
		return actor?.role === 'owner' || actor?.role === 'admin';
	}

	@bindThis
	public async createMessageToRoom(fromUser: { id: MiUser['id']; host: MiUser['host']; }, toRoom: MiChatRoom, params: {
		text?: string | null;
		file?: MiDriveFile | null;
		uri?: string | null;
		clientMessageId?: string;
		replyId?: string;
	}): Promise<Packed<'ChatMessageLiteForRoom'>> {
		const mentionAll = this.textMentionsAllMembers(params.text);
		const lookupMentions = !mentionAll && !!params.text?.includes('@');
		const memberships: {
			userId: MiUser['id'];
			user: MiUser | null;
			role: 'owner' | ChatRoomMembershipRole;
			isMuted: boolean;
			isSpeakMuted: boolean;
		}[] = (await this.chatRoomMembershipsRepository.find({
			where: { roomId: toRoom.id },
			select: {
				userId: true, role: true, isMuted: true, speakMutedUntil: true, speakMutedById: true,
				...(lookupMentions ? { user: { id: true, username: true, host: true } } : {}),
			},
			relations: { user: lookupMentions },
		})).map(m => ({
			userId: m.userId,
			user: m.user,
			role: m.role,
			isMuted: m.isMuted,
			isSpeakMuted: this.isRoomSpeakMuted(m),
		}));
		memberships.push({ // ownerはmembershipレコードを作らないため
			userId: toRoom.ownerId,
			user: toRoom.owner,
			role: 'owner',
			isMuted: false,
			isSpeakMuted: false,
		});

		if (!memberships.some(member => member.userId === fromUser.id)) {
			throw new ChatNotAllowedError();
		}

		if (memberships.some(member => member.userId === fromUser.id && member.isSpeakMuted)) {
			throw new Error('you are muted in the room');
		}

		const membershipsOtherThanMe = memberships.filter(member => member.userId !== fromUser.id);
		if (mentionAll && !this.canMentionAll(memberships, fromUser.id)) {
			throw new Error('mention all is forbidden');
		}
		// Shared group history stays intact. A personal mention must not bypass
		// a block; authorized whole-group announcements retain their usual scope.
		const [blocking, blocked] = await Promise.all([
			this.cacheService.userBlockingCache.fetch(fromUser.id),
			this.cacheService.userBlockedCache.fetch(fromUser.id),
		]);
		const silent = (id: string) => !mentionAll && (blocking.has(id) || blocked.has(id));
		const mentionIds = !lookupMentions ? [] : this.resolveRoomMentionIds(params.text, memberships, fromUser).filter(id => id !== fromUser.id);
		const mentionTargetIds = new Set(mentionAll ? membershipsOtherThanMe.map(member => member.userId) : mentionIds);

		const message = {
			id: this.idService.gen(),
			fromUserId: fromUser.id,
			toRoomId: toRoom.id,
			text: params.text ? params.text.trim() : null,
			replyId: params.replyId ?? null,
			fileId: params.file ? params.file.id : null,
			mentions: mentionIds,
			mentionAll,
			reads: [],
			uri: params.uri ?? null,
		} satisfies Partial<MiChatMessage>;

		const { inserted, replay } = await this.storeMessage(message, params.clientMessageId);
		if (replay) return await this.chatEntityService.packMessageLiteForRoom(inserted);

		const packedMessage = await this.chatEntityService.packMessageLiteForRoom(inserted);

		const redisPipeline = this.redisClient.pipeline();
		// Bound each Lua invocation so a large room does not monopolize Redis.
		const recipients: string[] = [];
		const regular: string[] = [];
		const mentions: string[] = [];
		const enqueue = (keys: string[], stride: number) => {
			if (!keys.length) return;
			redisPipeline.eval(recordUnread, keys.length, ...keys, `room:${toRoom.id}`, message.id, stride);
			keys.length = 0;
		};
		for (const { userId, isMuted } of membershipsOtherThanMe) {
			const mentioned = mentionTargetIds.has(userId);
			if (silent(userId) || (isMuted && !mentioned)) continue;
			recipients.push(userId);
			const keys = this.unreadKeys(userId, this.getRoomUnreadMarkerKey(userId, toRoom.id),
				mentioned ? this.getRoomMentionUnreadMarkerKey(userId, toRoom.id) : undefined);
			const batch = mentioned ? mentions : regular;
			batch.push(...keys);
			if (batch.length >= 32 * keys.length) enqueue(batch, keys.length);
		}
		enqueue(regular, 3);
		enqueue(mentions, 5);
		const recorded = await redisPipeline.exec();
		if (recorded == null || recorded.some(([error]) => error)) logger.warn('Unable to record some room unread markers');
		this.globalEventService.publishChatRoomStream(toRoom.id, 'message', packedMessage);
		// Refresh open lists on other devices without triggering a sound or changing mute state.
		for (const { userId } of memberships) {
			this.globalEventService.publishMainStream(userId, 'chatHistoryChanged');
		}

		// Keep only recipient IDs during the delay. A later message supersedes this alert.
		if (recipients.length) this.notifyRoomUnread(recipients, inserted);
		return packedMessage;
	}

	private notifyRoomUnread(recipients: string[], message: MiChatMessage) {
		setTimeout(3000, undefined, { signal: this.#shutdownController.signal }).then(async () => {
			const markers = await this.redisClient.mget(...recipients.map(id => this.getRoomUnreadMarkerKey(id, message.toRoomId!)));
			if (!markers.includes(message.id) || !await this.chatMessagesRepository.existsBy({ id: message.id })) return;

			const [packed, blocking, blocked] = await Promise.all([
				this.chatEntityService.packMessageDetailed(message),
				this.cacheService.userBlockingCache.fetch(message.fromUserId),
				this.cacheService.userBlockedCache.fetch(message.fromUserId),
			]);
			for (const [i, userId] of recipients.entries()) {
				if (markers[i] !== message.id || (!message.mentionAll && (blocking.has(userId) || blocked.has(userId)))) continue;
				this.globalEventService.publishMainStream(userId, 'newChatMessage', packed);
				this.pushNotificationService.pushNotification(userId, 'newChatMessage', packed)
					.catch(() => logger.warn('Unable to dispatch room push notification'));
			}
		}, () => { /* aborted, ignore it */ }).catch(() => logger.warn('Unable to check delayed chat notification'));
	}

	// Capture before querying the latest page, including when the last unread message was deleted.
	public async getUnreadMarker(readerId: string, type: 'user' | 'room', targetId: string) {
		return await this.redisClient.get(type === 'user'
			? this.getUserUnreadMarkerKey(readerId, targetId)
			: this.getRoomUnreadMarkerKey(readerId, targetId));
	}

	// Compare and clear atomically. A late receipt must never clear a newer message.
	private async readConversation(readerId: string, entry: string, marker: string, throughId: string, mention?: string) {
		const keys = this.unreadKeys(readerId, marker, mention);
		const remaining = await this.redisClient.eval(`
			local latest = redis.call('GET', KEYS[2])
			if not latest then return -1 end
			if latest > ARGV[2] then
				-- Retire the acknowledged prefix even when a newer message arrived.
				redis.call('ZREMRANGEBYLEX', KEYS[3], '-', '[' .. ARGV[2])
				if not KEYS[4] then return -1 end
				local mention = redis.call('GET', KEYS[4])
				if not mention then return -1 end
				if mention > ARGV[2] then
					redis.call('ZREMRANGEBYLEX', KEYS[5], '-', '[' .. ARGV[2])
					return -1
				end
				redis.call('UNLINK', KEYS[4], KEYS[5])
				return redis.call('SCARD', KEYS[1])
			end
			redis.call('UNLINK', unpack(KEYS, 2))
			redis.call('SREM', KEYS[1], ARGV[1])
			return redis.call('SCARD', KEYS[1])
		`, keys.length, ...keys, entry, throughId);
		if (typeof remaining === 'number' && remaining >= 0) {
			this.globalEventService.publishMainStream(readerId, 'chatRead', { hasUnread: remaining > 0 });
		}
	}

	@bindThis
	public async readUserChatMessage(readerId: string, senderId: string, throughId: string) {
		await this.readConversation(readerId, `user:${senderId}`, this.getUserUnreadMarkerKey(readerId, senderId), throughId);
	}

	@bindThis
	public async readRoomChatMessage(readerId: string, roomId: string, throughId: string) {
		await this.readConversation(readerId, `room:${roomId}`, this.getRoomUnreadMarkerKey(readerId, roomId), throughId,
			this.getRoomMentionUnreadMarkerKey(readerId, roomId));
	}

	@bindThis
	public async readAllChatMessages(
		readerId: MiUser['id'],
	): Promise<void> {
		const unreadEntries = await this.redisClient.smembers(this.getUnreadConversationIndexKey(readerId));

		if (unreadEntries.length === 0) return;
		// Only remove index entries whose markers are cleared in this transaction.
		const redisPipeline = this.redisClient.multi();
		for (const unreadEntry of unreadEntries) {
			const [type, targetId] = unreadEntry.split(':');
			if (type === 'user' && targetId) {
				redisPipeline.unlink(...this.unreadKeys(readerId, this.getUserUnreadMarkerKey(readerId, targetId)).slice(1));
			} else if (type === 'room' && targetId) {
				redisPipeline.unlink(...this.unreadKeys(readerId, this.getRoomUnreadMarkerKey(readerId, targetId),
					this.getRoomMentionUnreadMarkerKey(readerId, targetId)).slice(1));
			}
		}

		redisPipeline.srem(this.getUnreadConversationIndexKey(readerId), ...unreadEntries);
		await redisPipeline.exec();
		this.globalEventService.publishMainStream(readerId, 'chatRead', { hasUnread: await this.hasUnreadMessages(readerId) });
	}

	@bindThis
	public findMessageById(messageId: MiChatMessage['id']) {
		return this.chatMessagesRepository.findOneBy({ id: messageId });
	}

	@bindThis
	public findMyMessageById(userId: MiUser['id'], messageId: MiChatMessage['id']) {
		return this.chatMessagesRepository.findOneBy({ id: messageId, fromUserId: userId });
	}

	@bindThis
	public async hasPermissionToViewRoomTimeline(meId: MiUser['id'], room: MiChatRoom) {
		return this.isRoomMember(room, meId);
	}

	private async forgetDeletedMessage(message: MiChatMessage) {
		const roomId = message.toRoomId;
		const recipients: string[] = [];
		if (roomId) {
			const [room, members] = await Promise.all([
				this.chatRoomsRepository.findOneBy({ id: roomId }),
				this.chatRoomMembershipsRepository.find({ where: { roomId }, select: { userId: true } }),
			]);
			if (!room) return;
			recipients.push(room.ownerId, ...members.map(m => m.userId));
		} else if (message.toUserId) {
			recipients.push(message.toUserId);
		}

		const pipeline = this.redisClient.pipeline();
		for (const userId of recipients) {
			const keys = roomId
				? this.unreadKeys(userId, this.getRoomUnreadMarkerKey(userId, roomId), this.getRoomMentionUnreadMarkerKey(userId, roomId))
				: this.unreadKeys(userId, this.getUserUnreadMarkerKey(userId, message.fromUserId));
			pipeline.eval(forgetUnread, keys.length, ...keys, roomId ? `room:${roomId}` : `user:${message.fromUserId}`, message.id);
		}
		const results = await pipeline.exec();
		if (!results) throw new Error('redis error');
		for (const [i, userId] of recipients.entries()) {
			const remaining = results[i][1];
			if (typeof remaining === 'number') this.globalEventService.publishMainStream(userId, 'chatRead', { hasUnread: remaining > 0 });
		}
		if (!roomId) this.globalEventService.publishMainStream(message.fromUserId, 'chatHistoryChanged');
	}

	@bindThis
	public async deleteMessage(message: MiChatMessage, review?: { actor: MiUser; reason: string }) {
		if (message.type !== 'message') {
			throw new Error('cannot delete system message');
		}

		if (review && message.toRoomId) {
			const roomId = message.toRoomId;
			const removed = await this.chatMessagesRepository.manager.transaction(async manager => {
				await manager.getRepository(this.chatRoomsRepository.target).update({ id: roomId, pinnedMessageId: message.id }, { pinnedMessageId: null });
				const result = await manager.getRepository(this.chatMessagesRepository.target).delete({ id: message.id, toRoomId: roomId, type: 'message' });
				if (!result.affected) return false;
				await this.moderationLogService.log(review.actor, 'moderateChatRoom', {
					action: 'remove', roomId, reason: review.reason, messageId: message.id, userId: message.fromUserId,
				}, manager);
				return true;
			});
			if (removed) {
				this.globalEventService.publishChatRoomStream(roomId, 'deleted', message.id);
				await this.forgetDeletedMessage(message);
			}
			return removed;
		}

		await this.chatMessagesRepository.delete(message.id);

		if (message.toUserId) {
			const [fromUser, toUser] = await Promise.all([
				this.usersRepository.findOneByOrFail({ id: message.fromUserId }),
				this.usersRepository.findOneByOrFail({ id: message.toUserId }),
			]);

			if (this.userEntityService.isLocalUser(fromUser)) this.globalEventService.publishChatUserStream(message.fromUserId, message.toUserId, 'deleted', message.id);
			if (this.userEntityService.isLocalUser(toUser)) this.globalEventService.publishChatUserStream(message.toUserId, message.fromUserId, 'deleted', message.id);

			if (this.userEntityService.isLocalUser(fromUser) && this.userEntityService.isRemoteUser(toUser)) {
				//const activity = this.apRendererService.addContext(this.apRendererService.renderDelete(this.apRendererService.renderTombstone(`${this.config.url}/notes/${message.id}`), fromUser));
				//this.queueService.deliver(fromUser, activity, toUser.inbox);
			}
		} else if (message.toRoomId) {
			await this.chatRoomsRepository.update({
				id: message.toRoomId,
				pinnedMessageId: message.id,
			}, {
				pinnedMessageId: null,
			});
			this.globalEventService.publishChatRoomStream(message.toRoomId, 'deleted', message.id);
		}
		await this.forgetDeletedMessage(message);
		return true;
	}

	@bindThis
	public async userTimeline(meId: MiUser['id'], otherId: MiUser['id'], limit: number, sinceId?: MiChatMessage['id'] | null, untilId?: MiChatMessage['id'] | null, messageIds?: string[]) {
		const query = this.queryService.makePaginationQuery(this.chatMessagesRepository.createQueryBuilder('message'), sinceId, untilId)
			.andWhere(new Brackets(qb => {
				qb
					.where(new Brackets(qb => {
						qb
							.where('message.fromUserId = :meId')
							.andWhere('message.toUserId = :otherId');
					}))
					.orWhere(new Brackets(qb => {
						qb
							.where('message.fromUserId = :otherId')
							.andWhere('message.toUserId = :meId');
					}));
			}))
			.setParameter('meId', meId)
			.setParameter('otherId', otherId);

		if (messageIds) query.andWhere('message.id IN (:...messageIds)', { messageIds });
		const messages = await query.take(limit).getMany();

		return messages;
	}

	@bindThis
	public async roomTimeline(roomId: MiChatRoom['id'], limit: number, sinceId?: MiChatMessage['id'] | null, untilId?: MiChatMessage['id'] | null, messageIds?: string[]) {
		const query = this.queryService.makePaginationQuery(this.chatMessagesRepository.createQueryBuilder('message'), sinceId, untilId)
			.andWhere('message.toRoomId = :roomId', { roomId })
			.leftJoinAndSelect('message.file', 'file')
			.leftJoinAndSelect('message.fromUser', 'fromUser');

		if (messageIds) query.andWhere('message.id IN (:...messageIds)', { messageIds });
		const messages = await query.take(limit).getMany();

		return messages;
	}

	@bindThis
	public async userHistory(meId: MiUser['id'], limit: number, untilId?: string): Promise<MiChatMessage[]> {
		// Post mutes do not disable direct messages. Keep every unread conversation reachable.
		const latestPerConversation = await this.chatMessagesRepository.createQueryBuilder('message')
			.select('MAX(message.id)', 'id')
			.addSelect('CASE WHEN message."fromUserId" = :meId THEN message."toUserId" ELSE message."fromUserId" END', 'otherId')
			.where(new Brackets(qb => {
				qb
					.where('message.fromUserId = :meId')
					.orWhere('message.toUserId = :meId');
			}))
			.andWhere('message.toRoomId IS NULL')
			.setParameter('meId', meId)
			.groupBy('CASE WHEN message."fromUserId" = :meId THEN message."toUserId" ELSE message."fromUserId" END')
			// Apply the cursor after grouping so old messages cannot revive newer conversations.
			.having(untilId ? 'MAX(message.id) < :untilId' : 'TRUE', { untilId })
			.orderBy('MAX(message.id)', 'DESC')
			.limit(limit)
			.getRawMany<{ id: string; otherId: string }>();

		if (latestPerConversation.length === 0) {
			return [];
		}

		const messages = await this.chatMessagesRepository.findBy({
			id: In(latestPerConversation.map(row => row.id)),
		});

		const messageMap = new Map(messages.map(message => [message.id, message]));
		return latestPerConversation
			.map(row => messageMap.get(row.id))
			.filter((message): message is MiChatMessage => message != null);
	}

	@bindThis
	public async roomHistory(meId: MiUser['id'], limit: number, untilId?: string): Promise<MiChatMessage[]> {
		const [memberRoomIds, ownedRoomIds] = await Promise.all([
			this.chatRoomMembershipsRepository.findBy({
				userId: meId,
			}).then(xs => xs.map(x => x.roomId)),
			this.chatRoomsRepository.findBy({
				ownerId: meId,
			}).then(xs => xs.map(x => x.id)),
		]);

		const roomIds = [...new Set(memberRoomIds.concat(ownedRoomIds))];

		if (memberRoomIds.length === 0 && ownedRoomIds.length === 0) {
			return [];
		}

		const latestPerRoom = await this.chatMessagesRepository.createQueryBuilder('message')
			.select('MAX(message.id)', 'id')
			.addSelect('message."toRoomId"', 'roomId')
			.where('message.toRoomId IN (:...roomIds)', { roomIds })
			.groupBy('message."toRoomId"')
			// Apply the cursor after grouping so old messages cannot revive newer conversations.
			.having(untilId ? 'MAX(message.id) < :untilId' : 'TRUE', { untilId })
			.orderBy('MAX(message.id)', 'DESC')
			.limit(limit)
			.getRawMany<{ id: string; roomId: string }>();

		if (latestPerRoom.length === 0) {
			return [];
		}

		const messages = await this.chatMessagesRepository.findBy({
			id: In(latestPerRoom.map(row => row.id)),
		});

		const messageMap = new Map(messages.map(message => [message.id, message]));
		return latestPerRoom
			.map(row => messageMap.get(row.id))
			.filter((message): message is MiChatMessage => message != null);
	}

	@bindThis
	public async getUserReadStateMap(userId: MiUser['id'], otherIds: MiUser['id'][]) {
		const readStateMap: Record<MiUser['id'], boolean> = {};

		const redisPipeline = this.redisClient.pipeline();

		for (const otherId of otherIds) {
			redisPipeline.get(this.getUserUnreadMarkerKey(userId, otherId));
		}

		const markers = await redisPipeline.exec();
		if (markers == null) throw new Error('redis error');

		for (let i = 0; i < otherIds.length; i++) {
			const marker = markers[i][1];
			readStateMap[otherIds[i]] = marker == null;
		}

		return readStateMap;
	}

	@bindThis
	public async getRoomReadStateMap(userId: MiUser['id'], roomIds: MiChatRoom['id'][]) {
		const readStateMap: Record<MiChatRoom['id'], boolean> = {};

		const redisPipeline = this.redisClient.pipeline();

		for (const roomId of roomIds) {
			redisPipeline.get(this.getRoomUnreadMarkerKey(userId, roomId));
		}

		const markers = await redisPipeline.exec();
		if (markers == null) throw new Error('redis error');

		for (let i = 0; i < roomIds.length; i++) {
			const marker = markers[i][1];
			readStateMap[roomIds[i]] = marker == null;
		}

		return readStateMap;
	}

	@bindThis
	public async getRoomMentionStateMap(userId: MiUser['id'], roomIds: MiChatRoom['id'][]) {
		const mentionStateMap: Record<MiChatRoom['id'], { hasUnreadMention: boolean; mentionMessageId: MiChatMessage['id'] | null }> = {};

		const redisPipeline = this.redisClient.pipeline();

		for (const roomId of roomIds) {
			redisPipeline.get(this.getRoomMentionUnreadMarkerKey(userId, roomId));
		}

		const markers = await redisPipeline.exec();
		if (markers == null) throw new Error('redis error');

		for (let i = 0; i < roomIds.length; i++) {
			const marker = markers[i][1];
			mentionStateMap[roomIds[i]] = {
				hasUnreadMention: typeof marker === 'string',
				mentionMessageId: typeof marker === 'string' ? marker : null,
			};
		}

		return mentionStateMap;
	}

	@bindThis
	public async hasUnreadMessages(userId: MiUser['id']) {
		const card = await this.redisClient.scard(this.getUnreadConversationIndexKey(userId));
		return card > 0;
	}

	@bindThis
	public async getUnreadConversationCount(userId: MiUser['id']) {
		return await this.redisClient.scard(this.getUnreadConversationIndexKey(userId));
	}

	@bindThis
	public async getUnreadConversationBreakdown(userId: MiUser['id']) {
		const entries = await this.redisClient.smembers(this.getUnreadConversationIndexKey(userId));
		let unreadDirectConversations = 0;
		let unreadGroupConversations = 0;
		let unreadMentionConversations = 0;
		const roomIds: string[] = [];

		for (const entry of entries) {
			if (entry.startsWith('user:')) {
				unreadDirectConversations++;
			} else if (entry.startsWith('room:')) {
				unreadGroupConversations++;
				roomIds.push(entry.slice('room:'.length));
			}
		}

		if (roomIds.length > 0) {
			const redisPipeline = this.redisClient.pipeline();
			for (const roomId of roomIds) {
				redisPipeline.get(this.getRoomMentionUnreadMarkerKey(userId, roomId));
			}
			const markers = await redisPipeline.exec();
			if (markers == null) throw new Error('redis error');
			unreadMentionConversations = markers.filter(marker => marker[1] != null).length;
		}

		return {
			unreadDirectConversations,
			unreadGroupConversations,
			unreadMentionConversations,
			unreadConversations: unreadDirectConversations + unreadGroupConversations,
		};
	}

	@bindThis
	public async getChatSummary(userId: MiUser['id']) {
		const [invitations, myRequests, joiningRooms, ownedRooms, pendingRequests, unreadBreakdown] = await Promise.all([
			this.chatRoomInvitationsRepository.count({
				where: [
					{ userId, ignored: false, revokedAt: IsNull(), expiresAt: IsNull() },
					{ userId, ignored: false, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
				],
			}),
			this.chatRoomJoinRequestsRepository.countBy({ userId }),
			this.chatRoomMembershipsRepository.countBy({ userId }),
			this.chatRoomsRepository.countBy({ ownerId: userId }),
			this.getPendingRoomJoinRequestCount(userId),
			this.getUnreadConversationBreakdown(userId),
		]);

		return {
			invitations,
			myRequests,
			joiningRooms,
			ownedRooms,
			pendingRequests,
			unreadConversations: unreadBreakdown.unreadConversations,
			unreadDirectConversations: unreadBreakdown.unreadDirectConversations,
			unreadGroupConversations: unreadBreakdown.unreadGroupConversations,
			unreadMentionConversations: unreadBreakdown.unreadMentionConversations,
		};
	}

	@bindThis
	public async createRoom(owner: MiUser, params: Partial<{
		name: string;
		description: string;
		announcement: string;
		avatarFileId: string | null;
		memberCanInvite: boolean;
		adminPermissions: ChatRoomAdminPermission[];
		maxMembers: number;
	}>) {
		const room = {
			id: this.idService.gen(),
			name: params.name,
			description: params.description,
			announcement: params.announcement ?? '',
			ownerId: owner.id,
			joinPolicy: 'request_required',
			discoverability: 'public',
			avatarFileId: params.avatarFileId ?? null,
			memberCanInvite: params.memberCanInvite ?? false,
			adminPermissions: params.adminPermissions ?? [...chatRoomAdminPermissions],
			allowJoinRequest: true,
			maxMembers: params.maxMembers ?? DEFAULT_ROOM_MAX_MEMBERS,
		} satisfies Partial<MiChatRoom>;

		const created = await this.chatRoomsRepository.insertOne(room);

		return created;
	}

	@bindThis
	public async hasPermissionToViewRoomInfo(meId: MiUser['id'], room: MiChatRoom) {
		if (room.discoverability === 'public' || room.ownerId === meId) {
			return true;
		}

		if (await this.isRoomMember(room, meId)) {
			return true;
		}

		if (await this.findActiveRoomInvitation(room.id, meId)) {
			return true;
		}

		if (await this.roleService.isModerator({ id: meId })) {
			return true;
		}

		return false;
	}

	@bindThis
	public async hasPermissionToDeleteRoom(meId: MiUser['id'], room: MiChatRoom) {
		if (room.ownerId === meId) {
			return true;
		}

		const iAmModerator = await this.roleService.isModerator({ id: meId });
		if (iAmModerator) {
			return true;
		}

		return false;
	}

	private async endRoomMemberships(roomId: string, userIds: string[], deleted = false) {
		// Invalidate existing subscriptions before sending any further room events.
		if (deleted) {
			this.globalEventService.publishChatRoomStream(roomId, 'membershipEnded', { userId: null });
		} else {
			for (const userId of userIds) {
				this.globalEventService.publishChatRoomStream(roomId, 'membershipEnded', { userId });
			}
		}

		const transaction = this.redisClient.multi();
		for (const userId of userIds) {
			transaction.unlink(...this.unreadKeys(userId, this.getRoomUnreadMarkerKey(userId, roomId), this.getRoomMentionUnreadMarkerKey(userId, roomId)).slice(1));
			transaction.srem(this.getUnreadConversationIndexKey(userId), `room:${roomId}`);
			transaction.scard(this.getUnreadConversationIndexKey(userId));
		}
		const results = await transaction.exec();
		if (!results) throw new Error('redis error');
		for (const [index, userId] of userIds.entries()) {
			this.globalEventService.publishMainStream(userId, 'chatRoomLeft', { roomId, deleted });
			const count = results[index * 3 + 2][1];
			if (typeof count === 'number') this.globalEventService.publishMainStream(userId, 'chatRead', { hasUnread: count > 0 });
		}
	}

	@bindThis
	public async deleteRoom(room: MiChatRoom, deleter?: MiUser) {
		const memberships = await this.chatRoomMembershipsRepository.findBy({ roomId: room.id });

		const moderator = deleter && await this.roleService.isModerator(deleter);
		const deleted = await this.chatRoomsRepository.manager.transaction(async manager => {
			const result = await manager.getRepository(this.chatRoomsRepository.target).delete(
				deleter && deleter.id !== room.ownerId ? { id: room.id, isArchived: true } : { id: room.id, ownerId: room.ownerId },
			);
			if (result.affected && moderator && deleter) {
				await this.moderationLogService.log(deleter, 'deleteChatRoom', {
					roomId: room.id, room: { id: room.id, name: room.name, ownerId: room.ownerId },
				}, manager);
			}
			return !!result.affected;
		});
		if (!deleted) return false;

		// Owners have no membership row. Capture the reviewers before the cascade.
		this.signalApprovalChange(room.id, [room.ownerId, ...memberships
			.filter(m => this.hasRoomPermissionByRole(room, m.role, 'approve')).map(m => m.userId)]);
		await this.endRoomMemberships(room.id, [room.ownerId, ...memberships.map(member => member.userId)], true);
		return true;
	}

	@bindThis
	public async findMyRoomById(ownerId: MiUser['id'], roomId: MiChatRoom['id']) {
		return this.chatRoomsRepository.findOneBy({ id: roomId, ownerId: ownerId });
	}

	@bindThis
	public async findRoomById(roomId: MiChatRoom['id']) {
		return this.chatRoomsRepository.findOne({
			where: { id: roomId },
			relations: { owner: true },
		});
	}

	@bindThis
	public async isRoomMember(room: MiChatRoom, userId: MiUser['id']) {
		if (room.ownerId === userId) return true;
		const membership = await this.chatRoomMembershipsRepository.findOneBy({ roomId: room.id, userId });
		return membership != null;
	}

	@bindThis
	public async getRoomActorRole(room: MiChatRoom, userId: MiUser['id'], manager?: EntityManager): Promise<'owner' | ChatRoomMembershipRole | null> {
		if (room.ownerId === userId) return 'owner';
		const memberships = manager ? manager.getRepository(this.chatRoomMembershipsRepository.target) : this.chatRoomMembershipsRepository;
		const membership = await memberships.findOneBy({ roomId: room.id, userId });
		return membership?.role ?? null;
	}

	@bindThis
	public async isRoomAdmin(room: MiChatRoom, userId: MiUser['id']): Promise<boolean> {
		const role = await this.getRoomActorRole(room, userId);
		return role === 'owner' || role === 'admin';
	}

	private hasRoomPermissionByRole(room: MiChatRoom, role: 'owner' | ChatRoomMembershipRole | null, permission: ChatRoomAdminPermission): boolean {
		if (role === 'owner') return true;
		if (role === 'admin') return room.adminPermissions.includes(permission);
		if (role === 'member') return permission === 'invite' && room.memberCanInvite;
		return false;
	}

	@bindThis
	public async hasRoomPermission(room: MiChatRoom, userId: MiUser['id'], permission: ChatRoomAdminPermission): Promise<boolean> {
		const role = await this.getRoomActorRole(room, userId);
		return this.hasRoomPermissionByRole(room, role, permission);
	}

	@bindThis
	public async canInviteToRoom(room: MiChatRoom, userId: MiUser['id']): Promise<boolean> {
		return await this.hasRoomPermission(room, userId, 'invite');
	}

	@bindThis
	public async canManageRoomJoinRequests(room: MiChatRoom, userId: MiUser['id']) {
		return await this.hasRoomPermission(room, userId, 'approve');
	}

	// Only invalidate the reviewer's own queue. The authenticated list/count
	// endpoints resolve current permissions and never trust a streamed count.
	private signalApprovalChange(roomId: string, reviewers: string[]) {
		for (const userId of new Set(reviewers)) {
			try {
				this.globalEventService.publishMainStream(userId, 'chatApprovalChanged', { roomId });
			} catch {
				logger.warn('Unable to signal room approval change');
			}
		}
	}

	private async refreshRoomApprovals(roomId: string, permissionsChanged = false) {
		// Resolve recipients after commit. When approve is removed, invalidate
		// the former admins' views once, then stop sending them queue changes.
		try {
			const rows = await this.chatRoomsRepository.createQueryBuilder('room')
				.select('room.ownerId', 'ownerId')
				.addSelect('member.userId', 'adminId')
				.leftJoin('chat_room_membership', 'member', 'member.roomId = room.id AND member.role = :role AND (:changed OR :permission = ANY(room."adminPermissions"))',
					{ role: 'admin', changed: permissionsChanged, permission: 'approve' })
				.where('room.id = :roomId', { roomId })
				.getRawMany<{ ownerId: string; adminId: string | null }>();
			if (rows.length) this.signalApprovalChange(roomId, [rows[0].ownerId, ...rows.flatMap(r => r.adminId ? [r.adminId] : [])]);
		} catch {
			logger.warn('Unable to refresh room approval queue');
		}
	}

	@bindThis
	public async canKickRoomMembers(room: MiChatRoom, userId: MiUser['id']) {
		return await this.hasRoomPermission(room, userId, 'kick');
	}

	@bindThis
	public async canBanRoomMembers(room: MiChatRoom, userId: MiUser['id']) {
		return await this.hasRoomPermission(room, userId, 'ban');
	}

	@bindThis
	public async canMuteRoomMembers(room: MiChatRoom, userId: MiUser['id']) {
		return await this.hasRoomPermission(room, userId, 'mute');
	}

	@bindThis
	public async canManageRoomAnnouncement(room: MiChatRoom, userId: MiUser['id']) {
		return await this.hasRoomPermission(room, userId, 'announcement');
	}

	@bindThis
	public async canPinRoomMessages(room: MiChatRoom, userId: MiUser['id']) {
		return await this.hasRoomPermission(room, userId, 'pin');
	}

	@bindThis
	public async isRoomBanned(roomId: MiChatRoom['id'], userId: MiUser['id']): Promise<boolean> {
		const now = new Date();
		const activeBan = await this.chatRoomBansRepository.findOne({
			where: [
				{ roomId, userId, expiresAt: IsNull() },
				{ roomId, userId, expiresAt: MoreThan(now) },
			],
		});
		return activeBan != null;
	}

	// Leaving removes the membership, but must not reset a 24-hour staff mute.
	// Both admission paths hold the room lock used by admin/moderate-chat-room.
	private async getStaffMuteOnRejoin(manager: EntityManager, roomId: string, userId: string): Promise<Date | null> {
		const duration = 24 * 60 * 60 * 1000;
		const last = await manager.getRepository(MiModerationLog).createQueryBuilder('log')
			.select(['log.id', 'log.info'])
			.where('log.id > :since', { since: this.idService.gen(Date.now() - duration - 1000) })
			.andWhere('log.type = :type', { type: 'moderateChatRoom' })
			.andWhere("log.info ->> 'roomId' = :roomId", { roomId })
			.andWhere("log.info ->> 'userId' = :userId", { userId })
			.andWhere("log.info ->> 'action' IN ('mute', 'unmute')")
			.orderBy('log.id', 'DESC')
			.getOne();
		if (last?.info.action !== 'mute') return null;
		const until = this.idService.parse(last.id).date.getTime() + duration;
		return until > Date.now() ? new Date(until) : null;
	}

	private isRoomSpeakMuted(membership: MiChatRoomMembership | null | undefined) {
		if (membership == null) return false;
		if (membership.speakMutedUntil == null) return membership.speakMutedById != null;
		return membership.speakMutedUntil.getTime() > Date.now();
	}

	private async ensureRoomHasSpace(room: MiChatRoom) {
		const membershipsCount = await this.chatRoomMembershipsRepository.countBy({ roomId: room.id });
		const activeMembers = membershipsCount + 1;
		if (activeMembers >= room.maxMembers) {
			throw new Error('room is full');
		}
	}

	private async ensureRoomHasSpaceInManager(manager: EntityManager, room: MiChatRoom) {
		if (room.isArchived) throw new Error('room paused');
		const membershipsCount = await manager.getRepository(this.chatRoomMembershipsRepository.target).countBy({ roomId: room.id });
		const activeMembers = membershipsCount + 1;
		if (activeMembers >= room.maxMembers) {
			throw new Error('room is full');
		}
	}

	private ensureValidRoomSettingCombination(params: {
		joinPolicy: ChatRoomJoinPolicy;
		discoverability: ChatRoomDiscoverability;
	}) {
		if (params.joinPolicy === 'public' && params.discoverability === 'private') {
			throw new Error('invalid discoverability');
		}
	}

	private async findActiveRoomInvitation(roomId: MiChatRoom['id'], userId: MiUser['id']) {
		const now = new Date();
		return await this.chatRoomInvitationsRepository.findOne({
			where: [
				{ roomId, userId, ignored: false, revokedAt: IsNull(), expiresAt: IsNull() },
				{ roomId, userId, ignored: false, revokedAt: IsNull(), expiresAt: MoreThan(now) },
			],
		});
	}

	private async findActiveRoomInvitationInManager(manager: EntityManager, roomId: MiChatRoom['id'], userId: MiUser['id']) {
		const now = new Date();
		return await manager.getRepository(this.chatRoomInvitationsRepository.target).createQueryBuilder('invitation')
			.setLock('pessimistic_write')
			.where('invitation.roomId = :roomId', { roomId })
			.andWhere('invitation.userId = :userId', { userId })
			.andWhere('invitation.ignored = FALSE')
			.andWhere('invitation.revokedAt IS NULL')
			.andWhere(new Brackets((qb) => {
				qb.where('invitation.expiresAt IS NULL')
					.orWhere('invitation.expiresAt > :now', { now });
			}))
			.getOne();
	}

	private async lockRoomForMembershipMutation(manager: EntityManager, roomId: MiChatRoom['id']) {
		return await manager.getRepository(this.chatRoomsRepository.target).createQueryBuilder('room')
			.setLock('pessimistic_write')
			.where('room.id = :roomId', { roomId })
			.getOneOrFail();
	}

	private async createRoomSystemMessage(actorId: MiUser['id'], roomId: MiChatRoom['id'], systemEvent: ChatMessageSystemEvent) {
		const message = await this.chatMessagesRepository.insertOne({
			id: this.idService.gen(),
			fromUserId: actorId,
			toRoomId: roomId,
			type: 'system',
			text: null,
			fileId: null,
			mentions: [],
			mentionAll: false,
			reads: [],
			uri: null,
			reactions: [],
			systemEvent,
		});

		const packedMessage = await this.chatEntityService.packMessageLiteForRoom(message);
		this.globalEventService.publishChatRoomStream(roomId, 'message', packedMessage);

		return message;
	}

	private hasSameAdminPermissions(a: ChatRoomAdminPermission[] | undefined, b: ChatRoomAdminPermission[] | undefined): boolean {
		const aPermissions = a ?? [];
		const bPermissions = b ?? [];

		if (aPermissions.length !== bPermissions.length) {
			return false;
		}

		return aPermissions.every(permission => bPermissions.includes(permission));
	}

	private generateRoomInviteLinkCode() {
		return secureRndstr(ROOM_INVITE_LINK_CODE_LENGTH, { chars: L_CHARS });
	}

	private async createUniqueRoomInviteLinkCode() {
		for (let i = 0; i < 10; i++) {
			const code = this.generateRoomInviteLinkCode();
			const exists = await this.chatRoomInviteLinksRepository.existsBy({ code });
			if (!exists) {
				return code;
			}
		}

		throw new Error('failed to generate invite code');
	}

	private isRoomInviteLinkActive(inviteLink: MiChatRoomInviteLink) {
		if (inviteLink.revokedAt != null) return false;
		if (inviteLink.expiresAt != null && inviteLink.expiresAt.getTime() <= Date.now()) return false;
		if (inviteLink.maxUses != null && inviteLink.uses >= inviteLink.maxUses) return false;
		return true;
	}

	@bindThis
	public async createRoomInvitation(inviterId: MiUser['id'], roomId: MiChatRoom['id'], inviteeId: MiUser['id']) {
		if (inviterId === inviteeId) {
			throw new Error('yourself');
		}

		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		if (!(await this.canInviteToRoom(room, inviterId))) {
			throw new Error('forbidden');
		}

		if (await this.isRoomBanned(room.id, inviteeId)) {
			throw new Error('banned');
		}

		if (await this.isRoomMember(room, inviteeId)) {
			throw new Error('already member');
		}

		const existingInvitation = await this.findActiveRoomInvitation(roomId, inviteeId);
		if (existingInvitation) {
			throw new Error('already invited');
		}

		await this.ensureRoomHasSpace(room);

		const [blocked, blocking] = await Promise.all([
			this.userBlockingService.checkBlocked(inviteeId, inviterId),
			this.userBlockingService.checkBlocked(inviterId, inviteeId),
		]);
		if (blocked) {
			throw new Error('blocked');
		}
		if (blocking) {
			throw new Error('blocking');
		}

		const invitation = {
			id: this.idService.gen(),
			roomId: room.id,
			userId: inviteeId,
			createdById: inviterId,
			expiresAt: new Date(Date.now() + DEFAULT_INVITATION_EXPIRATION_MS),
		} satisfies Partial<MiChatRoomInvitation>;

		const created = await this.chatRoomInvitationsRepository.insertOne(invitation);
		const removed = await this.chatRoomJoinRequestsRepository.delete({ roomId, userId: inviteeId });
		if (removed.affected) await this.refreshRoomApprovals(roomId);

		this.notificationService.createNotification(inviteeId, 'chatRoomInvitationReceived', {
			invitationId: invitation.id,
		}, inviterId);

		await this.createRoomSystemMessage(inviterId, room.id, {
			type: 'invitation_created',
			targetUserId: inviteeId,
		});

		return created;
	}

	@bindThis
	public async getSentRoomInvitationsWithPagination(roomId: MiChatRoom['id'], limit: number, sinceId?: MiChatRoomInvitation['id'] | null, untilId?: MiChatRoomInvitation['id'] | null) {
		const query = this.queryService.makePaginationQuery(this.chatRoomInvitationsRepository.createQueryBuilder('invitation'), sinceId, untilId)
			.andWhere('invitation.roomId = :roomId', { roomId })
			.andWhere('invitation.revokedAt IS NULL')
			.andWhere(new Brackets((qb) => {
				qb.where('invitation.expiresAt IS NULL')
					.orWhere('invitation.expiresAt > :now', { now: new Date() });
			}));

		const invitations = await query.take(limit).getMany();

		return invitations;
	}

	@bindThis
	public async getOwnedRoomsWithPagination(ownerId: MiUser['id'], limit: number, sinceId?: MiChatRoom['id'] | null, untilId?: MiChatRoom['id'] | null) {
		const query = this.queryService.makePaginationQuery(this.chatRoomsRepository.createQueryBuilder('room'), sinceId, untilId)
			.andWhere('room.ownerId = :ownerId', { ownerId });

		const rooms = await query.take(limit).getMany();

		return rooms;
	}

	@bindThis
	public async getDiscoverableRoomsWithPagination(meId: MiUser['id'], limit: number, searchQuery?: string | null, sinceId?: MiChatRoom['id'] | null, untilId?: MiChatRoom['id'] | null, options: {
		excludeJoined?: boolean;
		suggested?: boolean;
		topics?: string[];
	} = {}) {
		const query = this.queryService.makePaginationQuery(this.chatRoomsRepository.createQueryBuilder('room'), sinceId, untilId)
			.innerJoinAndSelect('room.owner', 'user')
			.andWhere('user.isSuspended = FALSE')
			.andWhere('room.ownerId != :meId', { meId })
			.andWhere('room.isArchived = FALSE')
			.andWhere('room.discoverability = :discoverability', { discoverability: 'public' });

		this.queryService.generateBlockQueryForUsers(query, { id: meId });
		query.andWhere('NOT EXISTS (SELECT 1 FROM chat_room_ban b WHERE b."roomId" = room.id AND b."userId" = :meId AND (b."expiresAt" IS NULL OR b."expiresAt" > NOW()))');
		if (options.excludeJoined || options.suggested) {
			query.andWhere('NOT EXISTS (SELECT 1 FROM chat_room_membership m WHERE m."roomId" = room.id AND m."userId" = :meId)');
		}
		const normalizedQuery = searchQuery?.trim();
		if (normalizedQuery) {
			query.andWhere(new Brackets((qb) => {
				qb.where('room.name ILIKE :search')
					.orWhere('room.description ILIKE :search');
			}), {
				search: `%${sqlLikeEscape(normalizedQuery)}%`,
			});
		}

		// Suggestions are a small, non-paginated shelf. Keep the directory on stable ID cursors.
		if (options.suggested) {
			query.andWhere('room.allowJoinRequest = TRUE').andWhere('room.joinPolicy != :closed', { closed: 'invite_only' })
				.andWhere('NOT EXISTS (SELECT 1 FROM chat_room_join_request r WHERE r."roomId" = room.id AND r."userId" = :meId)')
				.andWhere('(SELECT COUNT(*) FROM chat_room_membership m WHERE m."roomId" = room.id) + 1 < room."maxMembers"');
			const topics = options.topics?.map(t => t.trim()).filter(Boolean) ?? [];
			query.orderBy();
			if (topics.length) {
				query.addSelect(`EXISTS (SELECT 1 FROM unnest(CAST(:topics AS text[])) AS topic(tag) WHERE strpos(lower(room.name || ' ' || room.description), lower(topic.tag)) > 0)`, 'topic_match')
					.setParameter('topics', topics).addOrderBy('topic_match', 'DESC');
			}
			// Count participants rather than posts so one prolific account cannot dominate.
			query.addSelect(`(SELECT COUNT(DISTINCT m."fromUserId") FROM chat_message m WHERE m."toRoomId" = room.id AND m.type = 'message' AND m.id > :recent)`, 'participants')
				.setParameter('recent', this.idService.gen(Date.now() - 7 * 86400000))
				.addOrderBy('participants', 'DESC').addOrderBy('room.id', 'DESC');
			return query.limit(Math.min(limit, 6)).getMany();
		}

		return await query.take(limit).getMany();
	}

	@bindThis
	public async getReceivedRoomInvitationsWithPagination(userId: MiUser['id'], limit: number, sinceId?: MiChatRoomInvitation['id'] | null, untilId?: MiChatRoomInvitation['id'] | null) {
		const query = this.queryService.makePaginationQuery(this.chatRoomInvitationsRepository.createQueryBuilder('invitation'), sinceId, untilId)
			.andWhere('invitation.userId = :userId', { userId })
			.andWhere('invitation.ignored = FALSE')
			.andWhere('invitation.revokedAt IS NULL')
			.andWhere(new Brackets((qb) => {
				qb.where('invitation.expiresAt IS NULL')
					.orWhere('invitation.expiresAt > :now', { now: new Date() });
			}));

		const invitations = await query.take(limit).getMany();

		return invitations;
	}

	@bindThis
	public async getRoomInvitationsWithPagination(actorId: MiUser['id'], roomId: MiChatRoom['id'], limit: number, sinceId?: MiChatRoomInvitation['id'] | null, untilId?: MiChatRoomInvitation['id'] | null) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		const actorRole = await this.getRoomActorRole(room, actorId);
		if (!(await this.canInviteToRoom(room, actorId))) {
			throw new Error('forbidden');
		}

		const query = this.queryService.makePaginationQuery(this.chatRoomInvitationsRepository.createQueryBuilder('invitation'), sinceId, untilId)
			.andWhere('invitation.roomId = :roomId', { roomId })
			.andWhere('invitation.revokedAt IS NULL')
			.andWhere(new Brackets((qb) => {
				qb.where('invitation.expiresAt IS NULL')
					.orWhere('invitation.expiresAt > :now', { now: new Date() });
			}));

		if (actorRole !== 'owner' && actorRole !== 'admin') {
			query.andWhere('invitation.createdById = :actorId', { actorId });
		}

		return await query.take(limit).getMany();
	}

	@bindThis
	public async createRoomJoinRequest(requesterId: MiUser['id'], roomId: MiChatRoom['id'], message?: string | null) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });

		if (room.ownerId === requesterId) {
			throw new Error('yourself');
		}

		if (await this.isRoomBanned(room.id, requesterId)) {
			throw new Error('banned');
		}

		if (room.isArchived || !room.allowJoinRequest || room.joinPolicy === 'invite_only') {
			throw new Error('request disabled');
		}

		if (await this.isRoomMember(room, requesterId)) {
			throw new Error('already member');
		}

		const existingInvitation = await this.findActiveRoomInvitation(roomId, requesterId);
		if (existingInvitation) {
			throw new Error('already invited');
		}

		const existingRequest = await this.chatRoomJoinRequestsRepository.findOneBy({ roomId, userId: requesterId });
		if (existingRequest) {
			throw new Error('already requested');
		}

		const request = {
			id: this.idService.gen(),
			roomId: room.id,
			userId: requesterId,
			message: message?.trim() || null,
		} satisfies Partial<MiChatRoomJoinRequest>;

		try {
			const created = await this.chatRoomJoinRequestsRepository.insertOne(request);
			await this.refreshRoomApprovals(roomId);
			return created;
		} catch (err) {
			if (err instanceof QueryFailedError && err.driverError.code === '23505') throw new Error('already requested');
			throw err;
		}
	}

	@bindThis
	public async cancelRoomJoinRequest(userId: MiUser['id'], roomId: MiChatRoom['id']) {
		const request = await this.chatRoomJoinRequestsRepository.findOneByOrFail({ roomId, userId });
		const removed = await this.chatRoomJoinRequestsRepository.delete(request.id);
		if (removed.affected) await this.refreshRoomApprovals(roomId);
	}

	@bindThis
	public async getRoomJoinRequestsWithPagination(roomId: MiChatRoom['id'], limit: number, sinceId?: MiChatRoomJoinRequest['id'] | null, untilId?: MiChatRoomJoinRequest['id'] | null) {
		const query = this.queryService.makePaginationQuery(this.chatRoomJoinRequestsRepository.createQueryBuilder('request'), sinceId, untilId)
			.andWhere('request.roomId = :roomId', { roomId });

		const requests = await query.take(limit).getMany();

		return requests;
	}

	@bindThis
	public async getMyRoomJoinRequestsWithPagination(userId: MiUser['id'], limit: number, sinceId?: MiChatRoomJoinRequest['id'] | null, untilId?: MiChatRoomJoinRequest['id'] | null) {
		const query = this.queryService.makePaginationQuery(this.chatRoomJoinRequestsRepository.createQueryBuilder('request'), sinceId, untilId)
			.andWhere('request.userId = :userId', { userId });

		const requests = await query.take(limit).getMany();

		return requests;
	}

	@bindThis
	public async getPendingRoomJoinRequestCount(actorId: MiUser['id'], roomId?: MiChatRoom['id']) {
		const qb = this.chatRoomJoinRequestsRepository.createQueryBuilder('request')
			.innerJoin('chat_room', 'room', 'room.id = request.roomId')
			.leftJoin('chat_room_membership', 'membership', 'membership.roomId = room.id AND membership.userId = :actorId', { actorId })
			.where(new Brackets((inner) => {
				inner.where('room.ownerId = :actorId')
					.orWhere(new Brackets((admin) => {
						admin.where('membership.role = :adminRole', { adminRole: 'admin' })
							.andWhere(':approvePermission = ANY(room."adminPermissions")', { approvePermission: 'approve' });
					}));
			}));

		if (roomId) {
			qb.andWhere('request.roomId = :roomId', { roomId });
		}

		return await qb.getCount();
	}

	@bindThis
	public async approveRoomJoinRequest(actorId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id'], requestId?: string) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		if (!(await this.canManageRoomJoinRequests(room, actorId))) {
			throw new Error('forbidden');
		}

		const membership = await this.chatRoomsRepository.manager.transaction(async (manager) => {
			const managedRoom = await this.lockRoomForMembershipMutation(manager, roomId);
			const request = await manager.getRepository(this.chatRoomJoinRequestsRepository.target).findOneOrFail({
				where: { roomId, userId, ...(requestId ? { id: requestId } : {}) }, lock: { mode: 'pessimistic_write' },
			});

			if (await this.isRoomBanned(room.id, userId)) {
				throw new Error('banned');
			}

			await this.ensureRoomHasSpaceInManager(manager, managedRoom);

			const createdMembership = await manager.getRepository(this.chatRoomMembershipsRepository.target).insert({
				id: this.idService.gen(),
				roomId,
				userId,
				role: 'member',
				speakMutedUntil: await this.getStaffMuteOnRejoin(manager, roomId, userId),
			}).then(result => manager.getRepository(this.chatRoomMembershipsRepository.target).findOneByOrFail(result.identifiers[0]));

			await manager.getRepository(this.chatRoomJoinRequestsRepository.target).delete(request.id);
			await manager.getRepository(this.chatRoomInvitationsRepository.target).delete({ roomId, userId });

			return createdMembership;
		});

		await this.refreshRoomApprovals(roomId);
		this.globalEventService.publishMainStream(userId, 'chatJoinRequestResolved', { roomId, accepted: true });
		await this.createRoomSystemMessage(actorId, roomId, {
			type: 'join_request_accepted',
			targetUserId: userId,
		});

		return membership;
	}

	@bindThis
	public async rejectRoomJoinRequest(actorId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id'], requestId?: string) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		if (!(await this.canManageRoomJoinRequests(room, actorId))) {
			throw new Error('forbidden');
		}

		const criteria = { roomId, userId, ...(requestId ? { id: requestId } : {}) };
		const deleted = await this.chatRoomJoinRequestsRepository.delete(criteria);
		if (!deleted.affected) throw new EntityNotFoundError(this.chatRoomJoinRequestsRepository.target, criteria);
		await this.refreshRoomApprovals(roomId);
		this.globalEventService.publishMainStream(userId, 'chatJoinRequestResolved', { roomId, accepted: false });
	}

	@bindThis
	public async joinToRoom(userId: MiUser['id'], roomId: MiChatRoom['id']) {
		const removed = await this.chatRoomsRepository.manager.transaction(async (manager) => {
			const managedRoom = await this.lockRoomForMembershipMutation(manager, roomId);

			if (await this.isRoomBanned(managedRoom.id, userId)) {
				throw new Error('banned');
			}

			if (managedRoom.ownerId === userId || await manager.getRepository(this.chatRoomMembershipsRepository.target).existsBy({ roomId, userId })) {
				throw new Error('already member');
			}

			const invitation = await this.findActiveRoomInvitationInManager(manager, roomId, userId);
			if (invitation == null) {
				throw new Error('not invited');
			}

			await this.ensureRoomHasSpaceInManager(manager, managedRoom);

			await manager.getRepository(this.chatRoomMembershipsRepository.target).insert({
				id: this.idService.gen(),
				roomId,
				userId,
				role: 'member',
				speakMutedUntil: await this.getStaffMuteOnRejoin(manager, roomId, userId),
			});

			await manager.getRepository(this.chatRoomInvitationsRepository.target).delete(invitation.id);
			return await manager.getRepository(this.chatRoomJoinRequestsRepository.target).delete({ roomId, userId });
		});

		if (removed.affected) await this.refreshRoomApprovals(roomId);
		await this.createRoomSystemMessage(userId, roomId, {
			type: 'member_joined',
		});
	}

	@bindThis
	public async createRoomInviteLink(actorId: MiUser['id'], roomId: MiChatRoom['id'], params?: {
		expiresAt?: Date | null;
		maxUses?: number | null;
	}) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		if (!(await this.canInviteToRoom(room, actorId))) {
			throw new Error('forbidden');
		}

		const inviteLink = {
			id: this.idService.gen(),
			code: await this.createUniqueRoomInviteLinkCode(),
			roomId: room.id,
			createdById: actorId,
			expiresAt: params?.expiresAt ?? null,
			maxUses: params?.maxUses ?? null,
		} satisfies Partial<MiChatRoomInviteLink>;

		const created = await this.chatRoomInviteLinksRepository.insertOne(inviteLink);
		await this.createRoomSystemMessage(actorId, room.id, {
			type: 'invitation_created',
		});
		return created;
	}

	@bindThis
	public async getRoomInviteLinksWithPagination(actorId: MiUser['id'], roomId: MiChatRoom['id'], limit: number, sinceId?: MiChatRoomInviteLink['id'] | null, untilId?: MiChatRoomInviteLink['id'] | null) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		const actorRole = await this.getRoomActorRole(room, actorId);
		if (!(await this.canInviteToRoom(room, actorId))) {
			throw new Error('forbidden');
		}

		const query = this.queryService.makePaginationQuery(this.chatRoomInviteLinksRepository.createQueryBuilder('inviteLink'), sinceId, untilId)
			.andWhere('inviteLink.roomId = :roomId', { roomId });

		if (actorRole !== 'owner' && actorRole !== 'admin') {
			query.andWhere('inviteLink.createdById = :actorId', { actorId });
		}

		return await query.take(limit).getMany();
	}

	@bindThis
	public async revokeRoomInviteLink(actorId: MiUser['id'], inviteLinkId: MiChatRoomInviteLink['id']) {
		const inviteLink = await this.chatRoomInviteLinksRepository.findOneByOrFail({ id: inviteLinkId });
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: inviteLink.roomId });
		const actorRole = await this.getRoomActorRole(room, actorId);
		if (actorRole == null) {
			throw new Error('forbidden');
		}

		if (!this.hasRoomPermissionByRole(room, actorRole, 'invite')) {
			throw new Error('forbidden');
		}

		if (actorRole !== 'owner' && actorRole !== 'admin' && inviteLink.createdById !== actorId) {
			throw new Error('forbidden');
		}

		await this.chatRoomInviteLinksRepository.update(inviteLink.id, {
			revokedAt: new Date(),
		});
	}

	@bindThis
	public async useRoomInviteLink(userId: MiUser['id'], code: string, roomId?: MiChatRoom['id']) {
		const inviteLink = await this.chatRoomInviteLinksRepository.findOneByOrFail({ code });
		if (!this.isRoomInviteLinkActive(inviteLink)) {
			throw new Error('invalid invite link');
		}
		if (roomId != null && inviteLink.roomId !== roomId) {
			throw new Error('invalid invite link');
		}

		const room = await this.chatRoomsRepository.findOneByOrFail({ id: inviteLink.roomId });

		await this.chatRoomsRepository.manager.transaction(async (manager) => {
			const managedInviteLink = await manager.getRepository(this.chatRoomInviteLinksRepository.target).createQueryBuilder('inviteLink')
				.setLock('pessimistic_write')
				.where('inviteLink.id = :id', { id: inviteLink.id })
				.getOneOrFail();
			if (!this.isRoomInviteLinkActive(managedInviteLink)) {
				throw new Error('invalid invite link');
			}

			const managedRoom = await this.lockRoomForMembershipMutation(manager, managedInviteLink.roomId);

			if (await this.isRoomBanned(managedRoom.id, userId)) {
				throw new Error('banned');
			}

			if (managedRoom.ownerId === userId || await manager.getRepository(this.chatRoomMembershipsRepository.target).existsBy({ roomId: managedRoom.id, userId })) {
				throw new Error('already member');
			}

			// A shared link is a preview, never proof of approval.
			if (managedRoom.isArchived || managedRoom.discoverability !== 'public') throw new Error('invalid invite link');
			await manager.getRepository(this.chatRoomInviteLinksRepository.target).increment({ id: managedInviteLink.id }, 'uses', 1);
		});

		return room;
	}

	@bindThis
	public async ignoreRoomInvitation(userId: MiUser['id'], roomId: MiChatRoom['id']) {
		const invitation = await this.chatRoomInvitationsRepository.findOneByOrFail({ roomId, userId });
		await this.chatRoomInvitationsRepository.update(invitation.id, { ignored: true });
	}

	@bindThis
	public async leaveRoom(userId: MiUser['id'], roomId: MiChatRoom['id']) {
		const wasReviewer = await this.chatRoomsRepository.manager.transaction(async manager => {
			const room = await this.lockRoomForMembershipMutation(manager, roomId);
			const memberships = manager.getRepository(this.chatRoomMembershipsRepository.target);
			const membership = await memberships.findOneByOrFail({ roomId, userId });
			await memberships.delete(membership.id);
			return this.hasRoomPermissionByRole(room, membership.role, 'approve');
		});

		if (wasReviewer) this.signalApprovalChange(roomId, [userId]);
		await this.endRoomMemberships(roomId, [userId]);

		await this.createRoomSystemMessage(userId, roomId, {
			type: 'member_left',
		});
	}

	@bindThis
	public async muteRoom(userId: MiUser['id'], roomId: MiChatRoom['id'], mute: boolean) {
		const result = await this.chatRoomMembershipsRepository.update({ roomId, userId }, { isMuted: mute });
		if (result.affected) this.globalEventService.publishMainStream(userId, 'chatRoomMuteChanged', { roomId, isMuted: mute });
		return !!result.affected;
	}

	@bindThis
	public async updateRoom(room: MiChatRoom, params: {
		name?: string;
		description?: string;
		announcement?: string;
		joinPolicy?: ChatRoomJoinPolicy;
		discoverability?: ChatRoomDiscoverability;
		avatarFileId?: string | null;
		memberCanInvite?: boolean;
		adminPermissions?: ChatRoomAdminPermission[];
		allowJoinRequest?: boolean;
		maxMembers?: number;
	}, actorId?: MiUser['id']): Promise<MiChatRoom> {
		this.ensureValidRoomSettingCombination({
			joinPolicy: params.joinPolicy ?? room.joinPolicy,
			discoverability: params.discoverability ?? room.discoverability,
		});

		// Normalize legacy groups only when their owner explicitly lists them.
		const updated = await this.chatRoomsRepository.createQueryBuilder().update()
			.set(params.discoverability === 'public' ? { ...params, joinPolicy: 'request_required', allowJoinRequest: true } : params)
			.where('id = :id', { id: room.id })
			.returning('*')
			.execute()
			.then((response) => {
				return response.raw[0];
			});

		if (params.adminPermissions != null && room.adminPermissions.includes('approve') !== params.adminPermissions.includes('approve')) {
			await this.refreshRoomApprovals(room.id, true);
		}
		if (actorId != null && params.adminPermissions != null && !this.hasSameAdminPermissions(room.adminPermissions, params.adminPermissions)) {
			await this.createRoomSystemMessage(actorId, room.id, {
				type: 'admin_permissions_updated',
				permissions: updated.adminPermissions,
			});
		}

		return updated;
	}

	@bindThis
	public async updateRoomAnnouncement(actorId: MiUser['id'], roomId: MiChatRoom['id'], announcement: string) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		if (!(await this.canManageRoomAnnouncement(room, actorId))) {
			throw new Error('forbidden');
		}

		const updated = await this.chatRoomsRepository.createQueryBuilder().update()
			.set({ announcement })
			.where('id = :id', { id: roomId })
			.returning('*')
			.execute()
			.then((response) => response.raw[0]);

		await this.createRoomSystemMessage(actorId, roomId, {
			type: 'announcement_updated',
		});

		return updated;
	}

	@bindThis
	public async pinRoomMessage(actorId: MiUser['id'], roomId: MiChatRoom['id'], messageId: MiChatMessage['id'] | null) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		if (!(await this.canPinRoomMessages(room, actorId))) {
			throw new Error('forbidden');
		}

		if (messageId != null) {
			const message = await this.chatMessagesRepository.findOneByOrFail({ id: messageId });
			if (message.toRoomId !== roomId || message.type !== 'message') {
				throw new Error('invalid message');
			}
		}

		const updated = await this.chatRoomsRepository.createQueryBuilder().update()
			.set({ pinnedMessageId: messageId })
			.where('id = :id', { id: roomId })
			.returning('*')
			.execute()
			.then((response) => response.raw[0]);

		await this.createRoomSystemMessage(actorId, roomId, {
			type: messageId == null ? 'message_unpinned' : 'message_pinned',
			messageId,
		});

		return updated;
	}

	@bindThis
	public async getRoomMembershipsWithPagination(roomId: MiChatRoom['id'], limit: number, sinceId?: MiChatRoomMembership['id'] | null, untilId?: MiChatRoomMembership['id'] | null) {
		const query = this.queryService.makePaginationQuery(this.chatRoomMembershipsRepository.createQueryBuilder('membership'), sinceId, untilId)
			.andWhere('membership.roomId = :roomId', { roomId });

		const memberships = await query.take(limit).getMany();

		return memberships;
	}

	@bindThis
	public async searchRoomMentionableUsers(room: MiChatRoom, query: string | null | undefined, limit: number) {
		const memberships = await this.chatRoomMembershipsRepository.find({
			where: { roomId: room.id },
			relations: { user: true },
		});
		const users = [
			room.owner,
			...memberships.map(membership => membership.user),
		].filter((user): user is MiUser => user != null);

		const normalizedQuery = query?.trim().toLowerCase() ?? '';
		const filtered = normalizedQuery === '' ? users : users.filter(user => {
			const acct = user.host == null ? user.username : `${user.username}@${user.host}`;
			return user.username.toLowerCase().includes(normalizedQuery) ||
				acct.toLowerCase().includes(normalizedQuery) ||
				(user.name?.toLowerCase().includes(normalizedQuery) ?? false);
		});

		return filtered.slice(0, limit);
	}

	@bindThis
	public async revokeRoomInvitation(actorId: MiUser['id'], invitationId: MiChatRoomInvitation['id']) {
		const invitation = await this.chatRoomInvitationsRepository.findOneByOrFail({ id: invitationId });
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: invitation.roomId });
		const actorRole = await this.getRoomActorRole(room, actorId);
		if (actorRole == null) {
			throw new Error('forbidden');
		}
		if (!this.hasRoomPermissionByRole(room, actorRole, 'invite')) {
			throw new Error('forbidden');
		}
		if (actorRole !== 'owner' && actorRole !== 'admin' && invitation.createdById !== actorId) {
			throw new Error('forbidden');
		}

		if (invitation.revokedAt != null) {
			throw new Error('already revoked');
		}

		await this.chatRoomInvitationsRepository.update(invitation.id, { revokedAt: new Date() });
	}

	@bindThis
	public async kickRoomMember(actorId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id']) {
		const wasReviewer = await this.chatRoomsRepository.manager.transaction(async manager => {
			const room = await this.lockRoomForMembershipMutation(manager, roomId);
			const actorRole = await this.getRoomActorRole(room, actorId, manager);
			if (!this.hasRoomPermissionByRole(room, actorRole, 'kick')) throw new Error('forbidden');
			if (room.ownerId === userId) throw new Error('cannot kick owner');
			const memberships = manager.getRepository(this.chatRoomMembershipsRepository.target);
			const targetMembership = await memberships.findOneByOrFail({ roomId, userId });
			if (actorRole === 'admin' && targetMembership.role === 'admin') throw new Error('forbidden');
			await memberships.delete(targetMembership.id);
			return this.hasRoomPermissionByRole(room, targetMembership.role, 'approve');
		});

		if (wasReviewer) this.signalApprovalChange(roomId, [userId]);
		await this.endRoomMemberships(roomId, [userId]);

		await this.createRoomSystemMessage(actorId, roomId, {
			type: 'member_kicked',
			targetUserId: userId,
		});
	}

	@bindThis
	public async banRoomMember(actorId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id'], reason?: string | null, expiresAt?: Date | null) {
		if (expiresAt != null && expiresAt.getTime() <= Date.now()) {
			throw new Error('invalid expires at');
		}

		const { wasReviewer, removed } = await this.chatRoomsRepository.manager.transaction(async (manager) => {
			const room = await this.lockRoomForMembershipMutation(manager, roomId);
			const actorRole = await this.getRoomActorRole(room, actorId, manager);
			if (!this.hasRoomPermissionByRole(room, actorRole, 'ban')) throw new Error('forbidden');
			if (room.ownerId === userId) throw new Error('cannot ban owner');
			const targetMembership = await manager.getRepository(this.chatRoomMembershipsRepository.target).findOneBy({ roomId, userId });
			if (actorRole === 'admin' && targetMembership?.role === 'admin') throw new Error('forbidden');
			await manager.getRepository(this.chatRoomBansRepository.target).upsert({
				id: this.idService.gen(),
				roomId,
				userId,
				createdById: actorId,
				reason: reason?.trim() || null,
				expiresAt: expiresAt ?? null,
			}, ['roomId', 'userId']);
			await manager.getRepository(this.chatRoomMembershipsRepository.target).delete({ roomId, userId });
			await manager.getRepository(this.chatRoomInvitationsRepository.target).delete({ roomId, userId });
			const requests = await manager.getRepository(this.chatRoomJoinRequestsRepository.target).delete({ roomId, userId });
			return { wasReviewer: this.hasRoomPermissionByRole(room, targetMembership?.role ?? null, 'approve'), removed: requests.affected };
		});

		if (wasReviewer) this.signalApprovalChange(roomId, [userId]);
		if (removed) await this.refreshRoomApprovals(roomId);
		await this.endRoomMemberships(roomId, [userId]);

		await this.createRoomSystemMessage(actorId, roomId, {
			type: 'member_banned',
			targetUserId: userId,
			reason: reason?.trim() || null,
			expiresAt: expiresAt ?? null,
		});
	}

	@bindThis
	public async getRoomBansWithPagination(actorId: MiUser['id'], roomId: MiChatRoom['id'], limit: number, sinceId?: MiChatRoomBan['id'] | null, untilId?: MiChatRoomBan['id'] | null) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		if (!(await this.canBanRoomMembers(room, actorId))) {
			throw new Error('forbidden');
		}

		const query = this.queryService.makePaginationQuery(this.chatRoomBansRepository.createQueryBuilder('ban'), sinceId, untilId)
			.andWhere('ban.roomId = :roomId', { roomId });

		return await query.take(limit).getMany();
	}

	@bindThis
	public async unbanRoomMember(actorId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id']) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		if (!(await this.canBanRoomMembers(room, actorId))) {
			throw new Error('forbidden');
		}
		await this.chatRoomBansRepository.delete({ roomId, userId });

		await this.createRoomSystemMessage(actorId, roomId, {
			type: 'member_unbanned',
			targetUserId: userId,
		});
	}

	@bindThis
	public async muteRoomMember(actorId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id'], expiresAt?: Date | null, reason?: string | null) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		const actorRole = await this.getRoomActorRole(room, actorId);
		if (!this.hasRoomPermissionByRole(room, actorRole, 'mute')) {
			throw new Error('forbidden');
		}
		if (expiresAt != null && expiresAt.getTime() <= Date.now()) {
			throw new Error('invalid expires at');
		}
		if (room.ownerId === userId) {
			throw new Error('cannot mute owner');
		}

		const targetMembership = await this.chatRoomMembershipsRepository.findOneByOrFail({ roomId, userId });
		if (actorRole === 'admin' && targetMembership.role === 'admin') {
			throw new Error('forbidden');
		}

		// A deadline without a group actor denotes a site restriction. Only staff can lift it.
		const result = await this.chatRoomMembershipsRepository.createQueryBuilder().update().set({
			speakMutedById: actorId,
			speakMutedUntil: expiresAt ?? null,
			speakMuteReason: reason?.trim() || null,
		}).where('id = :id', { id: targetMembership.id })
			.andWhere('("speakMutedById" IS NOT NULL OR "speakMutedUntil" IS NULL OR "speakMutedUntil" <= NOW())').execute();
		if (!result.affected) throw new Error('forbidden');

		await this.createRoomSystemMessage(actorId, roomId, {
			type: 'member_muted',
			targetUserId: userId,
			expiresAt: expiresAt ?? null,
			reason: reason?.trim() || null,
		});
	}

	@bindThis
	public async unmuteRoomMember(actorId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id']) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
		const actorRole = await this.getRoomActorRole(room, actorId);
		if (!this.hasRoomPermissionByRole(room, actorRole, 'mute')) {
			throw new Error('forbidden');
		}

		const targetMembership = await this.chatRoomMembershipsRepository.findOneByOrFail({ roomId, userId });
		if (actorRole === 'admin' && targetMembership.role === 'admin') {
			throw new Error('forbidden');
		}
		// A deadline without a group actor denotes a site restriction. Only staff can lift it.
		const result = await this.chatRoomMembershipsRepository.createQueryBuilder().update().set({
			speakMutedById: null,
			speakMutedUntil: null,
			speakMuteReason: null,
		}).where('id = :id', { id: targetMembership.id })
			.andWhere('("speakMutedById" IS NOT NULL OR "speakMutedUntil" IS NULL OR "speakMutedUntil" <= NOW())').execute();
		if (!result.affected) throw new Error('forbidden');

		await this.createRoomSystemMessage(actorId, roomId, {
			type: 'member_unmuted',
			targetUserId: userId,
		});
	}

	@bindThis
	public async addRoomAdmin(ownerId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id']) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId, ownerId });
		if (room.ownerId === userId) return;
		const targetMembership = await this.chatRoomMembershipsRepository.findOneByOrFail({ roomId, userId });
		await this.chatRoomMembershipsRepository.update(targetMembership.id, { role: 'admin' });
		if (targetMembership.role !== 'admin' && room.adminPermissions.includes('approve')) this.signalApprovalChange(roomId, [userId]);

		await this.createRoomSystemMessage(ownerId, roomId, {
			type: 'member_promoted',
			targetUserId: userId,
		});
	}

	@bindThis
	public async removeRoomAdmin(ownerId: MiUser['id'], roomId: MiChatRoom['id'], userId: MiUser['id']) {
		const room = await this.chatRoomsRepository.findOneByOrFail({ id: roomId, ownerId });
		const targetMembership = await this.chatRoomMembershipsRepository.findOneByOrFail({ roomId, userId });
		await this.chatRoomMembershipsRepository.update(targetMembership.id, { role: 'member' });
		if (this.hasRoomPermissionByRole(room, targetMembership.role, 'approve')) this.signalApprovalChange(roomId, [userId]);

		await this.createRoomSystemMessage(ownerId, roomId, {
			type: 'member_demoted',
			targetUserId: userId,
		});
	}

	@bindThis
	public async transferRoomOwner(ownerId: MiUser['id'], roomId: MiChatRoom['id'], newOwnerId: MiUser['id']) {
		await this.chatRoomsRepository.manager.transaction(async (manager) => {
			const room = await this.lockRoomForMembershipMutation(manager, roomId);
			if (room.ownerId !== ownerId) throw new Error('forbidden');
			if (newOwnerId === ownerId) return;
			const newOwnerMembership = await manager.getRepository(this.chatRoomMembershipsRepository.target)
				.findOneByOrFail({ roomId, userId: newOwnerId });
			if (newOwnerMembership.speakMutedById == null && this.isRoomSpeakMuted(newOwnerMembership)) throw new Error('forbidden');
			await manager.getRepository(this.chatRoomMembershipsRepository.target).delete(newOwnerMembership.id);

			const oldOwnerMembership = await manager.getRepository(this.chatRoomMembershipsRepository.target).findOneBy({ roomId, userId: ownerId });
			if (!oldOwnerMembership) {
				await manager.getRepository(this.chatRoomMembershipsRepository.target).insert({
					id: this.idService.gen(),
					roomId,
					userId: ownerId,
					role: 'admin',
				});
			} else {
				await manager.getRepository(this.chatRoomMembershipsRepository.target).update(oldOwnerMembership.id, { role: 'admin' });
			}

			await manager.getRepository(this.chatRoomsRepository.target).update(room.id, { ownerId: newOwnerId });
		});
		if (newOwnerId === ownerId) return await this.chatRoomsRepository.findOneByOrFail({ id: roomId });

		this.signalApprovalChange(roomId, [ownerId, newOwnerId]);
		await this.createRoomSystemMessage(ownerId, roomId, {
			type: 'owner_transferred',
			targetUserId: newOwnerId,
		});

		return await this.chatRoomsRepository.findOneByOrFail({ id: roomId });
	}

	@bindThis
	public async searchMessages(meId: MiUser['id'], query: string, limit: number, params: {
		untilId?: string;
		onlyMine?: boolean;
		withFiles?: boolean;
		userId?: MiUser['id'] | null;
		roomId?: MiChatRoom['id'] | null;
	}) {
		const q = this.chatMessagesRepository.createQueryBuilder('message');

		if (params.userId) {
			q.andWhere(new Brackets(qb => {
				qb
					.where(new Brackets(qb => {
						qb
							.where('message.fromUserId = :meId')
							.andWhere('message.toUserId = :otherId');
					}))
					.orWhere(new Brackets(qb => {
						qb
							.where('message.fromUserId = :otherId')
							.andWhere('message.toUserId = :meId');
					}));
			}))
				.setParameter('meId', meId)
				.setParameter('otherId', params.userId);
		} else if (params.roomId) {
			q.where('message.toRoomId = :roomId', { roomId: params.roomId });
		} else {
			const membershipsQuery = this.chatRoomMembershipsRepository.createQueryBuilder('membership')
				.select('membership.roomId')
				.where('membership.userId = :meId', { meId: meId });

			const ownedRoomsQuery = this.chatRoomsRepository.createQueryBuilder('room')
				.select('room.id')
				.where('room.ownerId = :meId', { meId });

			q.andWhere(new Brackets(qb => {
				qb
					.where('(message.fromUserId = :meId AND message.toRoomId IS NULL)')
					.orWhere('message.toUserId = :meId')
					.orWhere(`message.toRoomId IN (${membershipsQuery.getQuery()})`)
					.orWhere(`message.toRoomId IN (${ownedRoomsQuery.getQuery()})`);
			}));

			q.setParameters(membershipsQuery.getParameters());
			q.setParameters(ownedRoomsQuery.getParameters());
		}

		if (params.untilId) q.andWhere('message.id < :untilId', { untilId: params.untilId });
		if (params.onlyMine) q.andWhere('message.fromUserId = :sender', { sender: meId });
		if (params.withFiles) q.andWhere('message.fileId IS NOT NULL');
		if (query) q.andWhere('LOWER(message.text) LIKE :q', { q: `%${ sqlLikeEscape(query.toLowerCase()) }%` });

		q.leftJoinAndSelect('message.file', 'file');
		q.leftJoinAndSelect('message.fromUser', 'fromUser');
		q.leftJoinAndSelect('message.toUser', 'toUser');
		q.leftJoinAndSelect('message.toRoom', 'toRoom');
		q.leftJoinAndSelect('toRoom.owner', 'toRoomOwner');

		const messages = await q.orderBy('message.id', 'DESC').take(limit).getMany();

		return messages;
	}

	@bindThis
	public async react(messageId: MiChatMessage['id'], userId: MiUser['id'], reaction_: string) {
		let reaction;

		const custom = reaction_.match(isCustomEmojiRegexp);

		if (custom == null) {
			reaction = normalizeEmojiString(reaction_);
		} else {
			const name = custom[1];
			const emoji = (await this.customEmojiService.localEmojisCache.fetch()).get(name);

			if (emoji == null) {
				throw new Error('no such emoji');
			} else {
				reaction = `:${name}:`;
			}
		}

		const message = await this.chatMessagesRepository.findOneBy({ id: messageId });
		if (message == null) throw new ChatMessageAccessError('no such message');
		if (message.type !== 'message') {
			throw new Error('cannot react to system message');
		}

		if (message.fromUserId === userId) {
			throw new ChatMessageAccessError('cannot react to own message');
		}

		if (message.toRoomId === null && message.toUserId !== userId) {
			throw new ChatMessageAccessError('cannot react to others message');
		}

		const room = message.toRoomId ? await this.chatRoomsRepository.findOneByOrFail({ id: message.toRoomId }) : null;

		if (room) {
			const membership = room.ownerId === userId ? null : await this.chatRoomMembershipsRepository.findOneBy({ roomId: room.id, userId });
			if (room.isArchived || (room.ownerId !== userId && (!membership || this.isRoomSpeakMuted(membership)))) {
				throw new ChatMessageAccessError('cannot interact in room');
			}
		}
		if (await this.isBlockedPair(userId, message.fromUserId)) throw new ChatMessageAccessError('cannot interact');

		// A simultaneous tap from another device must not append the same pair twice.
		const result = await this.chatMessagesRepository.createQueryBuilder().update()
			.set({ reactions: () => `array_append("reactions", :pair)` })
			.where('id = :id', { id: message.id })
			.andWhere('NOT (:pair = ANY("reactions")) AND cardinality("reactions") < :limit', { limit: MAX_REACTIONS_PER_MESSAGE })
			.setParameter('pair', `${userId}/${reaction}`)
			.execute();
		if (!result.affected) {
			if (message.reactions.length >= MAX_REACTIONS_PER_MESSAGE && !message.reactions.includes(`${userId}/${reaction}`)) {
				throw new ChatMessageAccessError('too many reactions');
			}
			return;
		}

		if (room) {
			this.globalEventService.publishChatRoomStream(room.id, 'react', {
				messageId: message.id,
				user: await this.userEntityService.pack(userId),
				reaction,
			});
		} else {
			this.globalEventService.publishChatUserStream(message.fromUserId, message.toUserId!, 'react', {
				messageId: message.id,
				reaction,
			});
			this.globalEventService.publishChatUserStream(message.toUserId!, message.fromUserId, 'react', {
				messageId: message.id,
				reaction,
			});
		}
	}

	@bindThis
	public async unreact(messageId: MiChatMessage['id'], userId: MiUser['id'], reaction_: string) {
		let reaction;

		const custom = reaction_.match(isCustomEmojiRegexp);

		if (custom == null) {
			reaction = normalizeEmojiString(reaction_);
		} else { // 削除されたカスタム絵文字のリアクションを削除したいかもしれないので絵文字の存在チェックはする必要なし
			const name = custom[1];
			reaction = `:${name}:`;
		}

		const message = await this.chatMessagesRepository.findOneBy({ id: messageId });
		if (message == null) throw new ChatMessageAccessError('no such message');
		if (message.type !== 'message') {
			throw new Error('cannot react to system message');
		}

		const room = message.toRoomId ? await this.chatRoomsRepository.findOneByOrFail({ id: message.toRoomId }) : null;

		if (room) {
			if (!(await this.isRoomMember(room, userId))) {
				throw new ChatMessageAccessError('cannot unreact to others message');
			}
		} else if (message.fromUserId !== userId && message.toUserId !== userId) {
			throw new ChatMessageAccessError('cannot unreact to others message');
		}

		// Removing one's own existing reaction remains possible. Do not emit
		// a phantom reaction removal when the pair never existed.
		const result = await this.chatMessagesRepository.createQueryBuilder().update()
			.set({ reactions: () => `array_remove("reactions", :pair)` })
			.where('id = :id', { id: message.id })
			.andWhere(':pair = ANY("reactions")', { pair: `${userId}/${reaction}` })
			.execute();
		if (!result.affected) return;

		if (room) {
			this.globalEventService.publishChatRoomStream(room.id, 'unreact', {
				messageId: message.id,
				user: await this.userEntityService.pack(userId),
				reaction,
			});
		} else {
			this.globalEventService.publishChatUserStream(message.fromUserId, message.toUserId!, 'unreact', {
				messageId: message.id,
				reaction,
			});
			this.globalEventService.publishChatUserStream(message.toUserId!, message.fromUserId, 'unreact', {
				messageId: message.id,
				reaction,
			});
		}
	}

	@bindThis
	public async getMyMemberships(userId: MiUser['id'], limit: number, sinceId?: MiChatRoomMembership['id'] | null, untilId?: MiChatRoomMembership['id'] | null) {
		const query = this.queryService.makePaginationQuery(this.chatRoomMembershipsRepository.createQueryBuilder('membership'), sinceId, untilId)
			.andWhere('membership.userId = :userId', { userId });

		const memberships = await query.take(limit).getMany();

		return memberships;
	}

	@bindThis
	public onApplicationShutdown(signal?: string): void {
		this.#shutdownController.abort();
	}
}
