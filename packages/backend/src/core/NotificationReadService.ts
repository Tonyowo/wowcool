/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import * as Redis from 'ioredis';
import type { DataSource } from 'typeorm';
import type { MiNotification } from '@/models/Notification.js';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';

// Scan the retained stream atomically. The seen set is intersected with retained IDs,
// so it cannot grow past the bounded notification timeline or accept another user's IDs.
const readScript = `
local rows = redis.call('XRANGE', KEYS[1], '-', '+')
local watermark = redis.call('GET', KEYS[3])
local requested = {}
for _, id in ipairs(cjson.decode(ARGV[2])) do requested[id] = true end
local retained = {}
local states = {}
local unread = 0
local targets = {}
local marked = {}
local function atOrBefore(id, limit)
  if not limit then return false end
  local am, as = string.match(id, '^(%d+)%-(%d+)$')
  local bm, bs = string.match(limit, '^(%d+)%-(%d+)$')
  if tonumber(am) ~= tonumber(bm) then return tonumber(am) < tonumber(bm) end
  if #as ~= #bs then return #as < #bs end
  return as <= bs
end
if ARGV[1] == 'all' and #rows > 0 then
  local newest = rows[#rows][1]
  if not atOrBefore(newest, watermark) then
    redis.call('SET', KEYS[3], newest)
    watermark = newest
  end
end
for _, row in ipairs(rows) do
  local data
  for i = 1, #row[2], 2 do
    if row[2][i] == 'data' then data = cjson.decode(row[2][i + 1]) end
  end
  if data then
    retained[data.id] = true
    if ARGV[1] == 'some' and requested[data.id] then
      redis.call('SADD', KEYS[2], data.id)
      table.insert(marked, data.id)
    end
    local seen = atOrBefore(row[1], watermark) or redis.call('SISMEMBER', KEYS[2], data.id) == 1
    states[data.id] = seen
    if not seen then
      unread = unread + 1
      if ARGV[1] ~= 'raw' and (data.noteId or data.notifierId or data.roleId or data.invitationId) then
        table.insert(targets, {id=data.id, type=data.type, noteId=data.noteId, notifierId=data.notifierId, roleId=data.roleId, invitationId=data.invitationId, followRequestId=data.followRequestId})
      end
    end
  end
end
for _, id in ipairs(redis.call('SMEMBERS', KEYS[2])) do
  if not retained[id] then redis.call('SREM', KEYS[2], id) end
end
if ARGV[1] == 'all' then redis.call('DEL', KEYS[2]) end
return cjson.encode({ targets = targets, states = states, unreadCount = unread, marked = marked })
`;

type ReadState = { states: Record<string, boolean>; unreadCount: number; marked: string[] | Record<string, never> };

@Injectable()
export class NotificationReadService {
	constructor(
		@Inject(DI.redis) private redisClient: Redis.Redis,
		@Inject(DI.db) private db: DataSource,
	) {}

	// Apply the same exclusions before pagination and when computing the badge.
	// Never turn a temporarily muted notification into a permanent read receipt.
	@bindThis
	public async hiddenIds(userId: string, items: MiNotification[]): Promise<Set<string>> {
		if (!items.length) return new Set();
		const rows = await this.db.query<{ id: string }[]>(`
			SELECT n.id FROM jsonb_to_recordset($1::jsonb) AS n(
				id text, type text, "notifierId" text, "noteId" text, "roleId" text, "invitationId" text, "followRequestId" text)
			LEFT JOIN "user" u ON u.id = n."notifierId"
			WHERE (n."noteId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM note WHERE id = n."noteId"))
				OR (n."notifierId" IS NOT NULL AND (u.id IS NULL OR u."isSuspended"
					OR EXISTS (SELECT 1 FROM muting WHERE "muterId" = $2 AND "muteeId" = u.id)
					OR (u.host IS NOT NULL AND EXISTS (SELECT 1 FROM user_profile WHERE "userId" = $2 AND "mutedInstances" ? u.host))))
				OR (n.type = 'receiveFollowRequest' AND NOT EXISTS (
					SELECT 1 FROM follow_request WHERE "followeeId" = $2 AND "followerId" = n."notifierId"
						AND (id = n."followRequestId" OR (n."followRequestId" IS NULL AND id COLLATE "C" <= n.id))))
				OR (n.type = 'roleAssigned' AND NOT EXISTS (SELECT 1 FROM "role" WHERE id = n."roleId"))
				OR (n.type = 'chatRoomInvitationReceived' AND NOT EXISTS (SELECT 1 FROM chat_room_invitation WHERE id = n."invitationId"))
		`, [JSON.stringify(items), userId]);
		return new Set(rows.map(row => row.id));
	}

	@bindThis
	public async getState(userId: string, mode: 'state' | 'raw' | 'some' | 'all' = 'state', notificationIds: string[] = []): Promise<ReadState> {
		const result = await this.redisClient.eval(readScript, 3,
			`notificationTimeline:${userId}`, `seenNotifications:${userId}`, `latestReadNotification:${userId}`,
			mode, JSON.stringify(notificationIds));
		const { targets, ...state } = JSON.parse(result as string) as ReadState & { targets: MiNotification[] };
		if (Array.isArray(targets) && targets.length) {
			const hidden = await this.hiddenIds(userId, targets);
			state.unreadCount -= hidden.size;
			// Omit unavailable items from this snapshot without marking them read.
			for (const id of hidden) delete state.states[id];
		}
		return state;
	}
}
