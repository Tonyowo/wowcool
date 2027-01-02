/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { shallowRef } from 'vue';
import type * as Misskey from 'misskey-js';
import type { PollEditorModelValue } from '@/components/MkPollEditor.vue';
import { genId } from '@/utility/id.js';
import { miLocalStorage } from '@/local-storage.js';

export type StoredDrafts = {
	[key: string]: {
		updatedAt: string;
		ownerId?: string;
		channelId?: string;
		replyId?: string;
		renoteId?: string;
		data: {
			text: string;
			essayTitle?: string;
			attachedWorks?: { id: string; title: string; autoTopic?: string }[];
			hashtags?: string;
			useCw: boolean;
			cw: string | null;
			visibility: 'public' | 'home' | 'followers' | 'specified';
			localOnly: boolean;
			files: Misskey.entities.DriveFile[];
			poll: PollEditorModelValue | null;
			privateAudience?: Misskey.entities.Note['privateAudience'];
			visibleUserIds?: string[];
			quoteId: string | null;
			reactionAcceptance: 'likeOnly' | 'likeOnlyForRemote' | 'nonSensitiveOnly' | 'nonSensitiveOnlyForLocalLikeOnlyForRemote' | null;
			scheduledAt: number | null;
			publishUnknown?: boolean;
			publicationId?: string;
			editRevision?: number;
			cloudRevision?: number;
			confirmAuthor?: boolean;
		};
	};
};

export function readDrafts(): StoredDrafts {
	return miLocalStorage.getItemAsJson('drafts') ?? {};
}

// The storage event only reaches *other* windows.
export const deviceDraftChanges = shallowRef(0);
export const cloudDraftChanges = shallowRef(0);

export function storeDrafts(drafts: StoredDrafts) {
	miLocalStorage.setItemAsJson('drafts', drafts);
	deviceDraftChanges.value++;
}

function originalKey(key: string) {
	return key.replace(/^copy:[a-z0-9]+:/, '');
}

// Each open composer owns the specific version it restored, not every
// future draft under that key. Keep diverging edits in separate slots.
export function createDraftSession() {
	let slot: { key: string; updatedAt: string } | undefined;

	function restored(key: string, draft: StoredDrafts[string] | undefined) {
		slot = draft && { key, updatedAt: draft.updatedAt };
	}

	// A second editor must not silently turn the first one's
	// in-flight or already published draft into a fresh, sendable copy.
	function requiresReview(key: string, drafts = readDrafts()) {
		// Cloud drafts have no local slot until the first edit or send.
		if (!slot && key.startsWith('cloud:')) {
			const data = drafts[key]?.data;
			return !!(data?.publicationId || data?.publishUnknown);
		}
		if (!slot || originalKey(slot.key) !== originalKey(key)) return false;
		const current = drafts[slot.key];
		return !current || current.updatedAt !== slot.updatedAt || !!(current.data.publicationId || current.data.publishUnknown);
	}

	function write(key: string, draft: Omit<StoredDrafts[string], 'updatedAt'> | null, drafts = readDrafts()) {
		const sameSource = slot && originalKey(slot.key) === originalKey(key);
		const unchanged = slot && drafts[slot.key]?.updatedAt === slot.updatedAt;
		let target = slot && sameSource ? slot.key : key;
		if (!draft) {
			if (unchanged && sameSource) {
				delete drafts[target];
				storeDrafts(drafts);
				slot = undefined;
			}
			return target;
		}

		if (drafts[target] && !(unchanged && sameSource)) {
			// Contact drafts must only be resumed from the original recipient.
			if (target.startsWith('contact:')) throw new Error('Contact draft changed');
			do {
				target = `copy:${genId()}:${originalKey(key)}`;
			} while (drafts[target]);
		}
		// A new cloud id replaces only the local version we actually uploaded.
		if (slot && unchanged && !sameSource && key.startsWith('cloud:')) delete drafts[slot.key];
		const previous = Date.parse(drafts[target]?.updatedAt);
		const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(previous) ? previous + 1 : 0)).toISOString();
		drafts[target] = { ...draft, updatedAt };
		storeDrafts(drafts);
		restored(target, drafts[target]);
		return target;
	}

	return { restored, write, requiresReview };
}

// Apply the same summary policy to device, scheduled and cloud drafts.
export function hideDraftPreview(data: Pick<Misskey.entities.NoteDraft, 'visibility' | 'privateAudience' | 'text'>) {
	return !!data.privateAudience || data.visibility === 'followers' || data.visibility === 'specified' || !!data.text?.includes('$[replyVisible');
}

export function getDeviceDrafts(drafts: StoredDrafts, userId: string) {
	return Object.entries(drafts).flatMap(([key, draft]) => {
		if (typeof draft?.updatedAt !== 'string' || typeof draft.data?.text !== 'string' || (draft.ownerId != null && draft.ownerId !== userId)) return [];
		// Legacy edit keys lack an owner. Never expose them in another account's draft list.
		const source = originalKey(key);
		const edit = /^edit:([^:]+)$/.exec(source);
		// Review shares have both a work id and a version before the account id.
		const review = /^kuping:[^:]+:[^:]+:([^:]+)$/.exec(source);
		const match = /^(?:channel:([^:]+?))?(note|quick|reply|renote|cloud|topic|essay|subtitle):(?:([^:]+):)?([^:]+)$/.exec(source);
		const owner = edit ? draft.ownerId : review?.[1] ?? match?.[4];
		if (owner !== userId) return [];
		if (match && (match[2] === 'note' || match[2] === 'quick') !== (match[3] == null)) return [];
		const { data } = draft;
		const hidden = data.useCw || hideDraftPreview(data);
		const first = data.files?.[0];
		if (!data.text?.trim() && !data.hashtags?.trim() && !data.cw?.trim() && !data.files?.length && !data.poll && !data.quoteId && !data.publishUnknown) return [];
		const replyId = draft.replyId ?? (match?.[2] === 'reply' ? match[3] : undefined);
		const renoteId = draft.renoteId ?? (match?.[2] === 'renote' ? match[3] : undefined);
		return [{
			key, updatedAt: draft.updatedAt, editId: edit?.[1], replyId, renoteId,
			cloudId: match?.[2] === 'cloud' ? match[3] : undefined,
			channelId: draft.channelId ?? match?.[1],
			preview: hidden ? null : data.text.trim(),
			visibility: data.visibility,
			privateAudience: data.privateAudience,
			hashtags: hidden ? undefined : data.hashtags,
			cover: !hidden && first?.type?.startsWith('image/') && !first.isSensitive ? first : undefined,
		}];
	}).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function isRestorableDraft(draft: Misskey.entities.NoteDraft, accountId: string) {
	return draft.userId === accountId && !draft.isActuallyScheduled
		&& (!draft.replyId || (draft.reply?.id === draft.replyId && !draft.reply.isHidden))
		&& (!draft.renoteId || (draft.renote?.id === draft.renoteId && !draft.renote.isHidden))
		&& (!draft.channelId || draft.channel?.id === draft.channelId);
}

export async function chooseDraftSource(draft: Misskey.entities.NoteDraft, confirmLocal: () => Promise<boolean>) {
	const saved = readDrafts()[`cloud:${draft.id}:${draft.userId}`];
	const copy = saved?.ownerId === draft.userId ? saved : undefined;
	const identical = copy != null && matchesCloudDraft(copy, draft);
	const local = copy && !identical && await confirmLocal() ? copy : undefined;
	// Choosing the server version must not give the editor ownership of unsynced
	// changes or bypass a pending publication check for the same draft.
	return {
		local,
		baseline: identical ? copy : local,
		publishUnknown: !!(copy?.data.publishUnknown || copy?.data.publicationId),
	};
}

export function matchesCloudTargets(copy: StoredDrafts[string], draft: Misskey.entities.NoteDraft) {
	return (copy.channelId ?? null) === (draft.channelId ?? null)
		&& (copy.replyId ?? null) === (draft.replyId ?? null)
		&& (copy.renoteId ?? copy.data.quoteId ?? null) === (draft.renoteId ?? null)
		&& (copy.data.quoteId == null || copy.data.quoteId === draft.renoteId);
}

// Saving to the cloud also writes a device copy. A revision alone does not
// prove equality because further edits on this device keep that revision.
export function matchesCloudDraft(copy: StoredDrafts[string], draft: Misskey.entities.NoteDraft): boolean {
	const data = copy.data;
	if (copy.ownerId !== draft.userId || !Number.isSafeInteger(draft.revision) || draft.revision < 1 || data?.cloudRevision !== draft.revision) return false;
	// Preserve the choice for an unfinished publish or device-specific editor state.
	if (data.confirmAuthor || data.publishUnknown || data.publicationId || data.editRevision != null || data.essayTitle || data.poll || draft.poll) return false;
	const recipients = data.visibleUserIds ?? [];
	return matchesCloudTargets(copy, draft)
		&& data.text === (draft.text ?? '')
		&& (data.hashtags ?? '') === (draft.hashtag ?? '')
		&& data.useCw === (draft.cw != null) && data.cw === draft.cw
		&& data.visibility === draft.visibility && data.privateAudience === draft.privateAudience
		&& data.localOnly === draft.localOnly && data.reactionAcceptance === draft.reactionAcceptance
		&& data.scheduledAt === draft.scheduledAt && !draft.isActuallyScheduled
		&& recipients.length === draft.visibleUserIds.length && recipients.every((id, i) => id === draft.visibleUserIds[i])
		&& data.files?.length === draft.fileIds.length && data.files.every((file, i) => file?.id === draft.fileIds[i]);
}
