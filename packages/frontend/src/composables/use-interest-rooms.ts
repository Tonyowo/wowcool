/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Ref } from 'vue';
import { computed, inject, onActivated, onDeactivated, ref, shallowRef, watch, watchEffect } from 'vue';
import type { entities } from 'misskey-js';
import { parseEpisode } from '@/utility/watchlist.js';
import { roomTopic, seasonFamily, seriesRoomTopic } from '@/utility/community-topics.js';
import { hiddenTopics } from '@/composables/use-search-suggestions.js';
import { DI } from '@/di.js';
import { $i } from '@/i.js';
import { useGlobalEvent } from '@/events.js';
import { roomJoinBlock } from '@/pages/chat/room-join-cta.js';
import { i18n } from '@/i18n.js';
import { authorFilter } from '@/utility/author-filter.js';
import { misskeyApi } from '@/utility/misskey-api.js';

function isVisibleRoom(room: entities.ChatRoom) {
	if (room.discoverability !== 'public' || room.isPaused || !room.name.trim() || authorFilter.excludes(room.ownerId)) return false;
	if (/^(?:test|测试|測試)(?:群|群聊|组|組|room)?[\s_0-9-]*$/iu.test(room.name.trim())) return false;
	// A capacity limit prevents joining, not opening an existing conversation.
	if (room.isJoined || room.ownerId === $i?.id) return true;
	return !roomJoinBlock(room) && (room.invitationExists || (room.allowJoinRequest && room.joinPolicy !== 'invite_only'));
}

export function roomStatus(room: entities.ChatRoom) {
	const labels = i18n.ts._communityLayout;
	if (room.isJoined || room.ownerId === $i?.id) return labels.joinedRoom;
	if (room.invitationExists) return labels.inviteRoom;
	if (room.joinRequestExists) return labels.pendingRoom;
	return labels.requestRoom;
}

// Search also matches substrings of descriptions. Only link an explicit title or a full group name.
export function roomMatchesTopic(name: string, tag: string) {
	const title = tag.trim().normalize('NFKC').toLowerCase();
	if ([...title].length < 2 || parseEpisode(title)) return false;
	const group = name.trim().normalize('NFKC').toLowerCase();
	const subject = group.replace(/^哇酷\s*/u, '').replace(/\s*(?:交流|同好|讨论|討論)群$/u, '').trim();
	// Allow broad hobbies in club names, but never infer a work or season by substring.
	if (/^(?:摄影|攝影|绘画|繪畫|插画|插畫|音乐|音樂|手作|cosplay)$/u.test(title) &&
		(group.endsWith(title + '社') || subject.endsWith(title))) return true;
	return group === title || subject === title || subject === '《' + title + '》' || subject === title + '影视';
}

export function applyRoomUpdate(room: entities.ChatRoom, patch: Partial<entities.ChatRoom>) {
	const updated = { ...room, ...patch };
	// Join/leave signals may arrive twice, with or without the server's count.
	if (patch.memberCount == null && patch.isJoined != null && patch.isJoined !== !!room.isJoined) {
		updated.memberCount = Math.max(1, room.memberCount + (patch.isJoined ? 1 : -1));
	}
	return updated;
}

export function useRoomUpdates(updateRoom: (id: string, patch: Partial<entities.ChatRoom> | null) => void) {
	useGlobalEvent('chatRoomUpdated', ({ roomId, patch }) => updateRoom(roomId, patch));
	useGlobalEvent('chatJoinRequestResolved', ({ roomId, accepted }) => updateRoom(roomId, { isJoined: accepted, joinRequestExists: false }));
	useGlobalEvent('chatHomeInvalidated', ({ roomId, reason }) => {
		if (roomId && reason === 'room-left') updateRoom(roomId, { isJoined: false });
		if (roomId && reason === 'room-deleted') updateRoom(roomId, null);
	});
}

function useRoomCandidates(source: () => boolean | string | null | undefined, loading: Ref<boolean>) {
	const candidates = shallowRef<entities.ChatRoom[]>([]);
	// Events may arrive before the directory. Replay them in order over the snapshot.
	let pending: Map<string, (Partial<entities.ChatRoom> | null)[]> | undefined;

	watch(source, async (enabled, _, onCleanup) => {
		candidates.value = [];
		loading.value = false;
		if (!enabled || !$i) return;
		const viewer = $i.id;
		const tag = typeof enabled === 'string' ? enabled : null;
		if (tag != null && (tag.length > 100 || [...tag].length < 2 || parseEpisode(tag))) return;
		loading.value = true;
		const controller = new AbortController();
		pending = new Map();
		const changes = pending;
		// On timeout use whichever source responded. Navigation invalidates both.
		const timer = window.setTimeout(() => controller.abort(), 8000);
		onCleanup(() => {
			window.clearTimeout(timer);
			pending = undefined;
			controller.abort();
		});
		// Only the general sidebar includes the viewer's own groups.
		const [directory, owned] = await Promise.all([
			misskeyApi('chat/rooms/discover', tag ? { limit: 8, query: tag } : { limit: 30 }, undefined, controller.signal).catch(() => []),
			tag ? [] : misskeyApi('chat/rooms/owned', { limit: 12 }, undefined, controller.signal).catch(() => []),
		]);
		window.clearTimeout(timer);
		if (pending !== changes) return;
		loading.value = false;
		pending = undefined;
		if ($i?.id !== viewer) return;
		const merged = new Map(directory.map(room => [room.id, room]));
		for (const room of owned) {
			if (room.ownerId === viewer) merged.set(room.id, room);
		}
		for (const [id, patches] of changes) {
			for (const patch of patches) {
				const room = merged.get(id);
				if (!room || !patch) {
					merged.delete(id);
					break;
				}
				merged.set(id, applyRoomUpdate(room, patch));
			}
		}
		candidates.value = [...merged.values()].filter(room => room.discoverability === 'public');
	}, { immediate: true });

	function updateRoom(roomId: string, patch: Partial<entities.ChatRoom> | null) {
		if (pending) {
			const changes = pending.get(roomId) ?? [];
			changes.push(patch);
			pending.set(roomId, changes);
			return;
		}
		if (!candidates.value.some(room => room.id === roomId)) return;
		candidates.value = patch
			? candidates.value.map(room => room.id === roomId ? applyRoomUpdate(room, patch) : room)
			: candidates.value.filter(room => room.id !== roomId);
	}

	useRoomUpdates(updateRoom);
	useGlobalEvent('authorExcluded', id => {
		candidates.value = candidates.value.filter(room => room.ownerId !== id);
	});

	return computed(() => candidates.value.filter(isVisibleRoom));
}

export function useInterestRooms(source: () => boolean | string | null | undefined, loading = ref(false), series?: () => string | null | undefined) {
	const related = inject(DI.relatedRoomIds, null);
	const exactLoading = ref(false);
	const parentLoading = ref(false);
	const candidates = useRoomCandidates(source, exactLoading);
	const exact = computed(() => {
		const tag = source();
		return typeof tag === 'string' ? candidates.value.filter(room => roomMatchesTopic(room.name, tag)) : [];
	});
	// Resolving an edition must not restart the exact query or hide matching groups.
	const excluded = ref<string[]>(series && $i ? hiddenTopics() : []);
	if (series) useGlobalEvent('communityTopicPreferencesChanged', () => { excluded.value = hiddenTopics(); });
	// null means there is no match. Only topic-only searches may request a
	// lookup (undefined), after the tag exists and no exact group was found.
	const lookup = ref<string | null>(null);
	const lookupLoading = ref(false);
	const candidate = computed(() => {
		const tag = source();
		if (typeof tag !== 'string' || !tag || tag.length > 100 || parseEpisode(tag) || exactLoading.value || exact.value.length) return null;
		if (!series || excluded.value.includes(tag)) return null;
		const known = series();
		if (known !== undefined) return known && !excluded.value.includes(known) ? { family: known } : null;
		const family = seasonFamily(tag);
		return family && !excluded.value.includes(family) ? { query: tag } : null;
	});
	watch(() => candidate.value?.query, async (query, _, cleanup) => {
		lookup.value = null;
		lookupLoading.value = !!query;
		if (!query) return;
		const controller = new AbortController();
		const timer = window.setTimeout(() => controller.abort(), 5000);
		let current = true;
		cleanup(() => {
			current = false;
			controller.abort();
			window.clearTimeout(timer);
		});
		try {
			const rows = await misskeyApi('works/search', { query, limit: 2 }, undefined, controller.signal);
			if (current && !controller.signal.aborted && rows.length === 1 && rows[0].tag === query) {
				lookup.value = seriesRoomTopic(query, rows[0]);
			}
		} catch { /* An unavailable catalogue must not block topic results. */ } finally {
			window.clearTimeout(timer);
			if (current) lookupLoading.value = false;
		}
	}, { immediate: true });
	const parent = computed(() => candidate.value?.family ?? (candidate.value?.query ? lookup.value : null));
	const relatives = series ? useRoomCandidates(() => parent.value ? '《' + parent.value + '》' : null, parentLoading) : null;
	watchEffect(() => { loading.value = exactLoading.value || lookupLoading.value || parentLoading.value; }, { flush: 'sync' });
	const rooms = computed(() => {
		const key = source();
		if (!key) return [];
		if (typeof key !== 'string') return candidates.value.filter(room => !related?.value.includes(room.id)).sort((a, b) => b.memberCount - a.memberCount);
		const fallback = parent.value;
		const rows = fallback && relatives ? relatives.value.filter(room => roomTopic(room.name) === fallback) : exact.value.slice();
		return rows.sort((a, b) => Number(!!b.isJoined) - Number(!!a.isJoined) || b.memberCount - a.memberCount).slice(0, 2);
	});

	// Only the active search or topic panel owns these two slots. A cached
	// page finishing a request must not hide groups in another view.
	if (related) {
		const active = ref(true);
		onActivated(() => { active.value = true; });
		onDeactivated(() => { active.value = false; });
		watchEffect(cleanup => {
			if (!active.value || typeof source() !== 'string') return;
			const ids = rooms.value.map(room => room.id);
			related.value = ids;
			cleanup(() => {
				if (related.value === ids) related.value = [];
			});
		});
	}
	return rooms;
}
