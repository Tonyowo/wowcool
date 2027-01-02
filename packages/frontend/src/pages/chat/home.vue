<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.shell, { [$style.side]: side || embedded }]">
	<PageWithHeader v-model:tab="primaryTab" :class="[$style.page, { [$style.conversations]: tab === 'conversation' }]" :actions="headerActions" :tabs="prefer.s.showPageTabBarBottom ? [] : headerTabs" :swipable="true" preserveTabContent>
		<template #header>
			<div ref="bar" :class="$style.bar">
				<button v-for="item in headerTabs" :key="item.key" type="button" class="_button" :class="$style.tab" :aria-pressed="primaryTab === item.key" :title="item.title" @click="primaryTab = item.key">
					<span>{{ item.title }}</span>
					<span v-if="item.count > 0" :class="$style.count">{{ item.count > 99 ? '99+' : item.count }}</span>
					<span v-else-if="item.key === 'conversation' && primaryTab !== item.key && pendingApprovals > 0" class="_indicatorCircle" :class="$style.pending" role="img" :aria-label="i18n.ts._community.approvals"></span>
				</button>
				<button v-for="action in headerActions" :key="action.icon" class="_button" :disabled="reading" :class="$style.action" :aria-label="action.text" :title="action.text" @click="action.handler"><i :class="action.icon" aria-hidden="true"></i></button>
			</div>
		</template>
		<div :class="$style.body">
			<div v-if="tab === 'groups' && groupsFocusTarget && groupsFocusTarget !== 'discover'" :class="$style.shortcuts">
				<button type="button" class="_button" @click="tab = 'conversation'"><i class="ti ti-arrow-left" aria-hidden="true"></i> {{ i18n.ts._messageCenter.backToChats }}</button>
				<button type="button" class="_button" @click="openGroups(null)">{{ i18n.ts._messageCenter.groupHub }}</button>
			</div>
			<template v-else-if="primaryTab === 'interactions'">
				<div :class="$style.filters" role="group" :aria-label="i18n.ts.filter">
					<button v-for="item in categories" :key="item.key" type="button" class="_button" :aria-pressed="tab === 'interactions' && category === item.key" @click="selectCategory(item.key)">{{ item.label }}</button>
				</div>
				<div v-if="category === 'mentions' || tab === 'directNotes'" :class="$style.direct">
					<button type="button" class="_textButton" :aria-label="tab === 'directNotes' ? i18n.ts._community.mentions : labels.direct" @click="tab === 'directNotes' ? selectCategory('mentions') : tab = 'directNotes'"><i class="ti" :class="tab === 'directNotes' ? 'ti-arrow-left' : 'ti-mail'" aria-hidden="true"></i> {{ tab === 'directNotes' ? i18n.ts._community.mentions : labels.direct }}</button>
				</div>
			</template>
			<div v-if="tab === 'notifications'" :class="$style.filters" role="group" :aria-label="i18n.ts.notificationType">
				<button v-for="item in systemCategories" :key="item.key" type="button" class="_button" :aria-pressed="systemCategory === item.key" @click="systemCategory = item.key">{{ item.label }}</button>
			</div>
			<div v-if="tab === 'notifications' && systemCategory === 'system'" :class="$style.links">
				<MkA to="/announcements"><i class="ti ti-speakerphone" aria-hidden="true"></i> {{ i18n.ts._communityGuide.news }} <span v-if="$i?.hasUnreadAnnouncement" :class="$style.unseen" :aria-label="i18n.ts.youHaveUnreadAnnouncements">{{ i18n.ts.unread }}</span></MkA>
				<MkA to="/my/reports"><i class="ti ti-report-search" aria-hidden="true"></i> {{ i18n.ts._communityGrowth.reports }}</MkA>
			</div>
			<XWorkAlerts v-if="$i" v-show="tab === 'notifications' && systemCategory === 'system'" ref="workAlerts" @count="workCount = $event"/>
			<XSeriesUpdates v-if="$i" v-show="tab === 'notifications' && systemCategory === 'system'" ref="seriesUpdates" @count="seriesCount = $event"/>
			<MkInfo v-if="offline && chatAvailable && primaryTab === 'conversation'" role="status">{{ i18n.ts._communityRecovery.offline }}</MkInfo>
			<MkInfo v-else-if="summaryFailed && primaryTab === 'conversation'" warn>
				{{ i18n.ts._communityContent.syncFailed }} <button class="_textButton" @click="fetchCounts">{{ i18n.ts.retry }}</button>
			</MkInfo>
			<KeepAlive>
				<XHome
					v-if="chatAvailable && tab === 'conversation'"
					ref="conversations"
					:filter="filter"
					:query="q"
					@unread="historyUnread = $event"
					@discoverGroups="openGroups('discover')"
					@update:filter="filter = $event"
					@update:query="q = $event"
				>
					<template #tools>
						<button v-if="$i?.policies.chatAvailability === 'available'" type="button" class="_button" :class="$style.tool" :title="i18n.ts._community.startChat" @click="startChat"><i class="ti ti-message-plus" aria-hidden="true"></i><span>{{ i18n.ts._communityLayout.newChat }}</span></button>
						<button type="button" class="_button" :class="$style.tool" :title="i18n.ts._messageCenter.groupHub" @click="openGroups(null)"><i class="ti ti-users-group" aria-hidden="true"></i><span>{{ i18n.ts._communityLayout.chatGroups }}</span></button>
					</template>
					<div v-if="tasks.length" :class="$style.tasks">
						<button v-for="item in tasks" :key="item.target" type="button" class="_button" @click="openGroups(item.target)">
							{{ item.label }} <b v-if="!summaryFailed">{{ item.count }}</b>
						</button>
					</div>
				</XHome>
			</KeepAlive>
			<XGroups v-if="chatAvailable && tab === 'groups'" :key="taskTarget ?? 'all'" :focusTarget="taskTarget" :discover="groupsFocusTarget === 'discover'" :tasks="tasks" :summaryFailed="summaryFailed" @back="tab = 'conversation'" @focus="openGroups"/>
			<div v-show="isTimeline" class="_gaps">
				<MkA v-if="showFollowRequests" :class="$style.request" to="/my/follow-requests"><i class="ti ti-user-plus" aria-hidden="true"></i> {{ i18n.ts.followRequests }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
				<KeepAlive :max="4">
					<MkStreamingNotificationsTimeline v-if="isTimeline" :key="listKey" inbox :class="$style.notifications" :excludeTypes="excludeTypes">
						<template #empty>
							<MkResult v-if="tab === 'interactions' && !showFollowRequests" type="empty" emptyIcon="ti-message-heart" :text="i18n.ts._messageCenter.emptyInteractions"/>
							<MkResult v-else-if="tab === 'notifications' && (systemCategory !== 'system' || (!workCount && !seriesCount))" type="empty" emptyIcon="ti-bell" :text="i18n.ts.noNotifications"/>
						</template>
					</MkStreamingNotificationsTimeline>
				</KeepAlive>
			</div>
			<div v-if="tab === 'directNotes'" class="_gaps">
				<MkInfo>{{ i18n.ts._community.directedInfo }}</MkInfo>
				<MkNotesTimeline :paginator="directNotesPaginator"/>
			</div>
		</div>
	</PageWithHeader>
</div>
</template>

<script lang="ts" setup>
import XWorkAlerts from '@/pages/kuping-alerts.vue';
import { computed, markRaw, nextTick, shallowRef, onActivated, onDeactivated, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import { useInterval } from '@@/js/use-interval.js';
import XSeriesUpdates from '../gallery/series-updates.vue';
import XHome from './home.home.vue';
import XGroups from './home.groups.vue';
import {
	availableChatHomeTab,
	buildChatHomeQuery,
	parseChatHomeFilter,
	parseChatHomeFocus,
	parseChatHomeTab,
	parseCategory,
	parseSystemCategory,
	primaryChatTab,
} from './home.route.js';
import type { ChatConversationFilter } from './history-items.js';
import type { ChatHomeFocusTarget, ChatHomeTab, InteractionCategory } from './home.route.js';
import type { PageHeaderItem } from '@/types/page-header.js';
import { definePage } from '@/page.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { useComposerOffline } from '@/composables/use-composer-offline.js';
import { onAppResume } from '@/utility/app-resume.js';
import { emitChatHomeInvalidated } from './state.js';
import { globalEvents, useGlobalEvent } from '@/events.js';
import { useRouter } from '@/router.js';
import { i18n } from '@/i18n.js';
import MkNotesTimeline from '@/components/MkNotesTimeline.vue';
import { Paginator } from '@/utility/paginator.js';
import type { entities } from 'misskey-js';
import MkStreamingNotificationsTimeline from '@/components/MkStreamingNotificationsTimeline.vue';
import MkInfo from '@/components/MkInfo.vue';
import { unreadGroups, unreadIds } from '@/utility/notification-groups.js';
import { excludedNotificationTypes } from '@/utility/notification-categories.js';
import { updateCurrentAccount } from '@/accounts.js';
import * as os from '@/os.js';
import { prefer } from '@/preferences.js';
import { $i } from '@/i.js';
import { beginApprovalCount, pendingApprovals } from '@/utility/chat-approvals.js';

type GroupFocusTarget = ChatHomeFocusTarget | null;

const props = defineProps<{
	side?: boolean;
	embedded?: boolean;
	tab?: ChatHomeTab;
	filter?: ChatConversationFilter;
	q?: string;
	focus?: ChatHomeFocusTarget;
	category?: string;
}>();

const router = useRouter();

const chatAvailable = computed(() => $i?.policies.chatAvailability !== 'unavailable');
const tab = ref<ChatHomeTab>(availableChatHomeTab(props.tab, chatAvailable.value));
const bar = useTemplateRef('bar');
const primaryTab = computed<ChatHomeTab>({
	get: () => primaryChatTab(tab.value),
	set: value => {
		const next = availableChatHomeTab(value, chatAvailable.value);
		if (next === tab.value) return;
		if (props.side) {
			navigateToInbox(next);
			return;
		}
		tab.value = next;
	},
});
const filter = ref<ChatConversationFilter>(parseChatHomeFilter(props.filter));
const q = ref(props.q ?? '');
const groupsFocusTarget = ref<GroupFocusTarget>(parseChatHomeFocus(props.focus));
const taskTarget = computed(() => groupsFocusTarget.value === 'discover' ? null : groupsFocusTarget.value);
const offline = useComposerOffline();
const active = ref(false);
const summaryFailed = ref(false);
const summary = ref<entities.ChatSummaryResponse>({
	invitations: 0,
	myRequests: 0,
	joiningRooms: 0,
	ownedRooms: 0,
	pendingRequests: 0,
	unreadConversations: 0,
	unreadDirectConversations: 0,
	unreadGroupConversations: 0,
	unreadMentionConversations: 0,
});

const seriesUpdates = useTemplateRef('seriesUpdates');
const workAlerts = useTemplateRef('workAlerts');
const workCount = ref(0);
const seriesCount = ref(0);
const labels = i18n.ts._communityContent;
const historyUnread = ref(0);
const tasks = computed(() => [
	{ target: 'approvals' as const, label: i18n.ts._community.approvals, count: pendingApprovals.value },
	{ target: 'invitations' as const, label: i18n.ts._community.invitations, count: summary.value.invitations },
	{ target: 'requests' as const, label: i18n.ts._community.requests, count: summary.value.myRequests },
].filter(item => item.count > 0 || (summaryFailed.value && item.target !== 'approvals')));
const category = ref(parseCategory(props.category));

function selectCategory(value: InteractionCategory) {
	category.value = value;
	tab.value = 'interactions';
}

const categories = [
	{ key: 'interactions', label: i18n.ts.all },
	{ key: 'comments', label: i18n.ts._community.comment },
	{ key: 'mentions', label: i18n.ts._community.mentions },
	{ key: 'likes', label: i18n.ts._community.likes },
	{ key: 'reposts', label: i18n.ts._community.reposts },
	{ key: 'followers', label: i18n.ts._messageCenter.followActivity },
] as const;
const systemCategories = [
	{ key: 'system', label: i18n.ts.all },
	{ key: 'security', label: i18n.ts.security },
	{ key: 'achievements', label: i18n.ts.achievements },
] as const;
const systemCategory = ref(parseSystemCategory(props.category));
const exclusions = new Map([...categories, ...systemCategories].map(({ key }) => [key, excludedNotificationTypes(key)]));
const excludeTypes = computed(() => exclusions.get(tab.value === 'notifications' ? systemCategory.value : category.value));
const isTimeline = computed(() => tab.value === 'notifications' || tab.value === 'interactions');
const listKey = computed(() => tab.value === 'notifications' ? systemCategory.value
	: tab.value === 'interactions' ? category.value : tab.value);
const offsets = new Map<string, number>();
watch(listKey, (key, previous) => {
	const page = bar.value?.closest<HTMLElement>('._pageScrollable');
	if (!page || !active.value) return;
	offsets.set(previous, page.scrollTop);
	page.scrollTop = 0;
	void nextTick(() => {
		if (listKey.value === key && active.value) page.scrollTop = offsets.get(key) ?? 0;
	});
});

const directNotesPaginator = markRaw(new Paginator('notes/mentions', {
	limit: 10,
	params: { visibility: 'specified' },
}));

const reading = ref(false);
const snapshot = shallowRef<entities.Notification[] | null>(null);
const scopedIds = computed(() => snapshot.value && unreadIds(snapshot.value, tab.value === 'notifications'));
const extras = computed(() => workCount.value + seriesCount.value);
const scopeLabel = computed(() => tab.value === 'notifications' ? i18n.ts._messageCenter.readSystem : i18n.ts._messageCenter.readActivity);
const hasScope = computed(() => scopedIds.value != null || !$i?.hasUnreadNotification);
const showFollowRequests = computed(() => tab.value === 'interactions' && (category.value === 'followers' || category.value === 'interactions') && $i?.hasPendingReceivedFollowRequest);
const checking = ref(false);
const breakdownFailed = ref(false);
const revision = ref(0);

function retryCounts() {
	revision.value++;
}

const headerActions = computed<PageHeaderItem[]>(() => {
	const actions: PageHeaderItem[] = [];
	if (offline.value) return actions;
	const chat = tab.value === 'conversation';
	if (isTimeline.value && breakdownFailed.value) {
		return [{ icon: 'ti ti-refresh', text: i18n.ts.retry, handler: retryCounts }];
	}
	if (chat ? chatCount.value || $i?.hasUnreadChatMessages
		: isTimeline.value && !checking.value && ((scopedIds.value?.length ?? $i?.hasUnreadNotification) || (tab.value === 'notifications' && extras.value > 0))) {
		actions.push({
			icon: 'ti ti-checks',
			text: chat ? i18n.ts._community.readChats : hasScope.value ? scopeLabel.value : labels.readAll,
			handler: () => readAll(chat),
		});
	}
	return actions;
});

async function readAll(chat: boolean) {
	if (reading.value || offline.value) return;
	reading.value = true;
	const ids = scopedIds.value;
	const system = tab.value === 'notifications';
	const scoped = hasScope.value;
	try {
		const { canceled } = await os.confirm({
			type: 'question',
			okText: i18n.ts.markAllAsRead,
			title: chat ? i18n.ts._community.readChats : scoped ? scopeLabel.value : labels.readAll,
			text: chat ? i18n.ts._messageCenter.chatReadScope
				: !scoped ? i18n.ts._messageCenter.activityReadScope
				: system ? i18n.ts._messageCenter.systemScope : i18n.ts._messageCenter.interactionScope,
		});
		if (canceled || offline.value) return;
		if (chat) {
			await os.apiWithDialog('chat/read-all', {});
			requestId++;
			historyUnread.value = 0;
			summary.value = { ...summary.value, unreadConversations: 0 };
			updateCurrentAccount({ hasUnreadChatMessages: false });
			emitChatHomeInvalidated({ reason: 'chat-read-all-from-home' });
		} else {
			if (ids?.length) {
				const { unreadCount } = await os.apiWithDialog('notifications/read', { notificationIds: ids });
				globalEvents.emit('localNotificationReceipt', ids);
				updateCurrentAccount({ hasUnreadNotification: unreadCount > 0, unreadNotificationsCount: unreadCount });
			} else if (!scoped) {
				await os.apiWithDialog('notifications/mark-all-as-read', {});
				globalEvents.emit('localNotificationReceipt', null);
				updateCurrentAccount({ hasUnreadNotification: false, unreadNotificationsCount: 0 });
			}
			if (system || !scoped) {
				if (workCount.value && await workAlerts.value?.markAllRead?.() === false) os.alert({ type: 'error', text: i18n.ts.tryAgain });
				if (seriesCount.value > 0) await seriesUpdates.value?.markAllRead?.();
			}
		}
	} catch {
		// apiWithDialog reports failures. Leave the unread state intact.
	} finally {
		reading.value = false;
	}
}

async function startChat() {
	if ($i?.policies.chatAvailability !== 'available') return;
	const user = await os.selectUser({ includeSelf: false, localOnly: true, chat: true });
	router.push('/chat/user/:userId', { params: { userId: user.id } });
}

// A narrow conversation hides the inbox. Recheck when its container becomes wide again.
const inboxVisible = ref(!props.side);
watch([bar, () => props.side], ([element, side], _, onCleanup) => {
	if (!side || !element) {
		inboxVisible.value = !side;
		return;
	}
	const measure = () => { inboxVisible.value = element.getClientRects().length > 0; };
	measure();
	if (typeof ResizeObserver === 'undefined') return;
	const observer = new ResizeObserver(measure);
	observer.observe(element);
	onCleanup(() => observer.disconnect());
}, { flush: 'post' });

// Only split the global unread total if the snapshot accounts for every receipt.
const countsByTab = ref<ReturnType<typeof unreadGroups>>(null);
watch(() => [$i?.hasUnreadNotification, $i?.unreadNotificationsCount, prefer.s.useGroupedNotifications, revision.value, inboxVisible.value, offline.value, active.value] as const, ([hasUnread, total], _, onCleanup) => {
	checking.value = false;
	if (!active.value || !inboxVisible.value || offline.value) return;
	breakdownFailed.value = false;
	snapshot.value = null;
	countsByTab.value = null;
	checking.value = Boolean(hasUnread && total && total <= 100);
	if (!checking.value || !total) return;
	let stale = false;
	const controller = new AbortController();
	const timer = window.setTimeout(async () => {
		const timeout = window.setTimeout(() => controller.abort(), 15000);
		const items = await misskeyApi('i/notifications', { limit: 100, markAsRead: false }, undefined, controller.signal).catch(() => null);
		window.clearTimeout(timeout);
		if (stale) return;
		checking.value = false;
		breakdownFailed.value = !items;
		if (!items) return;
		countsByTab.value = unreadGroups(items, total, prefer.s.useGroupedNotifications);
		if (countsByTab.value) snapshot.value = items;
	}, 450);
	onCleanup(() => {
		stale = true;
		window.clearTimeout(timer);
		controller.abort();
	});
}, { immediate: true });

const chatCount = computed(() => summaryFailed.value ? historyUnread.value : summary.value.unreadConversations);
const headerTabs = computed<{ key: ChatHomeTab; title: string; count: number }[]>(() => [
	...(chatAvailable.value ? [{
		key: 'conversation' as const,
		title: labels.chat,
		count: chatCount.value,
	}] : []),
	{ key: 'interactions', title: i18n.ts._community.interactions, count: countsByTab.value?.activity ?? 0 },
	{ key: 'notifications', title: i18n.ts.notifications, count: seriesCount.value + workCount.value + (countsByTab.value?.system ?? 0) },
]);

let syncingRoute = false;

function homeQuery(target: ChatHomeTab) {
	return buildChatHomeQuery({
		tab: target,
		category: category.value,
		systemCategory: systemCategory.value,
		filter: filter.value,
		q: q.value,
		focus: groupsFocusTarget.value,
	});
}

function navigateToInbox(target: ChatHomeTab) {
	router.push('/my/messages', { query: homeQuery(target) });
}

// Returning after several switches has no adjacent inbox history entry.
// Keep any filters or search term edited while the room was open.
function returnToInbox() {
	router.replace('/my/messages', { query: homeQuery(tab.value) });
}

const conversations = useTemplateRef('conversations');
defineExpose({
	returnToInbox,
	emptyHistory: computed(() => conversations.value?.emptyHistory),
	hasChoices: computed(() => conversations.value?.hasChoices),
});

function syncRoute() {
	if (syncingRoute || !active.value) return;
	if (props.side) {
		if (tab.value !== 'conversation') navigateToInbox(tab.value);
		return;
	}

	const nextQuery = homeQuery(tab.value);
	const currentQuery = buildChatHomeQuery({
		tab: parseChatHomeTab(props.tab),
		category: parseCategory(props.category),
		systemCategory: parseSystemCategory(props.category),
		filter: parseChatHomeFilter(props.filter),
		q: props.q ?? '',
		focus: parseChatHomeFocus(props.focus),
	});

	if (JSON.stringify(nextQuery) === JSON.stringify(currentQuery)) {
		return;
	}

	syncingRoute = true;
	router.replace(router.currentRoute.value.path === '/chat' ? '/chat' : '/my/messages', {
		query: nextQuery,
	});
	queueMicrotask(() => {
		syncingRoute = false;
	});
}

let requestId = 0;

async function fetchCounts() {
	if (!chatAvailable.value || offline.value) return;
	const id = ++requestId;
	const applyApprovals = beginApprovalCount();
	const counts = await misskeyApi('chat/summary', {}, undefined, AbortSignal.timeout?.(15000)).catch(() => null);
	if (id !== requestId || !chatAvailable.value || offline.value) return;
	summaryFailed.value = !counts;
	if (!counts) return;
	summary.value = counts;
	applyApprovals(counts.pendingRequests);
	const unread = counts.unreadConversations > 0;
	if ($i?.hasUnreadChatMessages !== unread) updateCurrentAccount({ hasUnreadChatMessages: unread });
}

function openGroups(target: GroupFocusTarget) {
	if (target === 'discover' && $i?.policies.chatAvailability !== 'available') return;
	groupsFocusTarget.value = target;
	if (props.side) navigateToInbox('groups');
	else tab.value = 'groups';
}

function activate() {
	if (!active.value) void fetchCounts();
	active.value = true;
}

// Match the history fallback when the stream is unavailable or disabled.
useInterval(() => {
	if (active.value && !window.document.hidden && inboxVisible.value) void fetchCounts();
}, 30000, { immediate: false, afterMounted: true });

function onVisible() {
	if (active.value && !window.document.hidden && breakdownFailed.value) retryCounts();
	if (active.value && !window.document.hidden) emitChatHomeInvalidated({ reason: 'visible' });
}

onMounted(activate);
onUnmounted(onAppResume(onVisible));
onActivated(activate);

function deactivate() {
	active.value = false;
	requestId++;
}

onDeactivated(deactivate);
onUnmounted(deactivate);

useGlobalEvent('chatHomeInvalidated', () => {
	if (active.value) void fetchCounts();
});

watch([() => props.tab, chatAvailable], ([value, available]) => {
	tab.value = availableChatHomeTab(value, available);
});

watch(chatAvailable, available => {
	if (!available) requestId++;
	if (available && active.value) void fetchCounts();
});

watch(() => props.filter, (value) => {
	filter.value = parseChatHomeFilter(value);
});

watch(() => props.q, (value) => {
	if (q.value.trim() !== (value ?? '').trim()) q.value = value ?? '';
});

watch(() => props.focus, (value) => {
	groupsFocusTarget.value = parseChatHomeFocus(value);
});

watch(() => [props.tab, props.category] as const, ([target, value]) => {
	if (target === 'interactions') category.value = parseCategory(value);
	if (target === 'notifications') systemCategory.value = parseSystemCategory(value);
});

watch(() => props.side, (side, wasSide) => {
	if (wasSide && !side) syncRoute();
}, { flush: 'post' });

watch([tab, filter, q, groupsFocusTarget, category, systemCategory], () => {
	syncRoute();
});

if (!props.side && !props.embedded) definePage(() => ({
	title: i18n.ts._community.messages,
	icon: 'ti ti-messages',
}));
</script>

<style lang="scss" module>
.shortcuts {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: flex-start;
	gap: 0 16px;
	padding: 4px 12px;
	margin-bottom: 12px;
	border-radius: var(--MI-radius);
	background: var(--MI_THEME-panel);
	font-size: .92em;

	button, a {
		line-height: 44px;
	}

	i {
		color: var(--MI_THEME-accent);
	}

	b {
		border-radius: 12px;
		background: var(--MI_THEME-indicator);
		color: var(--MI_THEME-fgOnAccent);
		padding: 2px 6px;
	}
}

.shell {
	height: 100%;
	display: flex;
	width: 100%;
	max-width: 772px;
	margin-inline: auto;
	min-width: 0;
	box-sizing: border-box;
	background: var(--MI_THEME-panel);
	color: var(--MI_THEME-fg);
	container-type: inline-size;
}

.page {
	min-width: 0;
	flex: 1;
	background: var(--MI_THEME-panel);
	overflow-y: auto;
	scrollbar-gutter: stable;
}

@media (max-width: 960px) {
	.conversations {
		// WebKit compensates for the sticky header a second time when the
		// mobile inbox reappears after a room closes.
		overflow-anchor: none;
	}
}

@media (min-width: 961px) {
	.shell:not(.side) {
		margin-block-end: 16px;
		height: calc(100% - 16px);
		border: 1px solid var(--MI_THEME-divider);
		border-top: 0;
		border-radius: 0 0 var(--MI-radius) var(--MI-radius);
		box-shadow: var(--home-shadow);
		overflow: clip;
	}
}

.bar {
	box-sizing: border-box;
	// Allow for the scroll gutter even when the directory spans both columns.
	width: var(--inbox-bar-width, 100%);
	max-width: 100%;
	position: relative;
	background: var(--MI_THEME-panel);
	display: flex;
	align-items: center;
	justify-content: center;
	min-height: var(--community-header-height, 54px);
	padding-inline: 44px;
}

.tab {
	position: relative;
	flex: 0 1 112px;
	min-width: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-wrap: wrap;
	align-content: center;
	gap: 2px 4px;
	padding: 6px 2px;
	line-height: 1.25;
	font-size: 1rem;
	min-height: var(--community-header-height, 54px);
	align-self: stretch;
	> span:first-child { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
	&[aria-pressed=true] {
		color: var(--MI_THEME-accent);
		font-weight: 600;
		&::after {
			content: '';
			position: absolute;
			inset: auto 0 1px;
			margin-inline: auto;
			width: 42px;
			height: 3px;
			background: var(--MI_THEME-accent);
			border-radius: 4px;
		}
	}
}

.pending {
	color: var(--MI_THEME-indicator);
	font-size: 8px;
}

.count {
	flex: none;
	min-width: 18px;
	padding-inline: 4px;
	box-sizing: border-box;
	border-radius: 10px;
	background: var(--MI_THEME-accentedBg);
	font-size: 12px;
	line-height: 18px;
	font-weight: 600;
	color: var(--MI_THEME-accent);
	font-variant-numeric: tabular-nums;
}

.action {
	position: absolute;
	inset-inline-end: 0;
	width: 44px;
	height: 44px;
	font-size: 18px;
	color: var(--MI_THEME-accent);
	border-radius: 50%;
	background: var(--MI_THEME-accentedBg);
	background-clip: padding-box;
	border: 5px solid transparent;

}

.body { padding: 6px clamp(14px, 3cqi, 18px) 18px; }

.tool {
	display: inline-flex;
	flex: none;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 4px;
	min-width: 44px;
	min-height: 44px;
	border-radius: 12px;
	span { font-size: .9rem; line-height: 1.35; overflow-wrap: anywhere; }
	max-width: 26%;
	padding-inline: 3px;
	color: var(--MI_THEME-accent);
	font-size: 20px;
	&:hover, &:focus-visible { background: var(--MI_THEME-accentedBg); }
}

@container (min-width: 540px) {
	.tool { flex-direction: row; gap: 7px; padding-inline: 10px; }
}

.request {
	display: flex;
	align-items: center;
	gap: 8px;
	padding-inline: 14px;
	min-height: 44px;
	border-radius: 12px;
	background: var(--MI_THEME-bg);
	i { font-size: 17px; color: var(--MI_THEME-accent); }
	i:last-child { margin-inline-start: auto; }
	&:hover, &:focus-visible { background: var(--MI_THEME-accentedBg); text-decoration: none; }
}

.links, .tasks {
	display: flex;
	gap: 8px;
	margin: 8px 0 12px;
	flex-wrap: wrap;
	> a, > button {
		flex: 1 1 0;
		display: flex;
		justify-content: center;
		align-items: center;
		gap: 7px;
		min-height: 46px;
		padding: 0 6px;
		background: var(--MI_THEME-bg);
		border-radius: 12px;
		font-size: .93rem;
		overflow-wrap: anywhere;
		&:hover { background: var(--MI_THEME-accentedBg); text-decoration: none; }
		i { color: var(--MI_THEME-accent); font-size: 18px; }
	}
}
.tasks > button { flex-basis: auto; color: var(--MI_THEME-accent); }
.unseen { font-size: var(--MI-captionSize); color: var(--MI_THEME-accent); }
.direct {
	display: flex;
	justify-content: flex-end;
	button { min-height: 40px; }
}

.filters {
	display: flex;
	gap: 8px;
	padding-bottom: 6px;
	flex-wrap: wrap;
	button {
		white-space: nowrap;
		min-height: 44px;
		padding-inline: 12px;
		border-radius: 999px;
		background: var(--MI_THEME-bg);
		background-clip: padding-box;
		border-block: 6px solid transparent;
		font-size: .9em;
		&[aria-pressed=true] { background-color: var(--MI_THEME-accentedBg); color: var(--MI_THEME-accent); font-weight: 600; }
	}
	@container (max-width: 450px) {
		gap: 4px;
		margin-inline: -8px;
		> button { flex: 1 0 auto; padding-inline: 5px; }
	}
	@container (max-width: 350px) {
		gap: 2px;
		> button { padding-inline: 3px; font-size: var(--MI-captionSize); }
	}
}

.notifications {
	--inset: 0px;
	overflow: clip;
}
</style>
