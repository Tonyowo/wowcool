/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type * as Misskey from 'misskey-js';
import type { PollEditorModelValue } from '@/components/MkPollEditor.vue';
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

export function getDeviceDrafts(drafts: StoredDrafts, userId: string) {
	return Object.entries(drafts).flatMap(([key, draft]) => {
		if (typeof draft?.updatedAt !== 'string' || typeof draft.data?.text !== 'string' || (draft.ownerId != null && draft.ownerId !== userId)) return [];
		// Legacy edit keys lack an owner. Never expose them in another account's draft list.
		const edit = /^edit:([^:]+)$/.exec(key);
		const match = /^(?:channel:([^:]+?))?(note|quick|reply|renote|cloud|topic|essay|subtitle):(?:([^:]+):)?([^:]+)$/.exec(key);
		if (edit ? draft.ownerId !== userId : !match || match[4] !== userId) return [];
		if (match && (match[2] === 'note' || match[2] === 'quick') !== (match[3] == null)) return [];
		const { data } = draft;
		const hidden = data.useCw || data.text.includes('$[replyVisible') || data.visibility === 'specified';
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

// Saving to the cloud also writes a device copy. A revision alone does not
// prove equality because further edits on this device keep that revision.
export function matchesCloudDraft(copy: StoredDrafts[string], draft: Misskey.entities.NoteDraft): boolean {
	const data = copy.data;
	if (copy.ownerId !== draft.userId || !Number.isSafeInteger(draft.revision) || draft.revision < 1 || data?.cloudRevision !== draft.revision) return false;
	// Preserve the choice for an unfinished publish or device-specific editor state.
	if (data.confirmAuthor || data.publishUnknown || data.publicationId || data.editRevision != null || data.essayTitle || data.poll || draft.poll) return false;
	const recipients = data.visibleUserIds ?? [];
	return (copy.channelId ?? null) === draft.channelId
		&& (copy.replyId ?? null) === draft.replyId
		&& (copy.renoteId ?? data.quoteId) === draft.renoteId
		&& (data.quoteId == null || data.quoteId === draft.renoteId)
		&& data.text === (draft.text ?? '')
		&& (data.hashtags ?? '') === (draft.hashtag ?? '')
		&& data.useCw === (draft.cw != null) && data.cw === draft.cw
		&& data.visibility === draft.visibility && data.privateAudience === draft.privateAudience
		&& data.localOnly === draft.localOnly && data.reactionAcceptance === draft.reactionAcceptance
		&& data.scheduledAt === draft.scheduledAt && !draft.isActuallyScheduled
		&& recipients.length === draft.visibleUserIds.length && recipients.every((id, i) => id === draft.visibleUserIds[i])
		&& data.files?.length === draft.fileIds.length && data.files.every((file, i) => file?.id === draft.fileIds[i]);
}
