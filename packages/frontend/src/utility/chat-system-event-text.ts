/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as mfm from 'mfm-js';
import { i18n } from '@/i18n.js';
import { lang } from '@@/js/config.js';
import * as Misskey from 'misskey-js';

type UserLike = Pick<Misskey.entities.UserLite, 'username'> & {
	name?: string | null;
};

type ChatSystemEventLike = {
	type: string;
	targetUser?: UserLike | null;
	targetUserId?: string | null;
	expiresAt?: string | null;
	reason?: string | null;
	permissions?: string[] | null;
	messageId?: string | null;
};

type ChatMessageLike = {
	type?: string | null;
	text?: string | null;
	fileId?: string | null;
	file?: { type: string } | null;
	toRoomId?: string | null;
	fromUser?: UserLike | null;
	systemEvent?: ChatSystemEventLike | null;
};

const adminPermissionLabels: Record<string, string> = {
	invite: i18n.ts._groupChat.invite,
	approve: i18n.ts._groupChat.approveRequests,
	kick: i18n.ts._groupChat.kick,
	ban: i18n.ts._groupChat.banMember,
	mute: i18n.ts._groupChat.muteMember,
	announcement: i18n.ts._groupChat.manage,
	pin: i18n.ts._groupChat.pin,
};

function getUserDisplayName(user?: UserLike | null): string {
	if (user == null) return i18n.ts._groupChat.system;
	return user.name?.trim() || `@${user.username}`;
}

function formatDateTime(dateTime: string | null | undefined): string {
	if (dateTime == null) return '';
	const date = new Date(dateTime);
	if (Number.isNaN(date.getTime())) return '';
	return date.toLocaleString(lang, {
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
	});
}

function formatExpiresAt(dateTime: string | null | undefined): string {
	const formatted = formatDateTime(dateTime);
	return formatted ? i18n.tsx._groupChat.end({ time: formatted }) : '';
}

function formatReason(reason: string | null | undefined): string {
	const text = reason?.trim();
	return text ? i18n.tsx._groupChat.why({ text }) : '';
}

function formatAdminPermissions(permissions: string[] | null | undefined): string {
	if (permissions == null || permissions.length === 0) {
		return i18n.ts._groupChat.noPerm;
	}

	return permissions.map(permission => adminPermissionLabels[permission] ?? permission).join(lang.startsWith('en') ? ', ' : '、');
}

export function chatTimeBreak(current: string, previous?: string): boolean {
	if (!previous) return true;
	const now = new Date(current);
	const last = new Date(previous);
	const gap = now.getTime() - last.getTime();
	return gap < 0 || gap >= 5 * 60_000 || now.toDateString() !== last.toDateString();
}

type TimelineMessage = ChatMessageLike & { createdAt: string; fromUserId: string; replyId?: string | null; mentionAll?: boolean };

// Only group short, adjacent messages in the same minute. Keep context on replies and attachments.
export function continuesChatSender(current: TimelineMessage, previous: TimelineMessage): boolean {
	if (previous.fromUserId !== current.fromUserId || previous.toRoomId !== current.toRoomId) return false;
	if ([current, previous].some(m => isSystemChatMessage(m) || m.mentionAll || m.replyId || m.fileId || m.file || !m.text || m.text.length > 120 || m.text.includes('\n'))) return false;
	const time = Date.parse(current.createdAt);
	const earlier = Date.parse(previous.createdAt);
	return time >= earlier && Math.floor(time / 60000) === Math.floor(earlier / 60000);
}

export function isSystemChatMessage(message: ChatMessageLike): boolean {
	return message.type === 'system' && message.systemEvent != null;
}

export function formatChatSystemEventText(message: ChatMessageLike): string {
	const systemEvent = message.systemEvent;
	if (message.type !== 'system' || systemEvent == null) {
		return message.text?.trim() ?? '';
	}

	const actor = getUserDisplayName(message.fromUser);
	const target = getUserDisplayName(systemEvent.targetUser);

	switch (systemEvent.type) {
		case 'member_joined':
			return i18n.tsx._groupChat.entered({ actor });
		case 'member_left':
			return i18n.tsx._groupChat.left({ actor });
		case 'invitation_created':
			return systemEvent.targetUserId != null ? i18n.tsx._groupChat.invitedBy({ actor, target }) : i18n.tsx._groupChat.madeLink({ actor });
		case 'join_request_accepted':
			return i18n.tsx._groupChat.approved({ actor, target });
		case 'member_kicked':
			return i18n.tsx._groupChat.removed({ actor, target });
		case 'member_banned':
			return i18n.tsx._groupChat.banEvent({ actor, target, expiry: formatExpiresAt(systemEvent.expiresAt), reason: formatReason(systemEvent.reason) });
		case 'member_unbanned':
			return i18n.tsx._groupChat.unbanEvent({ actor, target });
		case 'member_muted':
			return i18n.tsx._groupChat.muteEvent({ actor, target, expiry: formatExpiresAt(systemEvent.expiresAt), reason: formatReason(systemEvent.reason) });
		case 'member_unmuted':
			return i18n.tsx._groupChat.unmuteEvent({ actor, target });
		case 'member_promoted':
			return i18n.tsx._groupChat.promoted({ actor, target });
		case 'member_demoted':
			return i18n.tsx._groupChat.demoted({ actor, target });
		case 'owner_transferred':
			return i18n.tsx._groupChat.transfer({ actor, target });
		case 'announcement_updated':
			return i18n.tsx._groupChat.updated({ actor });
		case 'message_pinned':
			return i18n.tsx._groupChat.pinned({ actor });
		case 'message_unpinned':
			return i18n.tsx._groupChat.unpinned({ actor });
		case 'admin_permissions_updated':
			return i18n.tsx._groupChat.changed({ actor, permissions: formatAdminPermissions(systemEvent.permissions) });
		default:
			return i18n.tsx._groupChat.status({ actor });
	}
}

export function attachmentLabel(type?: string) {
	if (type?.startsWith('image/')) return i18n.ts.image;
	if (type?.startsWith('video/')) return i18n.ts.video;
	return i18n.ts.file;
}

// Keep the token boundaries aligned with ChatService. Never rewrite stored chat text.
const broadcastToken = /(^|[\s\u3000])@(all|everyone|全员|全体成员|全體成員|全員)(?=$|[\s\u3000.,!?，。！？:：;；])/i;

export function mentionsEveryone(text: string): boolean {
	return broadcastToken.test(text);
}

export function broadcastBody(text: string): string {
	const trimmed = text.trimStart();
	const match = broadcastToken.exec(trimmed);
	return match?.index === 0 ? trimmed.slice(match[0].length).trimStart() : text;
}

// Keep bare URLs and code intact. Only named links have a shorter readable label.
export function chatExcerpt(text: string): string {
	if (!text.includes('](')) return text;
	return mfm.toString(mfm.parse(text).flatMap<mfm.MfmNode>(node => node.type === 'link' ? node.children : [node]));
}

export function formatChatMessagePreviewText(message: ChatMessageLike): string {
	if (isSystemChatMessage(message)) {
		return formatChatSystemEventText(message);
	}

	const text = chatExcerpt(message.text?.trim() ?? '');
	if (message.file) {
		const label = attachmentLabel(message.file.type);
		return text ? `[${label}] ${text}` : label;
	}
	if (text) return text;
	if (message.fileId != null) return i18n.ts._groupChat.file;
	return i18n.ts._groupChat.empty;
}

export function shouldShowChatHistorySenderSubline(message: ChatMessageLike): boolean {
	return message.toRoomId != null && message.fromUser != null && !isSystemChatMessage(message);
}
