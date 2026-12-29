/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, reactive } from 'vue';
import type { entities } from 'misskey-js';
import { noteEvents } from '@/composables/use-note-capture.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { globalEvents } from '@/events.js';
import { prefer } from '@/preferences.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import * as sound from '@/utility/sound.js';

// A card, its reaction chips and an open detail page share the same write lock.
const pending = reactive(new Set<string>());

function comparable(value: string) {
	return value.replace('@.', '').replace(/[\ufe0e\ufe0f]/g, '');
}

function confirmsRemoval(note: entities.Note): boolean {
	// notes/show omits myReaction when the viewer has no reaction, even if others do.
	// Check the whole reaction summary before trusting an omitted field.
	if (note.myReaction !== undefined) return note.myReaction === null;
	if (note.reactionCount === 0) return true;
	if (!note.reactions || typeof note.reactions !== 'object' || Array.isArray(note.reactions)) return false;
	const counts = Object.values(note.reactions);
	return counts.length > 0 && counts.every(count => Number.isSafeInteger(count) && count > 0) &&
		counts.reduce((total, count) => total + count, 0) === note.reactionCount;
}

async function writeReaction(noteId: string, reaction: string | null) {
	try {
		if (reaction) {
			// The server validates the new reaction before replacing the old one.
			await misskeyApi('notes/reactions/create', { noteId, reaction, rejectFallback: true });
		} else {
			await misskeyApi('notes/reactions/delete', { noteId });
		}
	} catch (error) {
		const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
		if (!reaction && code === 'NOT_REACTED') return;
		if (typeof code === 'string' && code !== 'INTERNAL_ERROR' && code !== 'ALREADY_REACTED') throw error;
		if (navigator.onLine === false) throw error;
		// A lost response may follow a successful write. Verify once without replaying it.
		const note = await misskeyApi('notes/show', { noteId }, undefined, AbortSignal.timeout(10000));
		if (note?.id !== noteId || note.isHidden || note.deletedAt) throw error;
		if (reaction) {
			if (!note.myReaction || comparable(note.myReaction) !== comparable(reaction)) throw error;
		} else if (!confirmsRemoval(note)) {
			throw error;
		}
	}
}

export function useNoteReaction(noteId: string, current: () => string | null | undefined) {
	const likePending = computed(() => pending.has(noteId));

	async function submit(reaction: string | null, mock?: (reaction: string) => void) {
		if (!$i || pending.has(noteId)) return false;
		if (!mock && navigator.onLine === false) {
			os.toast(i18n.ts._communityRecovery.offline, undefined, 'reaction:' + noteId);
			return false;
		}
		const userId = $i.id;
		pending.add(noteId);
		try {
			const previous = current();
			const same = previous && reaction && comparable(previous) === comparable(reaction);
			if (reaction && (previous || prefer.s.confirmOnReact)) {
				const emoji = reaction.replace('@.', '');
				const text = same ? i18n.ts.cancelReactionConfirm : previous
					? (reaction === '❤' ? i18n.ts._community.switchReaction : i18n.tsx._community.switchEmoji({ emoji }))
					: i18n.tsx.reactAreYouSure({ emoji });
				if ((await os.confirm({ type: 'question', text })).canceled) return false;
			}
			if (current() !== previous) return false;
			if (same) reaction = null;
			if (mock) {
				if (previous) mock(previous);
				if (reaction) mock(reaction);
				return false;
			}

			if (!reaction && !previous) return false;
			await writeReaction(noteId, reaction);
			if (reaction) {
				const latest = current();
				if (latest === previous || latest == null) {
					if (previous && latest === previous) noteEvents.emit(`unreacted:${noteId}`, { userId, reaction: previous });
					noteEvents.emit(`reacted:${noteId}`, { userId, reaction });
				} else if (comparable(latest) !== comparable(reaction)) {
					return false;
				}
				globalEvents.emit('myReactionChanged', noteId, reaction);
				sound.playMisskeySfx('reaction');
				return true;
			} else if (previous) {
				if (current() && current() !== previous) return false;
				globalEvents.emit('myReactionChanged', noteId, null);
				if (current() === previous) noteEvents.emit(`unreacted:${noteId}`, { userId, reaction: previous });
			}
			return false;
		} catch (error) {
			const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
			const text = code === 'REACTION_UNAVAILABLE' ? i18n.ts._communityContent.reactionUnavailable
				: code === 'RATE_LIMIT_EXCEEDED' ? i18n.ts.cannotPerformTemporaryDescription
				: navigator.onLine === false ? i18n.ts._communityRecovery.offline : i18n.ts.somethingHappened;
			await os.alert({ type: 'error', text });
			return false;
		} finally {
			pending.delete(noteId);
		}
	}

	return { likePending, submit };
}
