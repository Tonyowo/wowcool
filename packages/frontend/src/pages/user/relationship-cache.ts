/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue';
import type { entities } from 'misskey-js';
import { onAppResume } from '@/utility/app-resume.js';
import { useStream } from '@/stream.js';

// Losing a follow-back revokes friends-only posts even when the viewer still follows.
export function profileContentKey(user: Pick<entities.UserDetailed, 'isFollowing' | 'isFollowed' | 'isBlocked' | 'isBlocking'> | null) {
	const follows = user?.isFollowing === true;
	return [follows, follows && user?.isFollowed === true, user?.isBlocked === true, user?.isBlocking === true].join(':');
}

const revision = ref(0);

export function invalidateRelationships() {
	revision.value++;
}

// RouterView retains a separate instance for each relationship tab. Keep the
// scroll position and loaded pages unless a relationship actually changed.
export function useRelationshipRefresh(refresh: () => void, live = false, contentOnly = false) {
	let active = true;
	let dirty = false;
	let timer: number | undefined;
	const stream = useStream();
	const connection = stream.useChannel('main');

	function flush() {
		window.clearTimeout(timer);
		if (!active || !dirty) return;
		dirty = false;
		refresh();
	}

	function mark() {
		dirty = true;
		if (live && active) {
			window.clearTimeout(timer);
			timer = window.setTimeout(flush, 150);
		}
	}

	watch(revision, mark, { flush: 'sync' });
	connection.on('follow', mark);
	connection.on('unfollow', mark);
	connection.on('followed', mark);
	connection.on('relationshipsChanged', mark);
	if (!contentOnly) {
		connection.on('followRequestResolved', mark);
		connection.on('receiveFollowRequest', mark);
	}

	// Resubscribe before reading changes missed while disconnected.
	let interrupted = stream.state === 'reconnecting';

	function disconnect() {
		interrupted = true;
	}

	function subscribed({ id }: { id: string }) {
		if (!interrupted || id !== connection.id) return;
		interrupted = false;
		mark();
	}

	stream.on('_disconnected_', disconnect);
	stream.on('connected', subscribed);
	if (live && !contentOnly) onUnmounted(onAppResume(mark));
	onUnmounted(() => {
		window.clearTimeout(timer);
		stream.off('_disconnected_', disconnect);
		stream.off('connected', subscribed);
		connection.dispose();
	});
	onDeactivated(() => {
		active = false;
		window.clearTimeout(timer);
	});
	onActivated(() => {
		active = true;
		flush();
	});
}
