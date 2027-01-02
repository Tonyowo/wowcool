<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div>
	<section :class="$style.hero">
		<MkInfo v-if="$i.policies.chatAvailability !== 'available'">
			{{ $i.policies.chatAvailability === 'readonly' ? i18n.ts._chat.chatIsReadOnlyForThisAccountOrServer : i18n.ts._chat.chatNotAvailableForThisAccountOrServer }}
		</MkInfo>

		<div :class="$style.toolbar">
			<label :class="$style.search">
				<i class="ti ti-search" aria-hidden="true"></i>
				<input ref="searchInput" v-model="searchQuery" maxlength="100" type="search" :aria-label="i18n.ts._messageCenter.findChat" :placeholder="i18n.ts._messageCenter.findChat" @keydown.esc="!$event.isComposing && $event.keyCode !== 229 && clearSearch()" @keydown.enter="!$event.isComposing && $event.keyCode !== 229 && triggerImmediateSearch()">
			</label>
			<slot v-if="!searchMode" name="tools"/>
			<button v-else class="_textButton" @click="clearSearch">{{ i18n.ts.cancel }}</button>
		</div>
	</section>

	<div v-if="!searchMode && (currentFilter !== 'all' || visibleFilters.length > 1)" :class="$style.filters" role="group" :aria-label="i18n.ts.filter">
		<button
			v-for="item in visibleFilters"
			:key="item.value"
			type="button"
			class="_button"
			:class="[$style.filterChip, currentFilter === item.value ? $style.filterChipActive : null]"
			:aria-pressed="currentFilter === item.value"
			@click="currentFilter = item.value"
		>
			<span>{{ item.label }}</span>
		</button>
	</div>

	<slot v-if="!searchMode"/>

	<MkChatHistories
		inbox
		:query="searchQuery"
		:filter="searchMode ? 'all' : currentFilter"
		:emptyActionLabel="currentFilter !== 'all' ? i18n.ts._messageCenter.allChats : $i.policies.chatAvailability === 'available' ? i18n.ts._community.discoverGroups : undefined"
		@matches="hasConversations = $event"
		@emptyAction="onEmptyAction"
		@stats="onHistoryStats"
	/>

	<section v-if="searchMode && (!hasConversations || searching || searchFailed || searchResults.length > 0 || groupSearchResults.length > 0)" :aria-label="i18n.ts.searchResult" :aria-busy="searching" :class="$style.results">

		<div class="_gaps_s">
			<div v-if="searching">
				<MkLoading/>
			</div>
			<template v-else>
				<MkInfo v-if="searchFailed" warn>
					{{ i18n.ts._communityContent.syncFailed }} <button class="_textButton" @click="triggerImmediateSearch">{{ i18n.ts.retry }}</button>
				</MkInfo>
				<section v-if="searchResults.length > 0" class="_gaps_s">
					<div :class="$style.searchSectionHeader">
						<span>{{ i18n.ts._chat.messages }}</span>
						<span :class="$style.searchSectionMeta">{{ searchResults.length }}</span>
					</div>
					<div class="_gaps_s">
						<div v-for="message in searchResults" :key="message.id" :class="$style.searchResultItem">
							<XMessage :message="message" :isSearchResult="true"/>
						</div>
					</div>
				</section>

				<section v-if="groupSearchResults.length > 0" class="_gaps_s">
					<div :class="$style.searchSectionHeader">
						<span>{{ i18n.ts._chat.roomChat }}</span>
						<span :class="$style.searchSectionMeta">{{ groupSearchResults.length }}</span>
					</div>
					<div class="_gaps_s">
						<XRoom v-for="room in groupSearchResults" :key="room.id" :room="room"/>
					</div>
				</section>

				<MkResult v-if="!searchFailed && !hasConversations && searchResults.length === 0 && groupSearchResults.length === 0" type="empty" emptyIcon="ti-search" :text="i18n.ts._communitySearch.empty"/>
			</template>
		</div>
	</section>
</div>
</template>

<script lang="ts" setup>
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import XMessage from './XMessage.vue';
import { visibleMessageResults } from './state.js';
import XRoom from './XRoom.vue';
import { roomMatchesQuery, showChatFilter } from './history-items.js';
import type { ChatConversationFilter, ChatHistoryStats } from './history-items.js';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { ensureSignin } from '@/i.js';
import MkInfo from '@/components/MkInfo.vue';
import MkChatHistories from '@/components/MkChatHistories.vue';
import MkLoading from '@/components/global/MkLoading.vue';
import MkResult from '@/components/global/MkResult.vue';
import { useGlobalEvent } from '@/events.js';

const $i = ensureSignin();

const props = withDefaults(defineProps<{
	filter?: ChatConversationFilter;
	query?: string;
}>(), {
	filter: 'all',
	query: '',
});

const emit = defineEmits<{
	(ev: 'unread', count: number): void;
	(ev: 'discoverGroups'): void;
	(ev: 'update:filter', value: ChatConversationFilter): void;
	(ev: 'update:query', value: string): void;
}>();

const searchInput = ref<HTMLInputElement>();
const searchQuery = ref(props.query);
const hasConversations = ref(false);
const historyStats = ref<ChatHistoryStats>();
const searching = ref(false);
const searchFailed = ref(false);
const searchResults = ref<Misskey.entities.ChatMessage[]>([]);
const groupSearchResults = ref<Misskey.entities.ChatRoom[]>([]);
const currentFilter = ref<ChatConversationFilter>(props.filter);
const searchMode = computed(() => searchQuery.value.trim().length > 0);
defineExpose({
	emptyHistory: computed(() => historyStats.value?.all === 0),
	hasChoices: computed(() => hasConversations.value || (searchMode.value && (searchResults.value.length > 0 || groupSearchResults.value.length > 0))),
});
const filterItems: { value: ChatConversationFilter; label: string }[] = [{
	value: 'all',
	label: i18n.ts.all,
}, {
	value: 'unread',
	label: i18n.ts.unread,
}, {
	value: 'direct',
	label: i18n.ts._community.directChat,
}, {
	value: 'group',
	label: i18n.ts._community.groupChat,
}];

let searchTimer: number | null = null;
let searchSerial = 0;
let searchController: AbortController | undefined;

function cancelSearch() {
	searchSerial++;
	searchController?.abort();
	searchController = undefined;
	if (searchTimer != null) window.clearTimeout(searchTimer);
	searchTimer = null;
}

function clearSearchState() {
	searchFailed.value = false;
	searching.value = false;
	searchResults.value = [];
	groupSearchResults.value = [];
}

function clearSearch() {
	searchQuery.value = '';
	searchInput.value?.focus({ preventScroll: true });
}

async function runSearch(rawQuery = searchQuery.value) {
	const query = rawQuery.trim();
	if (query.length === 0) {
		clearSearchState();
		return;
	}

	if (searchController) return;
	const serial = ++searchSerial;
	const controller = searchController = new AbortController();
	const timeout = window.setTimeout(() => controller.abort(), 15000);
	searchFailed.value = false;
	searching.value = true;

	try {
		const [messages, discoverRooms, ownedRooms, joiningRooms] = await Promise.allSettled([
			misskeyApi('chat/messages/search', {
				query,
				limit: 20,
			}, undefined, controller.signal),
			misskeyApi('chat/rooms/discover', {
				query,
				limit: 12,
			}, undefined, controller.signal),
			misskeyApi('chat/rooms/owned', { limit: 50 }, undefined, controller.signal),
			misskeyApi('chat/rooms/joining', { limit: 50 }, undefined, controller.signal),
		]);

		if (serial !== searchSerial) return;

		searchFailed.value = [messages, discoverRooms, ownedRooms, joiningRooms].some(result => result.status === 'rejected');
		const roomMap = new Map<string, Misskey.entities.ChatRoom>();
		for (const ownedRoom of (ownedRooms.status === 'fulfilled' ? ownedRooms.value : []).filter(item => roomMatchesQuery(item, query))) {
			roomMap.set(ownedRoom.id, ownedRoom);
		}
		for (const membership of joiningRooms.status === 'fulfilled' ? joiningRooms.value : []) {
			if (membership.room == null || !roomMatchesQuery(membership.room, query)) continue;
			roomMap.set(membership.room.id, membership.room);
		}
		for (const room of discoverRooms.status === 'fulfilled' ? discoverRooms.value : []) {
			if (!roomMap.has(room.id)) roomMap.set(room.id, room);
		}

		searchResults.value = messages.status === 'fulfilled' ? messages.value : [];
		groupSearchResults.value = [...roomMap.values()].toSorted((a, b) => {
			const aPriority = a.isJoined ? 0 : a.invitationExists ? 1 : 2;
			const bPriority = b.isJoined ? 0 : b.invitationExists ? 1 : 2;
			if (aPriority !== bPriority) return aPriority - bPriority;
			return b.memberCount - a.memberCount;
		});
	} catch {
		if (serial !== searchSerial) return;
		searchResults.value = [];
		groupSearchResults.value = [];
		searchFailed.value = true;
	} finally {
		window.clearTimeout(timeout);
		if (serial === searchSerial) {
			searchController = undefined;
			searching.value = false;
		}
	}
}

function scheduleSearch() {
	cancelSearch();
	if (!searchMode.value) {
		clearSearchState();
		return;
	}

	searching.value = true;
	searchTimer = window.setTimeout(() => {
		searchTimer = null;
		void runSearch();
	}, 280);
}

function triggerImmediateSearch() {
	if (searchTimer != null) {
		window.clearTimeout(searchTimer);
		searchTimer = null;
	}

	void runSearch();
}

const visibleFilters = computed(() => filterItems.filter(item => showChatFilter(item.value, currentFilter.value, historyStats.value)));

function onEmptyAction() {
	if (currentFilter.value !== 'all') currentFilter.value = 'all';
	else if ($i.policies.chatAvailability === 'available') emit('discoverGroups');
}

function onHistoryStats(stats: ChatHistoryStats) {
	historyStats.value = stats;
	emit('unread', stats.unread);
}

let active = false;

function activate() {
	if (active) return;
	active = true;
	if (searchMode.value) triggerImmediateSearch();
}

function deactivate() {
	active = false;
	cancelSearch();
	clearSearchState();
}

onMounted(activate);
onActivated(activate);
onDeactivated(deactivate);
onBeforeUnmount(deactivate);

useGlobalEvent('chatHomeInvalidated', ({ reason, roomId, deletedMessageId }) => {
	if (roomId && (reason === 'room-left' || reason === 'room-deleted')) {
		searchResults.value = searchResults.value.filter(row => row.toRoomId !== roomId);
	}
	if (deletedMessageId) searchResults.value = visibleMessageResults(searchResults.value, new Set([deletedMessageId]));
	// A busy room must not continually cancel a search the user just started.
	if (reason !== 'chat-unread-changed' && active && searchMode.value) scheduleSearch();
});

watch(() => props.filter, (value) => {
	if (value === currentFilter.value) return;
	currentFilter.value = value;
});

watch(() => props.query, (value) => {
	const nextValue = value ?? '';
	if (nextValue.trim() !== searchQuery.value.trim()) searchQuery.value = nextValue;
});

watch(currentFilter, (value) => {
	emit('update:filter', value);
});

watch(searchQuery, (value) => {
	if (active) {
		emit('update:query', value);
		scheduleSearch();
	}
});
</script>

<style lang="scss" module>
.hero {
	container-type: inline-size;
	display: grid;
	gap: 14px;
}

.results { margin-top: 12px; }

.toolbar {
	display: flex;
	align-items: center;
	gap: 4px;
	min-width: 0;
	button { min-height: 44px; }

	@container (width < max(310px, 20rem)) {
		&:has(> .search + button + button) {
			flex-wrap: wrap;
			> .search { flex-basis: 100%; }
			> button {
				flex: 1;
				max-width: none;
				flex-direction: row;
				gap: 6px;
			}
		}
	}
}
.search {
	flex: 1;
	min-width: 0;
	display: flex;
	align-items: center;
	gap: 8px;
	padding-inline: 14px;
	min-height: 44px;
	background: var(--MI_THEME-bg);
	border-radius: 24px;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	&:focus-within { outline: 2px solid var(--MI_THEME-accent); }
	i { font-size: 18px; }
	input {
		&::placeholder { color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
		background: transparent;
		border: none;
		color: var(--MI_THEME-fg);
		outline: none;
		font: inherit;
		min-height: 44px;
		@media (pointer: coarse) { font-size: max(16px, 1rem); }
		flex: 1;
		min-width: 0;
	}
}

.filters {
	display: flex;
	gap: 6px;
	margin-top: 7px;
	overflow-x: auto;
}

.filterChip {
	flex: 1 0 auto;
	min-height: 44px;
	padding-inline: 6px;
	border-radius: 999px;
	font-size: .92em;
	border-block: 6px solid transparent;
}

.filterChipActive {
	background: var(--MI_THEME-accentedBg);
	background-clip: padding-box;
	color: var(--MI_THEME-accent);
	font-weight: 600;
}

.searchSectionHeader {
	display: flex;
	align-items: center;
	justify-content: space-between;
	font-size: 0.95rem;
	font-weight: 700;
}

.searchSectionMeta {
	font-size: .9rem;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}

.searchResultItem {
	padding: 12px;
	border: solid 1px var(--MI_THEME-divider);
	border-radius: 12px;
}

</style>
