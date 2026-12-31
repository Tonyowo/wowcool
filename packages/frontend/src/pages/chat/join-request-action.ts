/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { entities } from 'misskey-js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';

export function lostReviewAccess(error: unknown) {
	const code = (error as { code?: string } | null)?.code;
	return code === 'FORBIDDEN' || code === 'NO_SUCH_ROOM' || code === 'ROLE_PERMISSION_DENIED';
}

// Keep both entry points non-modal while a decision is in flight. Recheck the
// row after confirmation because the queue can change on another device.
export async function reviewJoinRequest(room: entities.ChatRoom, request: entities.ChatRoomJoinRequest, accept: boolean, canAct: () => boolean): Promise<{ membership?: entities.ChatRoomMembership; expired?: boolean } | undefined> {
	if (!canAct()) return;
	if (!accept) {
		const { canceled } = await os.confirm({ type: 'warning', title: i18n.ts._roomDaily.decline, text: room.name + ' · @' + request.user.username, plainText: true });
		if (canceled || !canAct()) return;
	}

	const params = { roomId: room.id, userId: request.userId, requestId: request.id };
	const signal = AbortSignal.timeout?.(20000);
	try {
		if (accept) {
			const membership = await misskeyApi('chat/rooms/requests/accept', params, undefined, signal);
			if (membership?.roomId !== room.id || membership.userId !== request.userId || !membership.user) throw new Error('Invalid room membership');
			return { membership };
		}
		await misskeyApi('chat/rooms/requests/reject', params, undefined, signal);
		return {};
	} catch (error) {
		const code = (error as { code?: string } | null)?.code;
		if (code === 'NO_SUCH_REQUEST') return { expired: true };
		os.toast(lostReviewAccess(error) ? i18n.ts.permissionDeniedError
			: code === 'ROOM_IS_FULL' ? i18n.ts._messageCenter.roomFull
			: code === 'TARGET_USER_BANNED' ? i18n.ts._messageCenter.banned
			: code === 'ROOM_PAUSED' ? i18n.ts._roomModeration.paused
			: code === 'RATE_LIMIT_EXCEEDED' ? i18n.ts.cannotPerformTemporary
			: code === 'TEMPORARILY_RESTRICTED' ? i18n.ts._discipline.restricted
			: navigator.onLine === false ? i18n.ts._communityRecovery.offline : i18n.ts.somethingHappened);
		throw error;
	}
}

// Reconcile every previously loaded page, not just the first page. Replace
// the visible list atomically and keep the old cursor on a failed read.
export async function loadJoinRequests(roomId: string, previous: entities.ChatRoomJoinRequest[], pageSize: number, append: boolean) {
	const items = append ? previous.slice() : [];
	const target = append ? items.length + pageSize : Math.max(pageSize, previous.length);
	const signal = AbortSignal.timeout?.(15000);
	while (items.length < target) {
		const limit = Math.min(100, target - items.length);
		const page = await misskeyApi('chat/rooms/requests/list', { roomId, limit, untilId: items.at(-1)?.id }, undefined, signal);
		items.push(...page);
		if (page.length < limit) return { items, more: false };
	}
	return { items, more: true };
}
