<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div class="_gaps">
	<div v-if="!focusTarget" :class="$style.groupActions">
		<button class="_button" :aria-label="labels.backToChats" :title="labels.backToChats" @click="emit('back')"><i class="ti ti-arrow-left" aria-hidden="true"></i></button>
		<div v-if="canManageGroups" :class="$style.destinations">
			<button class="_button" :aria-pressed="!showDiscover" @click="emit('focus', null)">{{ labels.groupHub }}</button>
			<button class="_button" :aria-pressed="showDiscover" @click="emit('focus', 'discover')">{{ i18n.ts._community.publicRooms }}</button>
		</div>
		<strong v-else>{{ labels.groupHub }}</strong>
		<button v-if="showDirectoryActions" type="button" class="_button" :title="i18n.ts._community.newGroup" :aria-label="i18n.ts._community.newGroup" @click="openGroupDialog($event, createRoom)"><i class="ti ti-users-plus" aria-hidden="true"></i></button>
		<button v-if="showDirectoryActions" type="button" class="_button" :title="i18n.ts._community.joinLink" :aria-label="i18n.ts._community.joinLink" @click="openGroupDialog($event, joinByLink)"><i class="ti ti-link" aria-hidden="true"></i></button>
	</div>
	<MkInfo v-if="!canManageGroups">{{ i18n.ts._chat.chatIsReadOnlyForThisAccountOrServer }}</MkInfo>

	<div v-if="fetchError && (!showDiscover || (submittedQuery && !discoverError))" class="_gaps_s">
		<MkInfo warn>{{ i18n.ts._community.groupError }}</MkInfo>
		<div class="_buttons">
			<MkButton rounded @click="fetchAll()"><i class="ti ti-refresh"></i> {{ i18n.ts.retry }}</MkButton>
		</div>
	</div>

	<section v-if="showDiscover" class="_gaps_s">
		<div :class="$style.discoverControls">
			<MkInput
				v-model="discoverQuery"
				:maxLength="100"
				:placeholder="i18n.ts._groupChat.searchGroup"
				type="search"
				:ariaLabel="i18n.ts._groupChat.searchGroup"
				@enter="searchDiscover"
			>
				<template #prefix><i class="ti ti-search"></i></template>
			</MkInput>
			<MkButton v-if="submittedQuery && discoverQuery.trim() === submittedQuery" rounded @click="resetDiscover">{{ i18n.ts.reset }}</MkButton>
			<MkButton v-else rounded :disabled="!discoverQuery.trim()" @click="searchDiscover">{{ i18n.ts._groupChat.search }}</MkButton>
		</div>
		<div v-if="suggestions.length" class="_gaps_s">
			<h3 :class="$style.sectionTitle"><i class="ti ti-sparkles" aria-hidden="true"></i> {{ daily.suggested }}</h3>
			<small>{{ daily.suggestionHint }}</small>
			<div :class="$style.rooms">
				<XRoom v-for="room in suggestions" :key="room.id" :room="room"/>
			</div>
		</div>
		<div v-if="directory.length" class="_gaps_s">
			<h3 v-if="suggestions.length" :class="$style.sectionTitle">{{ daily.others }}</h3>
			<div :class="$style.rooms">
				<XRoom v-for="room in directory" :key="room.id" :room="room"/>
			</div>
		</div>
		<MkResult v-else-if="!suggestions.length && !recommending && !discoverFetching && !discoverError && !discoverHasMore && (!submittedQuery || (!fetchError && !fetching && !hasMore))" type="empty" :emptyIcon="submittedQuery ? 'ti-search' : 'ti-users-group'" :text="submittedQuery ? i18n.ts._communitySearch.empty : i18n.ts._groupChat.noPublic"/>
		<div v-if="discoverError" class="_gaps_s">
			<MkInfo warn>{{ i18n.ts._groupChat.failed }}</MkInfo>
			<div class="_buttons">
				<MkButton rounded @click="failedAppend ? loadMoreDiscover() : refreshDiscover()"><i class="ti ti-refresh"></i> {{ i18n.ts.retry }}</MkButton>
			</div>
		</div>
		<MkLoading v-if="discoverFetching || (submittedQuery && fetching) || (recommending && !discoverRooms.length)"/>
		<div v-if="discoverHasMore && !discoverFetching && !discoverError" class="_buttons">
			<MkButton rounded @click="loadMoreDiscover"><i class="ti ti-chevron-down"></i> {{ i18n.ts._groupChat.more }}</MkButton>
		</div>
	</section>

	<div v-if="!focusTarget && !showDiscover && (tasks.length || (summaryFailed && approvalRooms.length))" :class="$style.filters">
		<button v-for="item in tasks" :key="item.target" type="button" class="_button" :class="$style.filterChip" @click="emit('focus', item.target)">
			{{ item.label }}<template v-if="!summaryFailed"> · {{ item.count }}</template>
		</button>
		<button v-if="summaryFailed && !tasks.some(task => task.target === 'approvals') && approvalRooms.length" type="button" class="_button" :class="$style.filterChip" @click="emit('focus', 'approvals')">{{ i18n.ts._community.approvals }}</button>
	</div>
	<MkLoading v-if="focusTarget && fetching && !hasTasks && !loaded"/>
	<MkResult v-else-if="focusTarget && !fetchError && !hasTasks && !hasMore && loaded" type="empty" emptyIcon="ti-list-check" :text="labels.noTasks"/>

	<section v-if="focusTarget === 'invitations' && invitations.length > 0" class="_gaps_s">
		<h2 :class="$style.sectionTitle">{{ i18n.ts._community.invitations }}</h2>
		<MkFolder v-for="(invitation, index) in invitations" :key="invitation.id" :defaultOpen="index === 0" :canPage="false">
			<template #icon><i class="ti ti-users-group"></i></template>
			<template #label>{{ invitation.room.name }}</template>
			<template #suffix><MkTime :time="invitation.createdAt"/></template>
			<template v-if="canManageGroups" #footer>
				<MkInfo v-if="roomJoinBlock(invitation.room)" warn>{{ roomJoinBlock(invitation.room) }}</MkInfo>
				<div class="_buttons">
					<MkButton primary rounded :disabled="busy.has(invitation.id) || !!roomJoinBlock(invitation.room)" @click="act(invitation.id, () => acceptInvitation(invitation))"><i class="ti ti-check"></i> {{ labels.join }}</MkButton>
					<MkButton rounded danger :disabled="busy.has(invitation.id)" @click="act(invitation.id, () => ignoreInvitation(invitation))"><i class="ti ti-x"></i> {{ labels.ignore }}</MkButton>
				</div>
			</template>

			<div class="_gaps_s">
				<div>{{ invitation.room.description === '' ? i18n.ts.noDescription : invitation.room.description }}</div>
			</div>
		</MkFolder>
	</section>

	<section v-if="focusTarget === 'requests' && requests.length > 0" class="_gaps_s">
		<h2 :class="$style.sectionTitle">{{ i18n.ts._community.requests }}</h2>
		<XRoom v-for="request in requests" :key="request.id" :room="request.room" :requestedAt="request.createdAt" :requestMessage="request.message"/>
	</section>

	<section v-if="focusTarget === 'approvals' && approvalRooms.length > 0" class="_gaps_s">
		<h2 :class="$style.sectionTitle">{{ i18n.ts._community.groupReview }}</h2>
		<MkFolder
			v-for="(approvalRoom, index) in approvalRooms"
			:key="approvalRoom.id"
			:defaultOpen="index === 0"
			:canPage="false"
			@opened="fetchApprovalRequests(approvalRoom)"
		>
			<template #icon><i class="ti ti-shield-check"></i></template>
			<template #label>{{ approvalRoom.name }}</template>
			<template #suffix>{{ i18n.tsx._messageCenter.pending({ count: approvalRoom.pendingRequestCount ?? 0 }) }}</template>

			<div class="_gaps_s">
				<MkInfo v-if="approvalRoom.isPaused" warn>{{ i18n.ts._roomModeration.paused }}</MkInfo>
				<MkInfo v-else-if="approvalRoom.memberCount >= approvalRoom.maxMembers" warn>{{ daily.full }}</MkInfo>
				<div v-if="approvalRequestsByRoom[approvalRoom.id]?.length" class="_gaps_s">
					<div v-for="request in approvalRequestsByRoom[approvalRoom.id]" :key="request.id" :aria-busy="busy.has(request.id) || undefined" :class="$style.requestCard">
						<MkA :class="$style.requestUser" :to="userPage(request.user)">
							<MkUserCardMini :user="request.user" :withChart="false"/>
						</MkA>
						<small><MkTime :time="request.createdAt" mode="detail"/></small>
						<div :class="$style.requestMessage">{{ request.message || daily.noMessage }}</div>
						<div v-if="canManageGroups" class="_buttons">
							<MkButton rounded primary :disabled="busy.has(request.id) || approvalRoom.isPaused || approvalRoom.memberCount >= approvalRoom.maxMembers" @click="act(request.id, () => decide(approvalRoom, request, true))"><i class="ti ti-check" aria-hidden="true"></i> {{ labels.accept }}</MkButton>
							<MkButton rounded danger :disabled="busy.has(request.id)" @click="act(request.id, () => decide(approvalRoom, request, false))"><i class="ti ti-x" aria-hidden="true"></i> {{ labels.decline }}</MkButton>
						</div>
					</div>
					<MkButton v-if="moreRequests.has(approvalRoom.id) && !approvalErrors[approvalRoom.id]" rounded :wait="approvalLoading.has(approvalRoom.id)" @click="fetchApprovalRequests(approvalRoom, true, true)">{{ i18n.ts.loadMore }}</MkButton>
				</div>
				<div v-else-if="approvalLoading.has(approvalRoom.id)">
					<MkLoading/>
				</div>

				<div v-if="approvalErrors[approvalRoom.id]" class="_gaps_s">
					<MkInfo warn>{{ labels.queueError }}</MkInfo>
					<div class="_buttons">
						<MkButton rounded @click="fetchApprovalRequests(approvalRoom, true, approvalErrors[approvalRoom.id] === 'append')"><i class="ti ti-refresh"></i> {{ i18n.ts.retry }}</MkButton>
					</div>
				</div>

				<MkResult v-else-if="!approvalRequestsByRoom[approvalRoom.id]?.length && !approvalLoading.has(approvalRoom.id)" type="empty" emptyIcon="ti-list-check" :text="labels.noTasks"/>
			</div>
		</MkFolder>
	</section>

	<section v-if="!focusTarget && !showDiscover" class="_gaps_s">
		<div v-if="showRoleFilters" :class="$style.filters" role="group" :aria-label="i18n.ts.filter">
			<button
				v-for="item in filterItems"
				:key="item.value"
				type="button"
				class="_button"
				:class="[$style.filterChip, roomFilter === item.value ? $style.filterChipActive : null]"
				:aria-pressed="roomFilter === item.value"
				@click="roomFilter = item.value"
			>
				{{ item.label }}
			</button>
		</div>

		<div v-if="filteredRooms.length > 0" :class="$style.rooms">
			<XRoom v-for="room in filteredRooms" :key="room.id" inDirectory :room="room"/>
		</div>
		<MkResult v-else-if="emptyDirectory" type="empty" emptyIcon="ti-users-group" :text="i18n.ts._groupChat.noGroups">
			<div v-if="canManageGroups" :class="$style.emptyActions">
				<button type="button" class="_button" @click="openGroupDialog($event, createRoom)"><i class="ti ti-users-plus" aria-hidden="true"></i> {{ i18n.ts._community.newGroup }}</button>
				<button type="button" class="_button" @click="openGroupDialog($event, joinByLink)"><i class="ti ti-link" aria-hidden="true"></i> {{ i18n.ts._community.joinLink }}</button>
			</div>
		</MkResult>
		<MkLoading v-if="fetching && !emptyDirectory"/>
	</section>
	<MkButton v-if="hasMore && (!showDiscover || submittedQuery) && !fetchError" rounded :disabled="fetching" @click="fetchAll(true)">{{ i18n.ts.loadMore }}</MkButton>
</div>
</template>

<script lang="ts" setup>
import { computed, onActivated, onDeactivated, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import { url } from '@@/js/config.js';
import XRoom from './XRoom.vue';
import { loadJoinRequests, lostReviewAccess, reviewJoinRequest } from './join-request-action.js';
import { directoryRooms } from './history-items.js';
import type { ChatHomeFocusTarget } from './home.route.js';
import {
	applyChatRoomPatch,
	emitChatHomeInvalidated,
	emitChatRoomCollectionsInvalidated,
	emitChatRoomUpdated,
	removeById,
	shouldRefreshChatCollections,
} from './state.js';
import MkButton from '@/components/MkButton.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkInfo from '@/components/MkInfo.vue';
import MkLoading from '@/components/global/MkLoading.vue';
import MkResult from '@/components/global/MkResult.vue';
import MkTime from '@/components/global/MkTime.vue';
import MkInput from '@/components/MkInput.vue';
import MkUserCardMini from '@/components/MkUserCardMini.vue';
import { useGlobalEvent } from '@/events.js';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { ensureSignin } from '@/i.js';
import { parseRoomLink, roomJoinBlock } from './room-join-cta.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { userPage } from '@@/js/user.js';
import { useRouter } from '@/router.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const $i = ensureSignin();
const canManageGroups = computed(() => $i.policies.chatAvailability === 'available');

type GroupFilter = 'all' | 'managed' | 'joined';
const labels = i18n.ts._messageCenter;

const router = useRouter();

const props = defineProps<{
	discover?: boolean;
	focusTarget: ChatHomeFocusTarget | null;
	summaryFailed: boolean;
	tasks: { target: ChatHomeFocusTarget; label: string; count: number }[];
}>();
const emit = defineEmits<{ focus: [target: ChatHomeFocusTarget | null]; back: [] }>();

const fetching = ref(true);
const loaded = ref(false);
const fetchError = ref(false);
const hasMore = ref(false);
const moreRequests = ref(new Set<string>());
let moreOwned = false;
let moreJoined = false;
const busy = ref(new Set<string>());
const roomFilter = ref<GroupFilter>('all');
const showDiscover = computed(() => !!props.discover && canManageGroups.value && !props.focusTarget);
const ownedRooms = ref<Misskey.entities.ChatRoom[]>([]);
const joiningMemberships = ref<Misskey.entities.ChatRoomMembership[]>([]);
const invitations = ref<Misskey.entities.ChatRoomInvitation[]>([]);
const requests = ref<Misskey.entities.ChatRoomJoinRequest[]>([]);
const discoverRooms = ref<Misskey.entities.ChatRoom[]>([]);
const daily = i18n.ts._roomDaily;
const { topics, refresh: refreshTopics } = useTopicSubscriptions(() => showDiscover.value);
const suggestions = ref<Misskey.entities.ChatRoom[]>([]);
const directory = computed(() => directoryRooms(allRooms.value, discoverRooms.value, suggestions.value, submittedQuery.value));
const discoverFetching = ref(false);
const discoverError = ref(false);
const failedAppend = ref(false);
const discoverQuery = ref('');
const submittedQuery = ref('');
let discoverRevision = 0;
const discoverUntilId = ref<string | null>(null);
const discoverHasMore = ref(false);
const approvalRequestsByRoom = ref<Partial<Record<string, Misskey.entities.ChatRoomJoinRequest[]>>>({});
const approvalErrors = ref<Partial<Record<string, 'initial' | 'append'>>>({});
const approvalLoading = ref(new Set<string>());
const approvalReads = new Map<string, symbol>();
const filterItems: { value: GroupFilter; label: string }[] = [{
	value: 'all',
	label: i18n.ts._groupChat.all,

}, {
	value: 'managed',
	label: i18n.ts._groupChat.managed,
}, {
	value: 'joined',
	label: i18n.ts._groupChat.member,
}];

const allRooms = computed(() => {
	const roomMap = new Map<string, Misskey.entities.ChatRoom>();

	for (const room of ownedRooms.value) {
		roomMap.set(room.id, room);
	}

	for (const membership of joiningMemberships.value) {
		if (membership.room == null) continue;
		if (!roomMap.has(membership.room.id)) {
			roomMap.set(membership.room.id, membership.room);
		}
	}

	return [...roomMap.values()].sort((a, b) => {
		const pendingDiff = (b.pendingRequestCount ?? 0) - (a.pendingRequestCount ?? 0);
		if (pendingDiff !== 0) return pendingDiff;

		const aRolePriority = a.myRole === 'owner' ? 0 : a.myRole === 'admin' ? 1 : 2;
		const bRolePriority = b.myRole === 'owner' ? 0 : b.myRole === 'admin' ? 1 : 2;
		if (aRolePriority !== bRolePriority) return aRolePriority - bRolePriority;

		if (a.memberCount !== b.memberCount) return b.memberCount - a.memberCount;
		return b.id.localeCompare(a.id);
	});
});

function isManaged(room: Misskey.entities.ChatRoom) {
	return room.myRole === 'owner' || room.myRole === 'admin';
}

const emptyDirectory = computed(() => loaded.value && !fetchError.value && !hasMore.value && !allRooms.value.length);
const showDirectoryActions = computed(() => canManageGroups.value && !showDiscover.value && !emptyDirectory.value && loaded.value);
const showRoleFilters = computed(() => hasMore.value || (allRooms.value.length > 5 && allRooms.value.some(isManaged) && allRooms.value.some(room => !isManaged(room))));
watch(showRoleFilters, visible => {
	if (!visible) roomFilter.value = 'all';
});
const filteredRooms = computed(() => roomFilter.value === 'all'
	? allRooms.value
	: allRooms.value.filter(room => isManaged(room) === (roomFilter.value === 'managed')));

// Keep existing groups in place as their pending counts change.
const approvalRooms = computed<Misskey.entities.ChatRoom[]>((previous) => {
	const rooms = allRooms.value.filter(room => room.canManageJoinRequests && (room.pendingRequestCount ?? 0) > 0);
	const order = new Map(previous?.map((room, index) => [room.id, index]));
	return rooms.sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
});

watch(approvalRooms, rooms => {
	const retained = new Set(rooms.map(room => room.id));
	for (const id of new Set([...approvalReads.keys(), ...Object.keys(approvalRequestsByRoom.value), ...Object.keys(approvalErrors.value)])) {
		if (retained.has(id)) continue;
		approvalReads.delete(id);
		approvalLoading.value.delete(id);
		moreRequests.value.delete(id);
		delete approvalRequestsByRoom.value[id];
		delete approvalErrors.value[id];
	}
});
const hasTasks = computed(() => invitations.value.length || requests.value.length || approvalRooms.value.length);

let recommendationVersion = 0;
const recommending = ref(false);

async function recommendRooms() {
	const version = ++recommendationVersion;
	recommending.value = true;
	try {
		await refreshTopics();
		if (version !== recommendationVersion) return;
		const picks = await misskeyApi('chat/rooms/discover', {
			limit: 3, suggested: true, topics: topics.value.filter(t => t.length <= 64).slice(0, 12),
		}, undefined, AbortSignal.timeout?.(8000));
		if (version === recommendationVersion) suggestions.value = picks.filter(room => !room.isJoined);
	} catch {
		if (version === recommendationVersion) suggestions.value = [];
	} finally {
		if (version === recommendationVersion) recommending.value = false;
	}
}

async function fetchDiscoverRooms(options?: {
	append?: boolean;
}) {
	const request = ++discoverRevision;
	discoverFetching.value = true;
	discoverError.value = false;
	try {
		if (!options?.append && !submittedQuery.value) void recommendRooms();
		const rooms = await misskeyApi('chat/rooms/discover', {
			limit: 30, excludeJoined: !submittedQuery.value, query: submittedQuery.value || undefined,
			untilId: options?.append ? discoverUntilId.value ?? undefined : undefined,
		}, undefined, AbortSignal.timeout?.(15000));
		if (request !== discoverRevision) return;
		const nextRooms = submittedQuery.value ? rooms : rooms.filter(room => !room.isJoined);
		discoverRooms.value = options?.append ? [...discoverRooms.value, ...nextRooms.filter(room => !discoverRooms.value.some(existing => existing.id === room.id))] : nextRooms;
		discoverHasMore.value = rooms.length === 30;
		discoverUntilId.value = rooms.length > 0 ? rooms[rooms.length - 1].id : null;
	} catch {
		if (request === discoverRevision) {
			failedAppend.value = !!options?.append;
			discoverError.value = true;
		}
	} finally {
		if (request === discoverRevision) discoverFetching.value = false;
	}
}

let active = false;
let revision = 0;
let refreshTimer: number | undefined;

function refresh() {
	if (!active || refreshTimer != null) return;
	// The live event, the HTTP receipt and the summary may all arrive together.
	refreshTimer = window.setTimeout(() => {
		refreshTimer = undefined;
		if (active) void fetchAll();
	}, loaded.value && props.focusTarget === 'approvals' ? 80 : 0);
}

async function fetchAll(append = false) {
	const id = ++revision;
	fetching.value = true;
	if (fetchError.value) loaded.value = false;
	fetchError.value = false;
	try {
		if (props.focusTarget === 'invitations') {
			const items = await misskeyApi('chat/rooms/invitations/inbox', { limit: 100, untilId: append ? invitations.value.at(-1)?.id : undefined });
			if (id !== revision) return;
			invitations.value = append ? [...invitations.value, ...items] : items;
			hasMore.value = items.length === 100;
		} else if (props.focusTarget === 'requests') {
			const items = await misskeyApi('chat/rooms/requests/mine', { limit: 100, untilId: append ? requests.value.at(-1)?.id : undefined });
			if (id !== revision) return;
			requests.value = append ? [...requests.value, ...items] : items;
			hasMore.value = items.length === 100;
		} else {
			const [owned, joined] = await Promise.all([
				append && !moreOwned ? [] : misskeyApi('chat/rooms/owned', { limit: 100, untilId: append ? ownedRooms.value.at(-1)?.id : undefined }, undefined, AbortSignal.timeout?.(15000)),
				append && !moreJoined ? [] : misskeyApi('chat/rooms/joining', { limit: 100, untilId: append ? joiningMemberships.value.at(-1)?.id : undefined }, undefined, AbortSignal.timeout?.(15000)),
			]);
			if (id !== revision) return;
			ownedRooms.value = append ? [...ownedRooms.value, ...owned] : owned;
			joiningMemberships.value = append ? [...joiningMemberships.value, ...joined] : joined;
			moreOwned = owned.length === 100;
			moreJoined = joined.length === 100;
			hasMore.value = moreOwned || moreJoined;
			if (props.focusTarget === 'approvals') {
				const openRooms = approvalRooms.value.filter((room, index) => index === 0 || approvalRequestsByRoom.value[room.id] || approvalLoading.value.has(room.id));
				for (const room of openRooms) void fetchApprovalRequests(room, true);
			}
		}
	} catch {
		if (id === revision) fetchError.value = true;
	} finally {
		if (id === revision) {
			loaded.value = true;
			fetching.value = false;
		}
	}
}

let dialogOpen = false;

async function openGroupDialog(event: MouseEvent, action: () => Promise<void>) {
	if (dialogOpen || !active || !canManageGroups.value) return;
	dialogOpen = true;
	try {
		if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll: true });
		await action();
	} finally {
		dialogOpen = false;
	}
}

async function createRoom() {
	const { canceled, result } = await os.form(i18n.ts._groupChat.create, {
		name: {
			type: 'string',
			label: i18n.ts._groupChat.name,
			required: true,
		},
		description: {
			type: 'string',
			label: i18n.ts.description,
			description: i18n.ts._groupChat.discover,
			required: false,
			multiline: true,
		},
	});
	if (canceled || !active || !canManageGroups.value) return;

	const name = result.name.trim();
	if (name.length === 0) {
		await os.alert({
			type: 'warning',
			text: i18n.ts._groupChat.enterName,
		});
		return;
	}

	const room = await os.apiWithDialog('chat/rooms/create', {
		name,
		description: result.description?.trim() || undefined,
	});
	if (!active) return;

	router.push('/chat/room/:roomId', {
		params: {
			roomId: room.id,
		},
	});
}

watch(showDiscover, visible => {
	if (visible && active) void refreshDiscover();
});

async function refreshDiscover() {
	discoverUntilId.value = null;
	await fetchDiscoverRooms();
}

function resetDiscover() {
	discoverQuery.value = '';
	void searchDiscover();
}

watch(discoverQuery, query => {
	if (!query.trim() && submittedQuery.value) void searchDiscover();
});

async function searchDiscover() {
	if (discoverQuery.value.trim() === submittedQuery.value && !discoverError.value) return;
	recommendationVersion++;
	recommending.value = false;
	suggestions.value = [];
	submittedQuery.value = discoverQuery.value.trim();
	discoverRooms.value = [];
	discoverHasMore.value = false;
	await refreshDiscover();
}

async function loadMoreDiscover() {
	if (!discoverHasMore.value) return;
	await fetchDiscoverRooms({ append: true });
}

function patchRoomCollections(roomId: string, patch: Partial<Misskey.entities.ChatRoom>) {
	ownedRooms.value = ownedRooms.value.map(room => room.id === roomId ? {
		...room,
		...patch,
	} : room);
	discoverRooms.value = discoverRooms.value.map(room => room.id === roomId ? {
		...room,
		...patch,
	} : room);
	joiningMemberships.value = joiningMemberships.value.map(membership => applyChatRoomPatch(membership, {
		roomId,
		patch,
	}));
}

async function fetchApprovalRequests(room: Misskey.entities.ChatRoom, force = false, append = false) {
	const id = room.id;
	if (!active || !approvalRooms.value.some(item => item.id === id)) return;
	if (!force && approvalRequestsByRoom.value[id] != null) return;
	if (approvalLoading.value.has(id) && (!force || append)) return;

	const read = Symbol();
	approvalReads.set(id, read);
	approvalLoading.value.add(id);
	delete approvalErrors.value[id];
	try {
		const { items, more } = await loadJoinRequests(id, approvalRequestsByRoom.value[id] ?? [], 30, append);
		if (approvalReads.get(id) !== read) return;
		approvalRequestsByRoom.value[id] = items;
		if (!more && !items.length) patchRoomCollections(id, { pendingRequestCount: 0 });
		if (more) moreRequests.value.add(id);
		else moreRequests.value.delete(id);
	} catch (error) {
		if (approvalReads.get(id) !== read) return;
		if (lostReviewAccess(error)) {
			patchRoomCollections(id, { canManageJoinRequests: false });
			return;
		}
		approvalErrors.value[id] = append ? 'append' : 'initial';
	} finally {
		if (approvalReads.get(id) === read) {
			approvalLoading.value.delete(id);
			approvalReads.delete(id);
		}
	}
}

async function act(id: string, action: () => Promise<void>) {
	if (!canManageGroups.value || busy.value.has(id)) return;
	busy.value.add(id);
	try {
		await action();
	} catch {
		// Reconcile changes made by other moderators, without replaying a write.
		emitChatHomeInvalidated({ reason: 'room-task-failed' });
		refresh();
	} finally {
		busy.value.delete(id);
	}
}

async function decide(room: Misskey.entities.ChatRoom, request: Misskey.entities.ChatRoomJoinRequest, accept: boolean) {
	const current = () => approvalRooms.value.find(item => item.id === room.id);
	const pending = () => approvalRequestsByRoom.value[room.id]?.some(item => item.id === request.id);
	const decision = await reviewJoinRequest(room, request, accept, () => {
		const latest = current();
		return !!(active && canManageGroups.value && latest && pending() &&
			(!accept || (!latest.isPaused && latest.memberCount < latest.maxMembers)));
	}).catch(error => {
		if (lostReviewAccess(error)) patchRoomCollections(room.id, { canManageJoinRequests: false });
		throw error;
	});
	if (!decision) return;
	const latest = current();
	if (latest && pending()) {
		approvalReads.delete(room.id);
		approvalLoading.value.delete(room.id);
		const remaining = removeById(approvalRequestsByRoom.value[room.id] ?? [], request.id);
		approvalRequestsByRoom.value[room.id] = remaining;
		emitChatRoomUpdated(room.id, {
			pendingRequestCount: Math.max((latest.pendingRequestCount ?? 1) - 1, remaining.length),
			...(decision.membership ? { memberCount: latest.memberCount + 1 } : {}),
		});
	}
	emitChatRoomCollectionsInvalidated(room.id, ['requests', 'counts', 'joiningRooms', 'ownedRooms']);
	emitChatHomeInvalidated({
		reason: decision.expired ? 'join-request-resolved' : accept ? 'room-join-request-accepted-from-groups' : 'room-join-request-rejected-from-groups',
		roomId: room.id,
		scopes: ['requests', 'counts', 'joiningRooms', 'ownedRooms'],
	});
}

async function joinByLink() {
	const { canceled, result } = await os.inputText({
		title: i18n.ts._groupChat.joinLink,
		text: i18n.ts._groupChat.paste,
		type: 'url',
		minLength: 1,
	});
	if (canceled || !result || !active || !canManageGroups.value) return;

	try {
		const parsed = parseRoomLink(result.trim(), url);
		if (!parsed) throw new Error('invalid invite link');
		router.push('/chat/room/:roomId', {
			params: { roomId: parsed.roomId },
			query: parsed.inviteCode ? { inviteCode: parsed.inviteCode } : {},
		});
	} catch {
		os.alert({
			type: 'error',
			title: i18n.ts._groupChat.joinLink,
			text: i18n.ts._groupChat.invalid,
		});
	}
}

async function acceptInvitation(invitation: Misskey.entities.ChatRoomInvitation) {
	await os.apiWithDialog('chat/rooms/join', {
		roomId: invitation.room.id,
	});

	invitations.value = removeById(invitations.value, invitation.id);
	emitChatRoomUpdated(invitation.room.id, {
		isJoined: true,
		invitationExists: false,
		joinRequestExists: false,
		memberCount: invitation.room.memberCount + 1,
	});
	emitChatRoomCollectionsInvalidated(invitation.room.id, ['myInvitations', 'joiningRooms', 'myRequests']);
	emitChatHomeInvalidated({
		reason: 'room-joined-from-groups',
		roomId: invitation.room.id,
		scopes: ['myInvitations', 'joiningRooms', 'myRequests', 'counts'],
	});
}

async function ignoreInvitation(invitation: Misskey.entities.ChatRoomInvitation) {
	await os.apiWithDialog('chat/rooms/invitations/ignore', {
		roomId: invitation.room.id,
	});

	invitations.value = removeById(invitations.value, invitation.id);
	emitChatRoomUpdated(invitation.room.id, {
		invitationExists: false,
	});
	emitChatRoomCollectionsInvalidated(invitation.room.id, ['myInvitations']);
	emitChatHomeInvalidated({
		reason: 'room-invitation-ignored-from-groups',
		roomId: invitation.room.id,
		scopes: ['myInvitations', 'counts'],
	});
}

function activate() {
	if (!active) {
		active = true;
		refresh();
		if (showDiscover.value) void refreshDiscover();
	}
}

function deactivate() {
	active = false;
	window.clearTimeout(refreshTimer);
	refreshTimer = undefined;
	approvalReads.clear();
	approvalLoading.value.clear();
	revision++;
	recommendationVersion++;
	recommending.value = false;
	discoverRevision++;
	discoverFetching.value = false;
}

// The last task disappears from the summary when another moderator resolves it.
watch(() => props.tasks.find(task => task.target === props.focusTarget)?.count ?? 0, (count) => {
	if (props.focusTarget === 'approvals' && !hasMore.value && !fetchError.value &&
		approvalRooms.value.reduce((sum, room) => sum + (room.pendingRequestCount ?? 0), 0) === count) return;
	if (props.focusTarget && (!fetching.value || count === 0)) refresh();
});

onMounted(activate);
onActivated(activate);
onDeactivated(deactivate);
onBeforeUnmount(deactivate);

useGlobalEvent('chatHomeInvalidated', ({ reason }) => {
	if (reason === 'visible' || reason === 'join-request-resolved') refresh();
	if (reason === 'visible' && active && showDiscover.value) void refreshDiscover();
});

useGlobalEvent('chatRoomUpdated', ({ roomId, patch }) => {
	patchRoomCollections(roomId, patch);
	if (patch.isJoined || patch.joinRequestExists || patch.isPaused) suggestions.value = removeById(suggestions.value, roomId);
	invitations.value = invitations.value.map(invitation => applyChatRoomPatch(invitation, {
		roomId,
		patch,
	}));
	requests.value = requests.value.map(request => applyChatRoomPatch(request, {
		roomId,
		patch,
	}));
});

useGlobalEvent('chatRoomCollectionsInvalidated', (payload) => {
	if (!shouldRefreshChatCollections(payload, ['requests', 'joiningRooms', 'ownedRooms', 'myInvitations', 'myRequests', 'counts'])) return;
	refresh();
	if (active && showDiscover.value) {
		void fetchDiscoverRooms();
	}
});

</script>

<style lang="scss" module>
.emptyActions {
	display: flex;
	flex-wrap: wrap;
	justify-content: center;
	gap: 8px;

	button {
		min-height: 44px;
		padding: 6px 14px;
		border-radius: 22px;
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
		overflow-wrap: anywhere;
	}
}

.groupActions {
	display: flex;
	align-items: center;
	border-bottom: 1px solid var(--MI_THEME-divider);

	button {
		min-width: 44px;
		min-height: 48px;
		overflow-wrap: anywhere;
		i { font-size: 19px; }
		&:hover { color: var(--MI_THEME-accent); }
		&[aria-pressed] { flex: 1; }
		&[aria-pressed=true] {
			color: var(--MI_THEME-accent);
			font-weight: 600;
			box-shadow: inset 0 -2px var(--MI_THEME-accent);
		}
	}
}

.destinations {
	display: flex;
	flex: 1;
	max-width: 20rem;
	margin-inline: auto;
}

.rooms {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
	gap: 12px;
}

.discoverControls {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	align-items: center;
	gap: 12px;
}

.sectionTitle {
	margin: 0;
	font-size: 1rem;
	font-weight: 700;
}

.requestCard {
	padding: 14px;
	border-radius: 16px;
	border: 1px solid color-mix(in srgb, var(--MI_THEME-divider) 72%, transparent);
	background: color-mix(in srgb, var(--MI_THEME-panel) 96%, var(--MI_THEME-bg) 4%);
}

.requestUser {
	display: block;
}

.requestMessage {
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	margin: 8px 0 12px;
	font-size: 0.92rem;
	line-height: 1.5;
	color: color-mix(in srgb, var(--MI_THEME-fg) 82%, transparent);
}

.filters {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

.filterChip {
	min-height: 44px;
	padding: 6px 12px;
	border-radius: 999px;
	font-size: 0.9rem;
	background: color-mix(in srgb, var(--MI_THEME-bg) 82%, var(--MI_THEME-panel) 18%);
	border: 1px solid color-mix(in srgb, var(--MI_THEME-divider) 78%, transparent);
}

.filterChipActive {
	font-weight: 600;
	color: color-mix(in srgb, var(--MI_THEME-accent) 85%, var(--MI_THEME-fg));
	background: var(--MI_THEME-accentedBg);
	border-color: color(from var(--MI_THEME-accent) srgb r g b / 0.32);
}
</style>
