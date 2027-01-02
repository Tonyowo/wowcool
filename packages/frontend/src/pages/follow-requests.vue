<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<template #header>
		<MkProfileHeader :class="frame.bar" :title="labels.title" fallback="/my">
			<button class="_button" aria-haspopup="menu" :aria-label="i18n.ts.more" @click="menu"><i class="ti ti-dots" aria-hidden="true"></i></button>
		</MkProfileHeader>
	</template>
	<div v-if="$i" :class="frame.body">
		<XRelationTabs :user="person ?? $i" :hideCounts="!person" current="requests"/>
		<div :class="$style.direction">
			<button v-for="item in directions" :key="item.key" class="_button" :aria-pressed="tab === item.key" @click="tab = item.key">{{ item.title }}<i v-if="item.key === 'list' && tab !== 'list' && $i.hasPendingReceivedFollowRequest" class="ti ti-point-filled" :aria-label="i18n.ts.followRequests" role="img"></i></button>
		</div>
		<MkPagination :key="tab" :paginator="paginator">
			<template #empty><MkResult type="empty" :emptyIcon="tab === 'list' ? 'ti-user-plus' : 'ti-send'" :text="tab === 'list' ? labels.incomingEmpty : labels.outgoingEmpty"/></template>
			<template #default="{ items }">
				<div>
					<XRelationRow v-for="req in items" :key="req.id" :user="displayUser(req)">
						<button v-if="tab === 'list'" class="_button" :class="$style.reject" :disabled="pending.has(req.id)" :aria-label="i18n.ts.reject + ' @' + acct(req.follower)" @click="handle(req, 'reject')">
							{{ i18n.ts.reject }}
						</button>
						<button class="_button" :class="$style.action" :aria-label="(tab === 'list' ? labels.approve : labels.withdrawRequest) + ' @' + acct(displayUser(req))" :disabled="pending.has(req.id)" @click="handle(req, tab === 'list' ? 'accept' : 'cancel')">
							{{ tab === 'list' ? labels.approve : labels.withdrawRequest }}
						</button>
					</XRelationRow>
				</div>
			</template>
		</MkPagination>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { entities } from 'misskey-js';
import { acct } from '@@/js/user.js';
import { invalidateRelationships, useRelationshipRefresh } from './user/relationship-cache.js';
import frame from './library/library.module.scss';
import XRelationTabs from './user/relation-tabs.vue';
import XRelationRow from './user/relation-row.vue';
import MkPagination from '@/components/MkPagination.vue';
import MkProfileHeader from '@/components/MkProfileHeader.vue';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { $i } from '@/i.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { Paginator } from '@/utility/paginator.js';

type Request = entities.FollowingRequestsListResponse[number];
const labels = i18n.ts._communityRelations;
const directions = [
	{ key: 'list', title: i18n.ts._followRequest.recieved },
	{ key: 'sent', title: i18n.ts._followRequest.sent },
] as const;
const tab = ref<'list' | 'sent'>($i?.isLocked || $i?.hasPendingReceivedFollowRequest ? 'list' : 'sent');
const pending = ref(new Set<string>());
const paginator = computed(() => new Paginator(tab.value === 'list' ? 'following/requests/list' : 'following/requests/sent', { limit: 20 }));

const person = shallowRef<entities.UserDetailed>();
let controller: AbortController | undefined;

function stopCounts() {
	controller?.abort();
	controller = undefined;
	person.value = undefined;
}

async function refreshCounts() {
	if (!$i) return;
	controller?.abort();
	const current = controller = new AbortController();
	try {
		const user = await misskeyApi('users/show', { userId: $i.id }, undefined, current.signal);
		if (controller === current) person.value = user;
	} catch {
		if (controller === current) person.value = undefined;
	} finally {
		if (controller === current) controller = undefined;
	}
}

onMounted(refreshCounts);
onDeactivated(stopCounts);
onUnmounted(stopCounts);

// Keep the confirmed row available when a dialog spans an app resume.
let refreshPending = false;

function refreshRequests() {
	refreshPending = pending.value.size > 0;
	if (!refreshPending) {
		const source = paginator.value;
		void source.init({ keepUntilSuccess: true, preservePages: source.items.value.length <= 100 });
		void refreshCounts();
	}
}

function displayUser(req: Request) {
	return tab.value === 'list' ? req.follower : req.followee;
}

async function handle(req: Request, action: 'accept' | 'reject' | 'cancel') {
	if (pending.value.has(req.id)) return;
	const user = displayUser(req);
	const name = '@' + acct(user);
	const source = paginator.value;
	pending.value.add(req.id);
	try {
		if (action !== 'accept') {
			const { canceled } = await os.confirm({
				type: 'question',
				okText: action === 'reject' ? i18n.ts.reject : labels.withdrawRequest,
				cancelText: i18n.ts.cancel,
				text: action === 'reject' ? i18n.tsx.rejectFollowRequestConfirm({ name }) : i18n.tsx.cancelFollowRequestConfirm({ name }),
			});
			if (canceled || paginator.value !== source || !source.items.value.some(item => item.id === req.id)) return;
		}
		await os.apiWithDialog(`following/requests/${action}`, { userId: user.id });
		invalidateRelationships();
		source.removeItem(req.id);
	} catch {
		// apiWithDialog displays the error. Keep the request available for retry.
	} finally {
		pending.value.delete(req.id);
		if (refreshPending) refreshRequests();
	}
}

useRelationshipRefresh(refreshRequests, true);
onActivated(() => {
	if (!controller && !person.value) void refreshCounts();
	if ($i?.hasPendingReceivedFollowRequest && !pending.value.size) tab.value = 'list';
});

function menu(ev: MouseEvent) {
	os.popupMenu([
		{ icon: 'ti ti-refresh', text: i18n.ts.reload, action: refreshRequests },
		{ type: 'link', icon: 'ti ti-lock', text: i18n.ts.privacy, to: '/settings/privacy' },
	], ev.currentTarget as HTMLElement);
}

definePage(() => ({ title: i18n.ts.followRequests, icon: 'ti ti-user-plus' }));
</script>

<style lang="scss" module>
.direction {
	display: flex;
	gap: 4px;
	margin: 12px 0 4px;
	padding: 4px;
	background: var(--MI_THEME-bg);
	border-radius: 99px;
	font-size: .93rem;

	button {
		min-height: 44px;
		flex: 1;
		border-radius: 99px;
		&[aria-pressed=true] { color: var(--MI_THEME-accent); background: var(--MI_THEME-accentedBg); font-weight: 600; }
	}
}

.reject {
	min-width: 48px;
	max-width: 26%;
	overflow-wrap: anywhere;
	min-height: 44px;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	&:hover { color: var(--MI_THEME-error); }
}

.action {
	min-width: 64px;
	min-height: 44px;
	max-width: 42%;
	padding: 0 14px;
	border-radius: 99px;
	background: var(--MI_THEME-accentedBg);
	color: var(--MI_THEME-accent);
	font-weight: 600;
	overflow-wrap: anywhere;
}
</style>
