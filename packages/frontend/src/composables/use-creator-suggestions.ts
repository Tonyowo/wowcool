/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, onActivated, onDeactivated, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import { useRelationshipRefresh } from '@/pages/user/relationship-cache.js';
import { useGlobalEvent } from '@/events.js';
import { $i } from '@/i.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { hideList, matchHiddenNote } from '@/utility/temporary-hide.js';
import { authorFilter } from '@/utility/author-filter.js';
import { checkNoteWordMute } from '@/composables/use-note.js';

export function useCreatorSuggestions(source: () => readonly string[] | null, strict: boolean | (() => boolean) = false, keepSelection = false) {
	const items = shallowRef<entities.UsersDiscoveryResponse>([]);
	const busy = ref(false);
	const error = ref(false);
	const unfollowed = ref(new Set<string>());
	const rules = hideList()?.rules;
	const people = computed(() => {
		const seen = new Set<string>();
		const eligible = items.value.filter(({ user, note, tag }) => {
			if (authorFilter.excludes(user.id) || unfollowed.value.has(user.id) || !$i || user.id === $i.id || user.isFollowing || user.hasPendingFollowRequestFromYou || user.isBlocking || user.isBlocked || user.isMuted) return false;
			const filters = rules?.value ?? [];
			if (filters.some(rule => (rule.kind === 'author' && rule.value === user.id) || (rule.kind === 'topic' && rule.value === tag))) return false;
			if (note && (matchHiddenNote(note, $i.id, filters) ||
				checkNoteWordMute(note, $i, $i.mutedWords) || checkNoteWordMute(note, $i, $i.hardMutedWords))) return false;
			if (seen.has(user.id)) return false;
			seen.add(user.id);
			return true;
		});
		// Keep every author and their post link, but avoid adjacent copies of the same teaser.
		const previews = new Set<string>();
		const repeated: typeof eligible = [];
		const unique = eligible.filter(item => {
			const { note, tag } = item;
			if (!tag || !note?.text || note.files?.length || note.cw) return true;
			const text = note.text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
			if (!text) return true;
			if (previews.has(text)) {
				repeated.push(item);
				return false;
			}
			previews.add(text);
			return true;
		});
		return [...unique, ...repeated.map(item => ({ ...item, repeatedPreview: true }))];
	});

	let active = true;
	let request: AbortController | undefined;
	const interests = computed(() => source()?.slice(0, 20) ?? null);

	async function fetchPeople(background: boolean) {
		request?.abort();
		request = undefined;
		if (!background) items.value = [];
		error.value = false;
		busy.value = false;
		const onlyInterests = typeof strict === 'function' ? strict() : strict;
		if (!$i || !active || !interests.value || (onlyInterests && !interests.value.length)) return;
		const controller = new AbortController();
		request = controller;
		const timer = window.setTimeout(() => controller.abort(), 15000);
		busy.value = !background || !items.value.length;
		try {
			const result = await misskeyApi('users/discovery', { interests: interests.value, onlyInterests, limit: 16 }, undefined, controller.signal);
			if (request !== controller) return;
			// An unblock or unmute may have happened on another device. Only a
			// current, explicit server result can clear a local exclusion.
			for (const { user } of result) {
				if (!authorFilter.excludes(user.id)) continue;
				if (user.isMuted === false) authorFilter.setMuted(user.id, false);
				if (user.isBlocking === false && user.isBlocked === false) authorFilter.setBlocked(user.id, false);
			}
			items.value = result;
		} catch {
			if (request === controller) {
				items.value = [];
				error.value = true;
			}
		} finally {
			window.clearTimeout(timer);
			if (request === controller) {
				busy.value = false;
				request = undefined;
			}
		}
	}

	function recommend() {
		return fetchPeople(false);
	}

	function drop(noteId: string) {
		if (items.value.some(item => item.note?.id === noteId)) items.value = items.value.filter(item => item.note?.id !== noteId);
	}

	function resume() {
		if (keepSelection && items.value.length > 0) return;
		if (active && !window.document.hidden) void fetchPeople(true);
	}

	function stop() {
		active = false;
		request?.abort();
		request = undefined;
		items.value = [];
	}

	watch(interests, recommend, { immediate: true });
	onDeactivated(stop);
	onActivated(() => {
		if (active) return;
		active = true;
		resume();
	});
	useGlobalEvent('noteDeleted', drop);
	useGlobalEvent('noteUpdated', note => drop(note.id));

	function excludeUser(id: string) {
		items.value = items.value.filter(item => item.user.id !== id);
		// Ignore an older response without clearing the rest of the visible batch.
		if (request) void fetchPeople(true);
	}

	useGlobalEvent('authorExcluded', excludeUser);
	// In the setup dialog the same row shows the result and lets the user undo.
	// Avoid shifting another follow button underneath a second tap.
	if (!keepSelection) {
		useGlobalEvent('followConfirmed', excludeUser);
		useGlobalEvent('followRequested', excludeUser);
		useGlobalEvent('unfollowConfirmed', id => { unfollowed.value.add(id); });
	}
	const timer = window.setInterval(() => {
		if (!request && items.value.length) resume();
	}, 120000);
	// Other sessions can change eligibility while this screen stays open.
	if ($i && !keepSelection) useRelationshipRefresh(resume, true);
	else window.document.addEventListener('visibilitychange', resume);
	onUnmounted(() => {
		stop();
		window.clearInterval(timer);
		window.document.removeEventListener('visibilitychange', resume);
	});
	return { people, busy, error, recommend };
}
