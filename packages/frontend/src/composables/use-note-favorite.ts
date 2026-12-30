/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, reactive } from 'vue';
import type { ObjectDirective } from 'vue';
import { claimAchievement } from '@/utility/achievements.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { onAppResume } from '@/utility/app-resume.js';
import { globalEvents } from '@/events.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';

const known = reactive(new Map<string, boolean>());
const pending = reactive(new Set<string>());
const visible = new Map<Element, string>();
const observed = new Map<Element, string>();
const queued = new Set<string>();
const checkedAt = new Map<string, number>();
const reads = new Map<string, symbol>();
let observer: IntersectionObserver | undefined;
let timer: number | undefined;
let poll: number | undefined;
let stopResume: (() => void) | undefined;

function isOffline(): boolean {
	return navigator.onLine === false;
}

function forgetFavorite(id: string) {
	known.delete(id);
	checkedAt.delete(id);
}

function rememberFavorite(id: string, saved: boolean) {
	known.delete(id);
	known.set(id, saved);
	checkedAt.set(id, performance.now());
	if (known.size > 500) {
		forgetFavorite(known.keys().next().value!);
	}
}

async function fetchBatch(noteIds: string[]) {
	const ticket = Symbol();
	for (const id of noteIds) reads.set(id, ticket);
	try {
		const result = await misskeyApi('notes/favorites/statuses', { noteIds });
		// An empty list is valid. A response for a different batch must not clear saved items.
		if (!Array.isArray(result) || result.some(id => !noteIds.includes(id))) throw new Error('Invalid favorite statuses');
		const saved = new Set(result);
		for (const id of noteIds) {
			if (reads.get(id) !== ticket) continue;
			const previous = known.get(id);
			rememberFavorite(id, saved.has(id));
			if (previous != null && previous !== saved.has(id)) globalEvents.emit('favoriteChanged', id, saved.has(id));
		}
	} catch {
		for (const id of noteIds) {
			if (reads.get(id) === ticket) checkedAt.delete(id);
		}
	} finally {
		for (const id of noteIds) {
			if (reads.get(id) === ticket) reads.delete(id);
		}
	}
}

function queue(id: string, refresh = false) {
	// Ignore quick re-entries, but always revalidate on focus and periodic refresh.
	const last = checkedAt.get(id);
	if (!refresh && (reads.has(id) || (last != null && known.has(id) && performance.now() - last < 15000))) return;
	if (pending.has(id) || window.document.hidden || isOffline()) return;
	queued.add(id);
	if (timer != null) return;
	timer = window.setTimeout(() => {
		timer = undefined;
		const ids = new Set([...queued].filter(id => !pending.has(id)));
		queued.clear();
		// Connectivity can change during the batch delay. Resume refreshes visible notes.
		if (isOffline() || window.document.hidden || !ids.size) return;
		// Fill a small batch with mounted cards, never the whole paginated feed.
		// The visible set alone drives periodic and cross-device refreshes.
		let remaining = 48;
		for (const [el, id] of observed) {
			if (refresh || ids.size >= 10 || remaining-- === 0) break;
			if (!el.isConnected || pending.has(id) || reads.has(id) || ids.has(id)) continue;
			const last = checkedAt.get(id);
			if (last == null) ids.add(id);
		}
		const batch = [...ids];
		for (let i = 0; i < batch.length; i += 100) void fetchBatch(batch.slice(i, i + 100));
	}, 60);
}

function refreshVisible() {
	for (const id of visible.values()) queue(id, true);
}

// Only the signed-in favorite buttons bind this directive. One observer covers
// both the cached timeline and the current detail page.
export const vObserveFavorite: ObjectDirective<HTMLElement, string> = {
	mounted(el, { value }) {
		if (!observed.size) {
			stopResume = onAppResume(refreshVisible);
			poll = window.setInterval(refreshVisible, 60000);
		}
		observed.set(el, value);
		if (typeof window.IntersectionObserver === 'undefined') {
			visible.set(el, value);
			queue(value);
			return;
		}
		observer ??= new IntersectionObserver(entries => {
			for (const entry of entries) {
				const id = observed.get(entry.target);
				if (id && entry.isIntersecting) {
					visible.set(entry.target, id);
					queue(id);
				} else {
					visible.delete(entry.target);
				}
			}
		}, { rootMargin: '240px' });
		observer.observe(el);
	},
	beforeUnmount(el) {
		observer?.unobserve(el);
		observed.delete(el);
		visible.delete(el);
		if (observed.size) return;
		stopResume?.();
		stopResume = undefined;
		window.clearInterval(poll);
		window.clearTimeout(timer);
		timer = undefined;
		queued.clear();
		reads.clear();
		observer?.disconnect();
		observer = undefined;
	},
};

export async function changeFavorite(noteId: string, requested?: boolean, addToClip?: () => void) {
	if (pending.has(noteId)) return;
	if (isOffline()) {
		os.toast(i18n.ts._communityRecovery.offline, undefined, 'favorite:' + noteId);
		return;
	}
	pending.add(noteId);
	reads.delete(noteId);
	queued.delete(noteId);
	try {
		let save = requested;
		if (save == null) {
			const current = known.get(noteId) ?? (await misskeyApi('notes/state', { noteId })).isFavorited;
			if (typeof current !== 'boolean') throw new Error('Invalid favorite state');
			rememberFavorite(noteId, current);
			save = !current;
		}
		try {
			await misskeyApi(save ? 'notes/favorites/create' : 'notes/favorites/delete', { noteId });
		} catch (err) {
			// Another device may have completed the same operation.
			if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' && err.code !== 'INTERNAL_ERROR') {
				if (err.code !== (save ? 'ALREADY_FAVORITED' : 'NOT_FAVORITED')) throw err;
			} else {
				// An interrupted response is ambiguous. Read back once, never replay the write.
				if (isOffline()) throw err;
				const state = await misskeyApi('notes/state', { noteId }, undefined, AbortSignal.timeout(10000));
				if (typeof state?.isFavorited !== 'boolean') throw err;
				if (state.isFavorited !== save) {
					rememberFavorite(noteId, state.isFavorited);
					throw err;
				}
			}
		}
		rememberFavorite(noteId, save);
		globalEvents.emit('favoriteChanged', noteId, save);
		if (save) claimAchievement('noteFavorited1');
		os.toast(save ? i18n.ts._community.savedPrivate : i18n.ts._community.removedPrivate,
			save
				? (addToClip ? { label: i18n.ts._communityContent.addCollection, run: addToClip } : undefined)
				: { label: i18n.ts._communitySafety.undo, run: () => changeFavorite(noteId, true, addToClip) },
			'favorite:' + noteId);
	} catch {
		// Keep the last confirmed value until a fresh read succeeds.
		checkedAt.delete(noteId);
		os.toast(i18n.ts._communityContent.favoriteFailed, undefined, 'favorite:' + noteId);
	} finally {
		pending.delete(noteId);
	}
}

export function useNoteFavorite(noteId: string, initiallySaved = false, addToClip?: () => void) {
	if (initiallySaved && !pending.has(noteId) && !known.has(noteId)) {
		rememberFavorite(noteId, true);
		checkedAt.delete(noteId);
	}
	return {
		saved: computed(() => known.get(noteId)),
		saving: computed(() => pending.has(noteId)),
		saveNote: () => changeFavorite(noteId, undefined, addToClip),
	};
}
