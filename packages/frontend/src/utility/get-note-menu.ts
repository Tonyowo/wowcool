/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as Misskey from 'misskey-js';
import { url } from '@@/js/config.js';
import { restrictAudience, splitAudience } from './post-audience.js';
import { audienceLabel } from './audience-label.js';
import { getHideMenu, hideTemporarily } from '@/utility/hide-actions.js';
import { changeFavorite } from '@/composables/use-note-favorite.js';
import { claimAchievement } from './achievements.js';
import type { Ref } from 'vue';
import type { ReplyPin } from '@/di.js';
import type { MenuItem } from '@/types/menu.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import { remoteSource } from '@/utility/archived-content.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import { store } from '@/store.js';
import { miLocalStorage } from '@/local-storage.js';
import { clipsCache } from '@/cache.js';
import MkRippleEffect from '@/components/MkRippleEffect.vue';
import { shareNote } from '@/utility/share-url.js';
import { isSupportShare } from '@/utility/navigator.js';
import { getAppearNote } from '@/utility/get-appear-note.js';
import { genEmbedCode } from '@/utility/get-embed-code.js';
import { prefer } from '@/preferences.js';
import { getPluginHandlers } from '@/plugin.js';
import { globalEvents } from '@/events.js';

const isInBrowserTranslationAvailable = (
	'LanguageDetector' in window &&
	'Translator' in window
);

export async function getNoteClipMenu(props: {
	note: Misskey.entities.Note;
	currentClip?: Misskey.entities.Clip | null;
}) {
	function getClipName(clip: Misskey.entities.Clip) {
		if ($i && clip.userId === $i.id && clip.notesCount != null) {
			return `${clip.name} (${clip.notesCount}/${$i.policies.noteEachClipsLimit})`;
		} else {
			return clip.name;
		}
	}

	const appearNote = getAppearNote(props.note) ?? props.note;

	async function list(noteId?: string) {
		const result: Misskey.entities.Clip[] = [];
		for (;;) {
			const page = await misskeyApi('clips/list', { limit: 100, untilId: result.at(-1)?.id, noteId });
			result.push(...page);
			if (page.length < 100) return result;
		}
	}

	const [clips, memberships] = await Promise.all([list(), list(appearNote.id)]);
	const joined = new Set(memberships.map(c => c.id));

	async function addToClip(clip: Misskey.entities.Clip, allowPublic: boolean) {
		try {
			await os.promiseDialog(
				misskeyApi('clips/add-note', { clipId: clip.id, noteId: appearNote.id, allowPublic }),
				null,
				async err => {
					if (err.code === 'PUBLIC_CLIP_CONFIRMATION_REQUIRED') {
						clipsCache.delete();
						os.alert({ type: 'warning', text: i18n.ts._communityContent.clipChanged });
					} else if (err.id === '734806c4-542c-463a-9311-15c512803965') {
						clipsCache.delete();
						os.toast(i18n.ts._communityLibrary.inFolder);
					} else {
						os.alert({
							type: 'error',
							text: err.id === 'f0dba960-ff73-4615-8df4-d6ac5d9dc118' ? i18n.ts.clipNoteLimitExceeded : err.message ?? i18n.ts.somethingHappened,
						});
					}
				},
			);
		} catch {
			// The dialog handles API errors, including duplicate membership.
			return;
		}
		clipsCache.delete();
		claimAchievement('noteClipped1');
	}

	const menu: MenuItem[] = [{ type: 'label', text: i18n.ts._communityLibrary.folderHint }, ...clips.map(clip => ({
		text: getClipName(clip),
		icon: joined.has(clip.id) ? 'ti ti-check' : clip.isPublic ? 'ti ti-world' : 'ti ti-lock',
		caption: [joined.has(clip.id) ? i18n.ts._communityLibrary.inFolder : null, clip.isPublic ? i18n.ts.public : i18n.ts.private].filter(Boolean).join(' · '),
		action: async () => {
			if (joined.has(clip.id)) {
				if ((await os.confirm({ type: 'question', text: i18n.tsx._communityLibrary.keepSaved({ name: clip.name }), okText: i18n.ts.unclip })).canceled) return;
				try {
					await os.apiWithDialog('clips/remove-note', { clipId: clip.id, noteId: appearNote.id });
					clipsCache.delete();
					globalEvents.emit('noteRemovedFromClip', clip.id, appearNote.id);
				} catch { /* handled by apiWithDialog */ }
				return;
			}
			const allowPublic = clip.isPublic;
			if (allowPublic && (await os.confirm({
				type: 'question', text: i18n.tsx._communityContent.publicCollection({ name: clip.name }),
			})).canceled) return;
			await addToClip(clip, allowPublic);
		},
	})), ...(clips.length ? [{ type: 'divider' as const }] : []), {
		icon: 'ti ti-folder-plus',
		text: i18n.ts.createNewClip,
		action: async () => {
			const { canceled, result } = await os.form(i18n.ts.createNewClip, {
				name: {
					type: 'string',
					default: null as string | null,
					label: i18n.ts.name,
				},
				description: {
					type: 'string',
					required: false,
					default: null,
					multiline: true,
					label: i18n.ts.description,
				},
				isPublic: {
					type: 'boolean',
					label: i18n.ts.public,
					default: false,
				},
			});
			if (canceled) return;

			if (result.isPublic && (await os.confirm({
				type: 'question', text: i18n.tsx._communityContent.publicCollection({ name: result.name ?? '' }),
			})).canceled) return;

			const clip = await os.apiWithDialog('clips/create', result).catch(() => null);
			if (!clip) return;
			clipsCache.delete();
			await addToClip(clip, result.isPublic);
		},
	}];

	return menu;
}

export function getAbuseNoteMenu(note: Misskey.entities.Note, text: string): MenuItem {
	return {
		icon: 'ti ti-flag',
		text,
		action: async (): Promise<void> => {
			const { checkNoteWordMute } = await import('@/composables/use-note.js');
			const { hideList, matchHiddenNote } = await import('@/utility/temporary-hide.js');
			const { shouldHideFileByDefault } = await import('@/utility/sensitive-file.js');
			const preview = $i && !note.isHidden && !note.deletedAt && note.cw == null && !note.hasReplyVisibleContent
				&& !note.channel?.isSensitive && !note.files?.some(file => file.isSensitive)
				&& !checkNoteWordMute(note, $i, $i.mutedWords) && !checkNoteWordMute(note, $i, $i.hardMutedWords)
				&& !matchHiddenNote(note, $i.id, hideList()?.rules.value ?? []);
			const file = note.files?.[0];
			const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkAbuseReportWindow.vue').then(x => x.default), {
				user: note.user,
				commentTarget: !!note.replyId,
				preview: preview ? {
					text: note.text?.slice(0, 120),
					image: file && !shouldHideFileByDefault(file) ? file.thumbnailUrl : null,
				} : undefined,
				evidence: { kind: 'note', id: note.id, remote: note.url ?? note.uri ?? undefined },
			}, {
				closed: () => dispose(),
			});
		},
	};
}

export function getCopyNoteLinkMenu(note: Pick<Misskey.entities.Note, 'id'>, text: string): MenuItem {
	return {
		icon: 'ti ti-link',
		text,
		action: (): void => {
			copyToClipboard(`${url}/notes/${note.id}`);
		},
	};
}

function getNoteEmbedCodeMenu(note: Misskey.entities.Note, text: string): MenuItem | undefined {
	if (!prefer.s.devMode || note.url != null || note.uri != null) return undefined;
	if (['specified', 'followers'].includes(note.visibility)) return undefined;

	return {
		icon: 'ti ti-code',
		text,
		action: (): void => {
			genEmbedCode('notes', note.id);
		},
	};
}

export function getNoteShareMenu(appearNote: Misskey.entities.Note, shareId = appearNote.id): MenuItem[] {
	const link = remoteSource(appearNote.url ?? appearNote.uri);
	const actions: MenuItem[] = [getCopyNoteLinkMenu({ id: shareId }, i18n.ts.copyLink)];
	if (appearNote.text) actions.push({ icon: 'ti ti-copy', text: i18n.ts.copyContent, action: () => { void copyToClipboard(appearNote.text); } });
	if (isSupportShare()) actions.push({ icon: 'ti ti-share', text: i18n.ts.share, action: () => { void shareNote(shareId); } });
	if (link) {
		if (instance.federation !== 'none') actions.push({
			icon: 'ti ti-link',
			text: i18n.ts.copyRemoteLink,
			action: () => { copyToClipboard(link); },
		});
		actions.push({
			icon: 'ti ti-external-link',
			text: i18n.ts._communityViewing.openSourcePage,
			action: () => { window.open(link, '_blank', 'noopener,noreferrer'); },
		});
	} else {
		const embedMenu = getNoteEmbedCodeMenu(appearNote, i18n.ts.embed);
		if (embedMenu) actions.push(embedMenu);
	}
	return actions;
}

const pendingDeletes = new Set<string>();

export function getDeleteNoteMenu(note: Misskey.entities.Note): MenuItem {
	const repost = Misskey.note.isPureRenote(note);
	const text = repost ? i18n.ts.unrenote : i18n.ts.delete;
	return {
		icon: repost ? 'ti ti-repeat-off' : 'ti ti-trash',
		text,
		danger: true,
		action: async () => {
			if (!$i || pendingDeletes.has(note.id)) return;
			pendingDeletes.add(note.id);
			try {
				const { canceled } = await os.confirm({
					type: 'warning',
					danger: true,
					okText: text,
					cancelText: repost ? i18n.ts.goBack : undefined,
					title: '@' + note.user.username,
					text: repost ? i18n.tsx.deleteAreYouSure({ x: i18n.ts.renote }) : note.replyId ? i18n.ts._postTools.deleteComment : i18n.ts.noteDeleteConfirm,
				});
				if (canceled) return;
				try {
					await os.apiWithDialog('notes/delete', { noteId: note.id });
				} catch {
					return; // Keep the post visible when deletion failed.
				}
				globalEvents.emit('noteDeleted', note.id);
				if (!repost && Date.now() - new Date(note.createdAt).getTime() < 60000 && note.userId === $i.id) {
					claimAchievement('noteDeletedWithin1min');
				}
			} finally {
				pendingDeletes.delete(note.id);
			}
		},
	};
}

export function getNoteMenu(props: {
	replyPin?: ReplyPin | null;
	profilePinned?: boolean;
	hideTranslation?: boolean;
	footer?: { compact: boolean; headerShare?: boolean };
	note: Misskey.entities.Note;
	translation: Ref<Misskey.entities.NotesTranslateResponse | null>;
	translating: Ref<boolean>;
	currentClip?: Misskey.entities.Clip | null;
	currentAntenna?: Misskey.entities.Antenna | null;
}) {
	const appearNote = getAppearNote(props.note) ?? props.note;

	function edit(): void {
		os.post({
			initialNote: appearNote,
			editNote: appearNote,
			renote: appearNote.renote,
			reply: appearNote.reply,
			channel: appearNote.channel,
		});
	}

	function toggleThreadMute(mute: boolean): void {
		os.apiWithDialog(mute ? 'notes/thread-muting/create' : 'notes/thread-muting/delete', {
			noteId: appearNote.id,
		});
	}

	function togglePin(pin: boolean): void {
		os.apiWithDialog(pin ? 'i/pin' : 'i/unpin', {
			noteId: appearNote.id,
		}, undefined, {
			'72dab508-c64d-498f-8740-a8eec1ba385a': {
				text: i18n.ts.pinLimitExceeded,
			},
		}).then(me => {
			if (!$i || me.id !== $i.id) return;
			$i.pinnedNoteIds = me.pinnedNoteIds;
			$i.pinnedNotes = me.pinnedNotes;
		}).catch(() => { /* apiWithDialog reports the error. */ });
	}

	async function unclip(): Promise<void> {
		if (!props.currentClip) return;
		const clipId = props.currentClip.id;
		await os.apiWithDialog('clips/remove-note', { clipId, noteId: appearNote.id });
		clipsCache.delete();
		globalEvents.emit('noteRemovedFromClip', clipId, appearNote.id);
	}

	async function removeFromAntenna(): Promise<void> {
		if (!props.currentAntenna) return;

		const { canceled } = await os.confirm({
			type: 'warning',
			text: i18n.tsx.removeNoteFromAntennaConfirm({ name: props.currentAntenna.name }),
		});
		if (canceled) return;

		await os.apiWithDialog('antennas/remove-note', { antennaId: props.currentAntenna.id, noteId: appearNote.id });
		globalEvents.emit('noteRemovedFromAntenna', props.currentAntenna.id, appearNote.id);
	}

	async function _promote(): Promise<void> {
		const { canceled, result: days } = await os.inputNumber({
			title: i18n.ts.numberOfDays,
		});

		if (canceled || days == null) return;

		os.apiWithDialog('admin/promo/create', {
			noteId: appearNote.id,
			expiresAt: Date.now() + (86400000 * days),
		});
	}

	function addCopyActions(): void {
		if (props.footer?.headerShare) return;
		const actions = getNoteShareMenu(appearNote);
		if (props.footer) {
			menuItems.push({ type: 'parent', icon: 'ti ti-share', text: i18n.ts.share, children: actions });
		} else {
			menuItems.push({ icon: 'ti ti-info-circle', text: i18n.ts.details, action: openDetail }, ...actions);
		}
	}

	function openDetail(): void {
		os.pageWindow(`/notes/${appearNote.id}`);
	}

	async function translate(): Promise<void> {
		if (props.translation.value != null || props.translating.value) return;

		let text = appearNote.text ?? '';
		if (appearNote.cw != null) {
			text = `${appearNote.cw}\n-----\n${text}`;
		}

		props.translating.value = true;
		try {
			if (prefer.s['experimental.enableWebTranslatorApi'] && isInBrowserTranslationAvailable && text.trim() !== '') {
				// @ts-expect-error 実験的なAPIなので型定義がない
				const detector = await LanguageDetector.create();
				const langResult = await detector.detect(text);
				let localStorageLang = miLocalStorage.getItem('lang');
				if (localStorageLang != null) {
					localStorageLang = localStorageLang.split('-')[0];
				}

				// 翻訳元と翻訳先の言語が同じ場合はTranslatorがthrowするのでそのまま返す
				if (langResult[0]?.detectedLanguage === localStorageLang || langResult[0]?.detectedLanguage === navigator.language) {
					props.translation.value = {
						sourceLang: langResult[0]?.detectedLanguage ?? 'unknown',
						text: text,
					};
					return;
				}

				// @ts-expect-error 実験的なAPIなので型定義がない
				const translator = await Translator.create({
					sourceLanguage: langResult[0]?.detectedLanguage,
					targetLanguage: localStorageLang ?? navigator.language,
				});
				const translated = await translator.translate(text);
				props.translation.value = {
					sourceLang: langResult[0]?.detectedLanguage ?? 'unknown',
					text: translated,
				};
			} else if ($i?.policies.canUseTranslator && instance.translatorAvailable) {
				props.translation.value = await misskeyApi('notes/translate', {
					noteId: appearNote.id,
					targetLang: miLocalStorage.getItem('lang') ?? navigator.language,
				}, undefined, AbortSignal.timeout(30000));
			}
		} catch {
			os.toast(navigator.onLine === false ? i18n.ts._communityRecovery.offline : i18n.ts.somethingHappened);
		} finally {
			props.translating.value = false;
		}
	}

	const menuItems: MenuItem[] = [];

	if ($i) {
		if (appearNote.userId === $i.id) {
			menuItems.push({ icon: 'ti ti-edit', text: i18n.ts.edit, action: edit });
		}
		const statePromise = misskeyApi('notes/state', { noteId: appearNote.id }).then(state => {
			if (typeof state?.isFavorited !== 'boolean' || typeof state.isMutedThread !== 'boolean') throw new Error('Invalid note state');
			return state;
		});

		if (props.currentClip?.userId === $i.id) {
			menuItems.push({
				icon: 'ti ti-backspace',
				text: i18n.ts.unclip,
				danger: true,
				action: unclip,
			}, { type: 'divider' });
		}

		addCopyActions();

		if (!props.hideTranslation && !props.translating.value && !props.translation.value && (appearNote.text || appearNote.cw) &&
			((prefer.s['experimental.enableWebTranslatorApi'] && isInBrowserTranslationAvailable) || ($i.policies.canUseTranslator && instance.translatorAvailable))) {
			menuItems.push({
				icon: 'ti ti-language-hiragana',
				text: i18n.ts.translate,
				action: translate,
			});
		}

		if (menuItems.length) menuItems.push({ type: 'divider' });

		if (!props.footer || props.footer.compact) menuItems.push(statePromise.then(state => state.isFavorited ? {
			icon: 'ti ti-bookmark-off',
			text: i18n.ts.unfavorite,
			action: () => changeFavorite(appearNote.id, false),
		} : {
			icon: 'ti ti-bookmark',
			text: i18n.ts.favorite,
			action: () => changeFavorite(appearNote.id, true, async () => {
				try {
					await os.popupMenu(await getNoteClipMenu(props), null, { menuTitle: i18n.ts._communityContent.addCollection });
				} catch {
					os.alert({ type: 'error', text: i18n.ts.somethingHappened });
				}
			}),
		}).catch(() => ({ type: 'label' as const, text: i18n.ts._communityContent.favoriteUnknown })));

		const thread = statePromise.then(state => state.isMutedThread ? {
			icon: 'ti ti-bell',
			text: i18n.ts._communitySafety.unthread,
			action: () => toggleThreadMute(false),
		} : {
			icon: 'ti ti-message-off',
			text: i18n.ts._communitySafety.thread,
			action: () => toggleThreadMute(true),
		}).catch(() => ({ type: 'label' as const, text: i18n.ts._communityContent.syncFailed }));
		if (appearNote.userId !== $i.id) {
			menuItems.push(getHideMenu(appearNote, [{
				icon: 'ti ti-eye-off',
				text: props.footer?.compact ? i18n.ts._postTools.hideComment : i18n.ts._communitySafety.post,
				action: () => hideTemporarily({ kind: 'post', value: appearNote.id }),
			}, thread]));
			menuItems.push(getAbuseNoteMenu(appearNote, i18n.ts.reportAbuse));
		} else {
			menuItems.push(thread);
		}

		const pin = props.replyPin;
		if (pin && pin.authorId === $i.id && appearNote.replyId === pin.postId && !appearNote.isHidden && !appearNote.deletedAt) {
			const pinned = pin.current.value?.id === appearNote.id;
			menuItems.push({
				icon: pinned ? 'ti ti-pinned-off' : 'ti ti-pin',
				text: pinned ? i18n.ts._communityContent.unpinReply : i18n.ts._communityContent.pinReply,
				action: () => pin.toggle(appearNote, !pinned),
			});
		}

		// Older clients could pin replies on a profile. Keep those removable there.
		const profilePinned = ($i.pinnedNoteIds ?? []).includes(appearNote.id);
		if (appearNote.userId === $i.id && (!appearNote.replyId || (props.profilePinned && profilePinned))) {
			if (profilePinned) {
				menuItems.push({
					icon: 'ti ti-pinned-off',
					text: i18n.ts._communityContent.unpinProfile,
					action: () => togglePin(false),
				});
			} else {
				menuItems.push({
					icon: 'ti ti-pin',
					text: i18n.ts._communityContent.pinProfile,
					action: () => togglePin(true),
				});
			}
		}

		if (appearNote.userId !== $i.id && ($i.isModerator || $i.isAdmin)) {
			menuItems.push({ type: 'link', icon: 'ti ti-user-exclamation', text: i18n.ts.moderation, to: '/admin/user/' + appearNote.userId });
		}

		if (appearNote.userId === $i.id || $i.isModerator || $i.isAdmin) {
			menuItems.push({ type: 'divider' });
			if (props.currentAntenna != null) {
				menuItems.push({
					icon: 'ti ti-trash',
					text: i18n.ts.removeFromAntenna,
					danger: true,
					action: removeFromAntenna,
				});
			}
			menuItems.push(getDeleteNoteMenu(appearNote));
		} else if (props.currentAntenna != null) {
			menuItems.push({ type: 'divider' });
			menuItems.push({
				icon: 'ti ti-trash',
				text: i18n.ts.removeFromAntenna,
				danger: true,
				action: removeFromAntenna,
			});
		}
	} else {
		addCopyActions();
	}

	const noteActions = getPluginHandlers('note_action');
	if (noteActions.length > 0) {
		menuItems.push({ type: 'divider' });

		menuItems.push(...noteActions.map(action => ({
			icon: 'ti ti-plug',
			text: action.title,
			action: () => {
				action.handler(appearNote);
			},
		})));
	}

	if (prefer.s.devMode) {
		menuItems.push({ type: 'divider' }, {
			icon: 'ti ti-hash',
			text: i18n.ts.copyNoteId,
			action: () => {
				copyToClipboard(appearNote.id);
			},
		});
	}

	if (appearNote.updatedAt && appearNote.updatedAt !== appearNote.createdAt) menuItems.push({
		text: i18n.ts._community.history,
		icon: 'ti ti-history',
		action: async () => {
			const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkNoteHistory.vue').then(module => module.default), {
				noteId: appearNote.id,
			}, { closed: () => dispose() });
		},
	});

	return menuItems;
}

const pendingReposts = new Set<string>();
const quoting = new Set<string>();
const unconfirmedReposts = new Set<string>();

export function getRenoteMenu(props: {
	note: Misskey.entities.Note;
	renoteButton: Ref<HTMLElement | null> | undefined;
	canRenote: Readonly<Ref<boolean>>;
	mock?: boolean;
}) {
	const appearNote = getAppearNote(props.note) ?? props.note;

	const normalRenoteItems: MenuItem[] = [];
	const unavailable = i18n.ts._communityViewing.sourceUnavailable;
	if (!props.canRenote.value) return { menu: [{ type: 'label', text: unavailable } satisfies MenuItem] };

	// Undo a known wrapper only. An authored quote is itself a post.
	const ownRepost = !props.mock && $i?.id === props.note.userId && Misskey.note.isPureRenote(props.note);
	if (ownRepost) {
		normalRenoteItems.push(getDeleteNoteMenu(props.note));
	} else {
		const configured = prefer.s.rememberNoteVisibility ? store.s.visibility : prefer.s.defaultNoteVisibility;
		const selected = splitAudience(configured);
		const audience = () => restrictAudience(selected.visibility, appearNote.visibility, appearNote.channel?.isSensitive ? 'home' : undefined);
		const visibility = audience();
		const directRepost = i18n.ts._communityViewing.directRepost;

		normalRenoteItems.push({
			text: visibility === 'public' ? directRepost : `${directRepost} · ${audienceLabel(selected.privateAudience ?? visibility)}`,
			icon: 'ti ti-repeat',
			action: async () => {
				if (pendingReposts.has(appearNote.id)) return;
				if (navigator.onLine === false) {
					os.toast(i18n.ts._communityRecovery.offline);
					return;
				}
				pendingReposts.add(appearNote.id);
				try {
					if (unconfirmedReposts.has(appearNote.id)) {
						const { canceled } = await os.confirm({
							type: 'warning', text: i18n.ts._community.publishUnknown, okText: directRepost,
						});
						if (canceled) return;
					}
					// A live update can invalidate the open menu or the audience shown on it.
					if (!props.canRenote.value || visibility !== audience()) {
						os.toast(props.canRenote.value ? i18n.ts.tryAgain : unavailable);
						return;
					}
					const el = props.renoteButton?.value;
					if (el && prefer.s.animation) {
						const rect = el.getBoundingClientRect();
						const x = rect.left + (el.offsetWidth / 2);
						const y = rect.top + (el.offsetHeight / 2);
						const { dispose } = os.popup(MkRippleEffect, { x, y }, {
							end: () => dispose(),
						});
					}
					if (props.mock) return;
					const localOnly = prefer.s.rememberNoteVisibility ? store.s.localOnly : prefer.s.defaultNoteLocalOnly;
					const res = await misskeyApi('notes/create', {
						localOnly: !!selected.privateAudience || !!appearNote.localOnly || localOnly,
						privateAudience: selected.privateAudience,
						visibility,
						renoteId: appearNote.id,
					});
					if (!res?.createdNote?.id || res.createdNote.renoteId !== appearNote.id) throw new Error('Invalid repost response');
					unconfirmedReposts.delete(appearNote.id);
					os.toast(i18n.ts.renoted);
					globalEvents.emit('notePosted', res.createdNote);
				} catch (error) {
					const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
					const unknown = typeof code !== 'string' || code === 'INTERNAL_ERROR';
					if (unknown) unconfirmedReposts.add(appearNote.id);
					await os.alert({ type: 'error', text: unknown ? i18n.ts._community.publishUnknown
						: code === 'RATE_LIMIT_EXCEEDED' ? i18n.ts.cannotPerformTemporaryDescription
						: code === 'NO_SUCH_RENOTE_TARGET' || code.startsWith('CANNOT_RENOTE_') ? unavailable : i18n.ts.somethingHappened });
				} finally {
					pendingReposts.delete(appearNote.id);
				}
			},
		});
	}
	if (!props.mock) normalRenoteItems.push({
		text: i18n.ts._communityViewing.quoteRepost,
		icon: 'ti ti-quote',
		action: async () => {
			if (quoting.has(appearNote.id)) return;
			if (!props.canRenote.value) {
				os.toast(unavailable);
				return;
			}
			quoting.add(appearNote.id);
			try {
				await os.post({ renote: appearNote }, props.renoteButton?.value);
			} finally {
				quoting.delete(appearNote.id);
			}
		},
	});

	return { menu: normalRenoteItems };
}
