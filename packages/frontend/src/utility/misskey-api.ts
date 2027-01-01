/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as Misskey from 'misskey-js';
import { apiUrl, lang } from '@@/js/config.js';
import { $i } from '@/i.js';

// Chat responses go straight into normalizeMessage, including after a retry.
// Reject incomplete rows before clearing a draft or advancing the read cursor.
function validChatMessage(message: Misskey.entities.ChatMessageLite | null) {
	return typeof message?.id === 'string' && message.id.length > 0 &&
		typeof message.fromUserId === 'string' && typeof message.createdAt === 'string' &&
		(message.type === 'message' || message.type === 'system') &&
		Array.isArray(message.reactions) && message.reactions.every(item => typeof item?.reaction === 'string');
}

// Implements Misskey.api.ApiClient.request
export function misskeyApi<
	ResT = void,
	E extends keyof Misskey.Endpoints = keyof Misskey.Endpoints,
	P extends Misskey.Endpoints[E]['req'] = Misskey.Endpoints[E]['req'],
	_ResT = ResT extends void ? Misskey.api.SwitchCaseResponseType<E, P> : ResT,
>(
	endpoint: E,
	data: P & { i?: string | null; } = {} as any,
	token?: string | null | undefined,
	signal?: AbortSignal,
): Promise<_ResT> {
	if (endpoint.includes('://')) throw new Error('invalid endpoint');
	return new Promise<_ResT>((resolve, reject) => {
		// Keep credentials out of reactive state, drafts and reused request objects.
		const credential = token === undefined ? $i?.token : token;
		const payload = credential === undefined ? data : { ...data, i: credential };

		// Bound stalled requests without retrying writes or overriding callers' deadlines.
		const deadline = signal == null && (
			endpoint.startsWith('notes/drafts/') || endpoint.startsWith('notes/favorites/') || endpoint === 'notes/state' ||
			endpoint.startsWith('notes/reactions/') || endpoint === 'notes/create' || endpoint === 'notes/delete' ||
			endpoint === 'notes/conversation' || endpoint === 'notes/replies' || endpoint === 'notes/replies-thread' ||
			endpoint === 'works/save-subtitle' || endpoint === 'admin/update-verification' || endpoint === 'admin/discipline' ||
			endpoint === 'admin/resolve-abuse-user-report' || endpoint === 'admin/review-abuse-user-report' ||
			endpoint === 'announcements/show' || endpoint === 'i/abuse-reports' ||
			endpoint === 'admin/meta' || endpoint === 'admin/update-meta' || endpoint === 'admin/captcha/current' ||
			endpoint === 'i/update' || endpoint === 'i/webhooks/show' || endpoint === 'users/show' || endpoint === 'users/lists/list' ||
			endpoint === 'chat/messages/delete' || endpoint === 'chat/messages/user-timeline' || endpoint === 'chat/messages/room-timeline'
		) ? new AbortController() : undefined;
		const timer = deadline && window.setTimeout(() => deadline.abort(), 30000);
		window.fetch(`${apiUrl}/${endpoint}`, {
			method: 'POST',
			body: JSON.stringify(payload),
			// WebKit can discard the final small metrics batch as the document unloads.
			keepalive: endpoint === 'i/community-pulse',
			// Only same-origin authentication flows use the browser recognition cookie.
			credentials: ['signin-flow', 'signin-with-passkey', 'signup-pending'].includes(endpoint) ? 'same-origin' : 'omit',
			cache: 'no-cache',
			headers: {
				'Content-Type': 'application/json',
				...(['signup-pending', 'i/update-email', 'verify-email', 'i/change-password', 'reset-password'].includes(endpoint) ? { 'Accept-Language': lang } : {}),
			},
			signal: signal ?? deadline?.signal,
		}).then(async (res) => {
			const body = res.status === 204 ? null : await res.json();

			// A successful HTTP status alone must not clear a pending draft or profile.
			if (res.ok) {
				if (endpoint === 'chat/summary' && !['unreadConversations', 'unreadDirectConversations', 'unreadGroupConversations',
					'unreadMentionConversations', 'invitations', 'myRequests', 'joiningRooms', 'ownedRooms', 'pendingRequests']
					.every(key => Number.isSafeInteger(body?.[key]) && body[key] >= 0)) throw new Error('Invalid chat summary');
				if (endpoint === 'notes/create' && !body?.createdNote?.id) throw new Error('Invalid post response');
				if (endpoint === 'works/save-subtitle' && (typeof body?.id !== 'string' ||
					!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(body.id) ||
					('id' in data && data.id != null && body.id !== data.id))) throw new Error('Invalid subtitle confirmation');
				if (endpoint === 'admin/discipline' && !Array.isArray(body)) throw new Error('Invalid discipline response');
				if ((endpoint === 'notes/delete' || endpoint === 'notes/favorites/create' || endpoint === 'notes/favorites/delete' ||
					endpoint === 'notes/reactions/create' || endpoint === 'notes/reactions/delete' ||
					endpoint === 'chat/messages/react' || endpoint === 'chat/messages/unreact' || endpoint === 'chat/messages/delete' ||
					endpoint === 'i/report-feedback' || endpoint === 'users/report-abuse' || endpoint === 'i/read-announcement' ||
					endpoint === 'admin/update-verification' || endpoint === 'admin/resolve-abuse-user-report' || endpoint === 'admin/review-abuse-user-report') && res.status !== 204) {
					throw new Error('Missing confirmation');
				}
				if (endpoint === 'admin/update-meta' && res.status !== 204) throw new Error('Invalid settings confirmation');
				if ((endpoint === 'chat/messages/create-to-user' || endpoint === 'chat/messages/create-to-room') && !validChatMessage(body)) {
					throw new Error('Missing confirmation');
				}
				if (endpoint === 'i/update') {
					if (!body?.id) throw new Error('Missing confirmation');
					for (const key of ['hideOnlineStatus', 'publicReactions', 'isLocked', 'autoAcceptFollowed', 'isExplorable', 'followingVisibility', 'followersVisibility', 'chatScope'] as const) {
						if (key in data && body[key] !== Reflect.get(data, key)) throw new Error('Unconfirmed privacy setting');
					}
					// Packed users omit both cutoffs when the corresponding rule is off.
					for (const key of ['makeNotesHiddenBefore', 'makeNotesFollowersOnlyBefore'] as const) {
						if (key in data && (body[key] ?? null) !== Reflect.get(data, key)) throw new Error('Unconfirmed privacy setting');
					}
					for (const key of ['name', 'description', 'location', 'birthday', 'followedMessage']) {
						if (key in data && body[key] !== null && typeof body[key] !== 'string') throw new Error('Incomplete profile response');
					}
					if ('notificationConfigPatch' in data && (!body.notificationRecieveConfig || typeof body.notificationRecieveConfig !== 'object' || Array.isArray(body.notificationRecieveConfig))) {
						throw new Error('Invalid notification preferences');
					}
					if ('fields' in data && (!Array.isArray(body.fields) || body.fields.some((field: { name?: unknown; value?: unknown } | null) =>
						typeof field?.name !== 'string' || typeof field.value !== 'string'))) throw new Error('Invalid profile fields');
				}
				if (endpoint === 'admin/meta' && !body?.proxyAccountId) throw new Error('Invalid admin settings');
				if ((endpoint === 'chat/history' || endpoint === 'chat/messages/user-timeline' || endpoint === 'chat/messages/room-timeline') && (!Array.isArray(body) || !body.every(validChatMessage))) {
					throw new Error('Invalid chat timeline');
				}
			}

			if (res.ok && (endpoint === 'notes/drafts/create' || endpoint === 'notes/drafts/update')) {
				const draft = endpoint === 'notes/drafts/create' ? body?.createdDraft : body?.updatedDraft;
				if (!draft?.id || !Number.isSafeInteger(draft.revision) ||
					('isActuallyScheduled' in data && data.isActuallyScheduled === true && draft.isActuallyScheduled !== true)) {
					throw new Error('Invalid draft response');
				}
			}

			if (res.status === 200) {
				resolve(body);
			} else if (res.status === 204) {
				resolve(undefined as _ResT); // void -> undefined
			} else {
				reject(body?.error ?? new Error(`HTTP ${res.status}`));
			}
		}).catch(reject).finally(() => window.clearTimeout(timer));
	});
}

// Implements Misskey.api.ApiClient.request
export function misskeyApiGet<
	ResT = void,
	E extends keyof Misskey.Endpoints = keyof Misskey.Endpoints,
	P extends Misskey.Endpoints[E]['req'] = Misskey.Endpoints[E]['req'],
	_ResT = ResT extends void ? Misskey.api.SwitchCaseResponseType<E, P> : ResT,
>(
	endpoint: E,
	data: P = {} as any,
	signal?: AbortSignal,
): Promise<_ResT> {
	if (endpoint.includes('://')) throw new Error('invalid endpoint');
	const query = new URLSearchParams(data as any);
	query.delete('i');

	return new Promise<_ResT>((resolve, reject) => {
		// Send request
		window.fetch(`${apiUrl}/${endpoint}?${query}`, {
			method: 'GET',
			signal,
			credentials: 'omit',
			headers: $i ? { Authorization: `Bearer ${$i.token}` } : {},
			cache: $i ? 'no-store' : 'default',
		}).then(async (res) => {
			const body = res.status === 204 ? null : await res.json();

			if (res.status === 200) {
				resolve(body);
			} else if (res.status === 204) {
				resolve(undefined as _ResT); // void -> undefined
			} else {
				reject(body?.error ?? new Error(`HTTP ${res.status}`));
			}
		}).catch(reject);
	});
}
