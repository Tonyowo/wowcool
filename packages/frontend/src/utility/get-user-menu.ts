/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { toUnicode } from 'punycode.js';
import { ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import { acct } from '@@/js/user.js';
import { invalidateRelationships } from '@/pages/user/relationship-cache.js';
import { canWriteInDirectChat } from '@/pages/chat/direct-chat-availability.js';
import { host, url } from '@@/js/config.js';
import type { Router } from '@/router.js';
import type { MenuItem } from '@/types/menu.js';
import { globalEvents } from '@/events.js';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import { remoteSource } from '@/utility/archived-content.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { isProfileRestricted } from '@/utility/isFfVisibleForMe.js';
import { authorFilter } from '@/utility/author-filter.js';
import { $i, iAmAdmin, iAmModerator } from '@/i.js';
import { canKeepPanelOpen } from '@/utility/admin-access.js';
import { notesSearchAvailable, canSearchNonLocalNotes } from '@/utility/check-permissions.js';
import { mainRouter } from '@/router.js';
import { genEmbedCode } from '@/utility/get-embed-code.js';
import { prefer } from '@/preferences.js';
import { getPluginHandlers } from '@/plugin.js';

type ProtectionTarget = Pick<Misskey.entities.UserDetailed, 'id' | 'username' | 'host' | 'isMuted' | 'isBlocking' | 'isRenoteMuted'>;

export async function toggleBlock(user: ProtectionTarget) {
	const protection = i18n.ts._communityProtection;
	const blocking = !user.isBlocking;
	const { canceled } = await os.confirm({
		type: 'warning',
		title: '@' + acct(user),
		text: user.isBlocking ? protection.undoBlock : [
			protection.blockConfirm,
			protection.blockEffect,
			user.host && instance.federation === 'none' ? i18n.ts._communityRelations.limitedWarning : '',
		].filter(Boolean).join('\n'),
		danger: !user.isBlocking,
		okText: user.isBlocking ? protection.unblock : protection.block,
	});
	if (canceled || user.isBlocking === blocking) return;

	os.apiWithDialog(blocking ? 'blocking/create' : 'blocking/delete', {
		userId: user.id,
	}).then(() => {
		user.isBlocking = blocking;
		invalidateRelationships();
		authorFilter.setBlocked(user.id, user.isBlocking);
		if (user.isBlocking) globalEvents.emit('authorExcluded', user.id);
	}).catch(() => { /* apiWithDialog reports failures */ });
}

export function getProtectionMenu(user: ProtectionTarget): MenuItem[] {
	const protection = i18n.ts._communityProtection;

	async function toggleMute() {
		if (user.isMuted) {
			os.apiWithDialog('mute/delete', {
				userId: user.id,
			}).then(() => {
				user.isMuted = false;
				invalidateRelationships();
				authorFilter.setMuted(user.id, false);
			}).catch(() => { /* apiWithDialog reports failures */ });
		} else {
			const { canceled, result: period } = await os.select({
				title: protection.duration,
				items: [{
					value: 'indefinitely', label: i18n.ts.indefinitely,
				}, {
					value: 'tenMinutes', label: i18n.ts.tenMinutes,
				}, {
					value: 'oneHour', label: i18n.ts.oneHour,
				}, {
					value: 'oneDay', label: i18n.ts.oneDay,
				}, {
					value: 'oneWeek', label: i18n.ts.oneWeek,
				}],
				default: 'indefinitely',
			});
			if (canceled) return;

			const expiresAt = period === 'indefinitely' ? null
				: period === 'tenMinutes' ? Date.now() + (1000 * 60 * 10)
				: period === 'oneHour' ? Date.now() + (1000 * 60 * 60)
				: period === 'oneDay' ? Date.now() + (1000 * 60 * 60 * 24)
				: period === 'oneWeek' ? Date.now() + (1000 * 60 * 60 * 24 * 7)
				: null;

			os.apiWithDialog('mute/create', {
				userId: user.id,
				expiresAt,
			}).then(() => {
				user.isMuted = true;
				invalidateRelationships();
				authorFilter.setMuted(user.id, true, expiresAt);
				globalEvents.emit('authorExcluded', user.id);
			}).catch(() => { /* apiWithDialog reports failures */ });
		}
	}

	async function toggleRenoteMute() {
		os.apiWithDialog(user.isRenoteMuted ? 'renote-mute/delete' : 'renote-mute/create', {
			userId: user.id,
		}).then(() => {
			user.isRenoteMuted = !user.isRenoteMuted;
			invalidateRelationships();
		}).catch(() => { /* apiWithDialog reports failures */ });
	}

	return [{
		icon: user.isMuted ? 'ti ti-eye' : 'ti ti-eye-off',
		text: user.isMuted ? protection.unmute : protection.mute,
		caption: user.isMuted ? undefined : protection.muteHint,
		action: toggleMute,
	}, {
		icon: user.isRenoteMuted ? 'ti ti-repeat' : 'ti ti-repeat-off',
		text: user.isRenoteMuted ? protection.unrenote : protection.renotes,
		caption: user.isRenoteMuted ? undefined : protection.renoteHint,
		action: toggleRenoteMute,
	}, {
		icon: 'ti ti-ban',
		text: user.isBlocking ? protection.unblock : protection.block,
		caption: user.isBlocking ? undefined : protection.blockEffect,
		action: () => toggleBlock(user),
	}];
}

export async function removeFollower(user: Misskey.entities.UserDetailed) {
	const labels = i18n.ts._communityRelations;
	const limited = user.host != null && instance.federation === 'none';
	const { canceled } = await os.confirm({
		type: 'warning',
		title: '@' + acct(user),
		text: labels.removeConfirm + (limited ? '\n' + labels.limitedWarning : ''),
		okText: labels.removeFollower,
		danger: true,
	});
	if (canceled) return;
	try {
		await os.apiWithDialog('following/invalidate', { userId: user.id });
		user.isFollowed = false;
		invalidateRelationships();
	} catch {
		// apiWithDialog already reports failures.
	}
}

export function getUserMenu(user: Misskey.entities.UserDetailed, router: Router = mainRouter, context: 'profile' | 'menu' = 'menu') {
	const meId = $i?.id;
	const localOrConnected = user.host == null || instance.federation !== 'none';
	const canInteract = localOrConnected && !user.isBlocking && !user.isBlocked;
	const profile = context === 'profile';

	const cleanups = [] as (() => void)[];

	async function toggleNotify() {
		os.apiWithDialog('following/update', {
			userId: user.id,
			notify: user.notify === 'normal' ? 'none' : 'normal',
		}).then(() => {
			user.notify = user.notify === 'normal' ? 'none' : 'normal';
		}).catch(() => { /* apiWithDialog reports failures */ });
	}

	async function reportAbuse() {
		const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkAbuseReportWindow.vue').then(x => x.default), {
			user: user,
		}, {
			closed: () => dispose(),
		});
	}

	async function userInfoUpdate() {
		os.apiWithDialog('federation/update-remote-user', {
			userId: user.id,
		});
	}

	async function editMemo(): Promise<void> {
		const current = await misskeyApi('users/show', { userId: user.id }).catch(() => {
			os.toast(i18n.ts.tryAgain);
			return null;
		});
		if (!current || meId !== $i?.id) return;
		const original = current.memo ?? '';
		const { canceled, result } = await os.form(i18n.ts.editMemo, {
			memo: {
				type: 'string',
				multiline: true,
				label: i18n.ts._communityRelations.privateMemo,
				default: original,
			},
		});
		if (canceled || meId !== $i?.id) return;
		const memo = result.memo?.trim() ?? '';
		if (memo === original) return;
		try {
			await os.apiWithDialog('users/update-memo', { memo, userId: user.id });
			if (meId === $i?.id) user.memo = memo || null;
		} catch {
			// apiWithDialog reports failures. Keep the previous memo.
		}
	}

	const menuItems: MenuItem[] = [];

	if (iAmModerator && canKeepPanelOpen($i, iAmAdmin)) {
		menuItems.push({
			icon: 'ti ti-user-exclamation',
			text: i18n.ts.moderation,
			action: () => {
				if (!canKeepPanelOpen($i, iAmAdmin)) return;
				router.push('/admin/user/:userId', {
					params: {
						userId: user.id,
					},
				});
			},
		}, { type: 'divider' });
	}

	if (!profile) menuItems.push({
		icon: 'ti ti-at',
		text: i18n.ts.copyUsername,
		action: () => {
			copyToClipboard(user.host == null && instance.federation === 'none' ? '@' + user.username : `@${user.username}@${user.host ?? host}`);
		},
	});

	if (!profile) menuItems.push({
		icon: 'ti ti-share',
		text: i18n.ts.copyProfileUrl,
		action: () => {
			const canonical = user.host === null ? `@${user.username}` : `@${user.username}@${toUnicode(user.host)}`;
			copyToClipboard(`${url}/${canonical}`);
		},
	});

	if (prefer.s.devMode) menuItems.push({
		icon: 'ti ti-rss',
		text: i18n.ts.copyRSS,
		action: () => {
			copyToClipboard(`${user.host ?? host}/@${user.username}.atom`);
		},
	});

	const source = remoteSource(user.url ?? user.uri);
	if (!profile && user.host != null && source) {
		menuItems.push({
			icon: 'ti ti-external-link',
			text: i18n.ts._communityViewing.openSourcePage,
			action: () => {
				window.open(source, '_blank', 'noopener,noreferrer');
			},
		});
	} else if (prefer.s.devMode && user.host == null) {
		menuItems.push({
			icon: 'ti ti-code',
			text: i18n.ts.embed,
			type: 'parent',
			children: [{
				text: i18n.ts.noteOfThisUser,
				action: () => {
					genEmbedCode('user-timeline', user.id);
				},
			}], // TODO: ユーザーカードの埋め込みなど
		});
	}

	if ($i && meId === user.id) {
		menuItems.push({
			icon: 'ti ti-qrcode',
			text: i18n.ts.qr,
			action: () => {
				router.push('/qr');
			},
		});
	}

	if (!isProfileRestricted(user) && notesSearchAvailable.value && (user.host == null || canSearchNonLocalNotes.value)) {
		menuItems.push({
			icon: 'ti ti-search',
			text: meId === user.id ? i18n.ts._community.searchMine : i18n.ts.searchThisUsersNotes,
			action: () => {
				const query = {
						username: user.username,
					} as { username: string, host?: string };

				if (user.host !== null) {
					query.host = user.host;
				}

				router.push('/search', {
					query
				});
			},
		});
	}

	if ($i && meId !== user.id) {
		menuItems.push({ type: 'divider' }, {
			icon: 'ti ti-note',
			text: i18n.ts.editMemo,
			action: editMemo,
		});

		if (user.isFollowing && canInteract) {
			const withRepliesRef = ref(user.withReplies ?? false);

			menuItems.push({
				type: 'parent',
				icon: 'ti ti-adjustments',
				text: i18n.ts._communityRelations.preferences,
				children: [{
					type: 'switch',
					icon: 'ti ti-message-reply',
					text: i18n.ts.showRepliesToOthersInTimeline,
					ref: withRepliesRef,
				}, {
					icon: user.notify === 'normal' ? 'ti ti-bell-off' : 'ti ti-bell',
					text: user.notify === 'normal' ? i18n.ts.unnotifyNotes : i18n.ts.notifyNotes,
					action: toggleNotify,
				}],
			});

			cleanups.push(watch(withRepliesRef, async withReplies => {
				if (withReplies === !!user.withReplies) return;
				try {
					await os.apiWithDialog('following/update', { userId: user.id, withReplies });
					user.withReplies = withReplies;
				} catch {
					withRepliesRef.value = !!user.withReplies;
				}
			}));
		}

		if (canInteract && instance.federation !== 'none' && !(profile && user.host && user.canFederate)) {
			menuItems.push({ type: 'divider' }, {
				icon: 'ti ti-pencil-heart',
				text: i18n.ts.createUserSpecifiedNote,
				action: () => {
					const canonical = user.host === null ? `@${user.username}` : `@${user.username}@${user.host}`;
					os.post({ specified: user, initialText: `${canonical} ` });
				},
			});
		}

		if (!profile && canInteract && canWriteInDirectChat({ user, myChatAvailability: $i.policies.chatAvailability, hasApprovalFromOtherUser: false })) {
			menuItems.push({
				type: 'link',
				icon: 'ti ti-message-circle',
				text: i18n.ts._communityRelations.direct,
				to: `/chat/user/${user.id}`,
			});
		}

		if (!profile || !user.isBlocking) {
			const protection = getProtectionMenu(user);
			if (user.isFollowed && !user.isBlocking && !user.isBlocked) {
				protection.push({ icon: 'ti ti-link-off', text: i18n.ts._communityRelations.removeFollower, action: () => removeFollower(user) });
			}
			menuItems.push({ type: 'divider' }, {
				type: 'parent',
				icon: 'ti ti-shield',
				text: i18n.ts._communityProtection.title,
				children: protection,
			});
		}

		menuItems.push({ type: 'divider' }, {
			icon: 'ti ti-exclamation-circle',
			text: i18n.ts.reportAbuse,
			action: reportAbuse,
		});
	}

	if ($i?.isAdmin && user.host !== null && instance.federation !== 'none') {
		menuItems.push({ type: 'divider' }, {
			icon: 'ti ti-refresh',
			text: i18n.ts.updateRemoteUser,
			action: userInfoUpdate,
		});
	}

	if (prefer.s.devMode) {
		menuItems.push({ type: 'divider' }, {
			icon: 'ti ti-hash',
			text: i18n.ts.copyUserId,
			action: () => {
				copyToClipboard(user.id);
			},
		});
	}

	if ($i && meId === user.id && !profile) {
		menuItems.push({ type: 'divider' }, {
			icon: 'ti ti-user-edit',
			text: i18n.ts.editProfile,
			action: () => {
				router.push('/settings/profile');
			},
		});
	}

	const userActions = getPluginHandlers('user_action');
	if (userActions.length > 0) {
		menuItems.push({ type: 'divider' }, ...userActions.map(action => ({
			icon: 'ti ti-plug',
			text: action.title,
			action: () => {
				action.handler(user);
			},
		})));
	}

	return {
		menu: menuItems,
		cleanup: () => {
			if (_DEV_) console.log('user menu cleanup', cleanups);
			for (const cl of cleanups) {
				cl();
			}
		},
	};
}
