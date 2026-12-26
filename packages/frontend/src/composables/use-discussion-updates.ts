/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, onActivated, onDeactivated, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import { useGlobalEvent } from '@/events.js';
import { $i } from '@/i.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { authorFilter } from '@/utility/author-filter.js';
import { useEventVisibility } from '@/composables/use-event-visibility.js';

export function discussionLocation(row: entities.NotesDiscussionUpdatesResponse[number]) {
	return '/notes/' + row.note.id + '?comment=' + row.threadId + '&discussion=' + row.commentId;
}

// Topics and the plaza share the same reading cursor. Navigation alone never marks a reply read.
export function useDiscussionUpdates(source: () => { tags: string[]; participating?: boolean } | null) {
	const allowed = useEventVisibility();
	const items = shallowRef<entities.NotesDiscussionUpdatesResponse>([]);
	const rows = computed(() => items.value.filter(row => !authorFilter.excludes(row.note.userId) && allowed(row.note)));
	const failed = ref(false);
	const readThrough = new Map<string, string>();
	const removed = new Set<string>();
	const answered = new Set<string>();
	let request: AbortController | undefined;
	let active = true;

	function currentUpdates(updates: entities.NotesDiscussionUpdatesResponse) {
		return updates.filter(row => !removed.has(row.note.id) && !removed.has(row.threadId) && !removed.has(row.commentId) && !answered.has(row.commentId) &&
			row.commentId > (readThrough.get(row.note.id) ?? ''));
	}

	useGlobalEvent('discussionRead', (noteId, commentId) => {
		if (!active) return;
		if (request && commentId > (readThrough.get(noteId) ?? '')) readThrough.set(noteId, commentId);
		items.value = items.value.filter(row => row.note.id !== noteId || row.commentId > commentId);
	});

	function remove(id: string) {
		if (request) removed.add(id);
		items.value = items.value.filter(row => ![row.note.id, row.threadId, row.commentId].includes(id));
	}

	useGlobalEvent('noteDeleted', remove);
	useGlobalEvent('notePosted', note => {
		if (!note?.replyId || note.userId !== $i?.id) return;
		if (request) answered.add(note.replyId);
		items.value = items.value.filter(row => row.commentId !== note.replyId);
	});
	useGlobalEvent('authorExcluded', id => {
		items.value = items.value.filter(row => row.note.userId !== id);
		// The actor behind a nested reply may differ from the post author.
		if (source()?.participating) {
			items.value = [];
			void load();
		}
	});
	useGlobalEvent('noteUpdated', note => {
		const present = items.value.some(row => row.note.id === note.id);
		remove(note.id);
		if (present) void load();
	});

	async function load() {
		request?.abort();
		const params = source();
		if (!active || !params) return;
		const controller = request = new AbortController();
		const timer = window.setTimeout(() => controller.abort(), 15000);
		failed.value = false;
		try {
			const result = await misskeyApi('notes/discussion-updates', params, undefined, controller.signal);
			if (request === controller && !controller.signal.aborted) items.value = currentUpdates(result);
		} catch {
			if (request === controller) failed.value = true;
		} finally {
			window.clearTimeout(timer);
			if (request === controller) {
				request = undefined;
				removed.clear();
				answered.clear();
				readThrough.clear();
			}
		}
	}

	function clear() {
		request?.abort();
		request = undefined;
		removed.clear();
		answered.clear();
		readThrough.clear();
		items.value = [];
		failed.value = false;
	}

	watch(() => JSON.stringify(source()), () => {
		clear();
		void load();
	}, { immediate: true });
	onDeactivated(() => {
		active = false;
		clear();
	});
	onUnmounted(clear);
	onActivated(() => {
		if (active) return;
		active = true;
		void load();
	});
	return { rows, failed, load };
}
