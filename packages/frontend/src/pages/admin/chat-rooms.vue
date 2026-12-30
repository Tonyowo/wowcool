<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div v-if="iAmModerator" class="_spacer _gaps" :class="$style.page" style="--MI_SPACER-w: 900px;">
		<form :class="$style.search" @submit.prevent="search">
			<MkInput v-model="query" type="search" :maxLength="100" :disabled="busy"><template #label>{{ t.search }}</template></MkInput>
			<MkButton rounded primary :disabled="busy" type="submit">{{ i18n.ts.search }}</MkButton>
		</form>
		<div :class="$style.row">
			<small>{{ t.audit }}</small>
			<button v-if="filter" type="button" class="_button" :disabled="busy" @click="query = ''; search()">{{ i18n.ts.reset }} · {{ filter }}</button>
		</div>
		<MkLoading v-if="busy && !rows.length"/>
		<button v-if="failed" class="_button" :disabled="busy" @click="loadRooms(rows.length > 0)">{{ i18n.ts.error }} · {{ i18n.ts.retry }}</button>
		<MkInfo v-else-if="!busy && !rows.length">{{ i18n.ts._communityLibrary.noResults }}</MkInfo>
		<section v-for="row in rows" :key="row.room.id" class="_panel _gaps_s" :class="$style.card">
			<h3>{{ row.room.name }}</h3>
			<small :class="$style.policy">
				<i :class="visibility[row.room.discoverability].icon" aria-hidden="true"></i>
				{{ visibility[row.room.discoverability].label }}
				<template v-if="!row.room.isPaused"> · {{ row.room.allowJoinRequest && row.room.joinPolicy !== 'invite_only' ? group.approval : group.inviteOnly }}</template>
			</small>
			<div :class="$style.row">
				<MkAvatar :user="row.room.owner" style="width: 28px; height: 28px;"/>
				<MkA class="_link" :to="'/admin/user/' + row.room.ownerId">{{ group.owner }} · @{{ row.room.owner.username }}</MkA>
				<small>{{ i18n.tsx._groupChat.members({ n: row.room.memberCount }) }}</small>
			</div>
			<small :class="$style.row">
				<span>{{ i18n.ts.createdAt }} <MkTime :time="row.room.createdAt" mode="absolute"/></span>
				<span>{{ t.recent }} <MkTime v-if="row.lastActivity" :time="row.lastActivity"/><template v-else>{{ t.noActivity }}</template></span>
			</small>
			<MkInfo v-if="row.room.isPaused" warn>{{ t.paused }}</MkInfo>
			<div v-for="member in row.staffMutes" :key="member.userId" :class="$style.row">
				@{{ member.username }}
				<button class="_button" :disabled="busy" @click="act(row, 'unmute', member)">{{ t.unmute }}</button>
			</div>
			<div :class="$style.row">
				<button class="_button" :disabled="busy" :aria-expanded="active === row.room.id" @click="toggle(row)">{{ active === row.room.id ? i18n.ts.close : t.review }}</button>
				<button class="_button" :class="$style.secondary" :disabled="busy" @click="act(row, row.room.isPaused ? 'resume' : 'pause')">{{ row.room.isPaused ? t.resume : t.pause }}</button>
				<button v-if="row.room.isPaused" class="_button" :class="$style.danger" :disabled="busy" @click="dissolve(row)">{{ t.dissolve }}</button>
			</div>
			<template v-if="active === row.room.id">
				<article v-for="m in messages" :key="m.id" class="_gaps_s">
					<div :class="$style.row">
						<b>@{{ m.fromUser.username }}</b>
						<small><MkTime :time="m.createdAt" mode="detail"/></small>
					</div>
					<small v-if="m.type === 'system'">{{ i18n.ts.system }}</small>
					<div v-if="m.text" :class="$style.body">{{ m.text }}</div>
					<a v-if="m.file" class="_link" :href="m.file.url" target="_blank" rel="noopener noreferrer">{{ i18n.ts.file }} · {{ m.file.name }}</a>
					<div v-if="m.type === 'message'" :class="$style.row">
						<button v-if="m.fromUserId !== row.room.ownerId && !row.staffMutes.some(u => u.userId === m.fromUserId)" class="_button" :disabled="busy" @click="act(row, 'mute', { userId: m.fromUserId, username: m.fromUser.username })">{{ t.mute }}</button>
						<button class="_button" :class="$style.danger" :disabled="busy" @click="act(row, 'remove', undefined, m.id)">{{ t.remove }}</button>
					</div>
				</article>
				<MkLoading v-if="busy"/>
				<button v-else-if="reviewFailed || moreMessages" class="_button" @click="review(row)">{{ reviewFailed ? i18n.ts.retry : i18n.ts.loadMore }}</button>
				<small v-else-if="!messages.length">{{ i18n.ts.nothing }}</small>
			</template>
		</section>
		<button v-if="more && !failed" class="_button" :disabled="busy" @click="loadRooms(true)">{{ i18n.ts.loadMore }}</button>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue';
import type { Endpoints } from 'misskey-js';
import MkButton from '@/components/MkButton.vue';
import MkInput from '@/components/MkInput.vue';
import MkInfo from '@/components/MkInfo.vue';
import { i18n } from '@/i18n.js';
import { iAmModerator } from '@/i.js';
import * as os from '@/os.js';
import { definePage } from '@/page.js';
import { misskeyApi } from '@/utility/misskey-api.js';

type Row = Endpoints['admin/chat-rooms']['res'][number];
type Action = Endpoints['admin/moderate-chat-room']['req']['action'];
const t = i18n.ts._roomModeration;
const group = i18n.ts._groupChat;
const visibility = {
	public: { label: group.listed, icon: 'ti ti-world' },
	private: { label: group.privateGroup, icon: 'ti ti-lock' },
	unlisted: { label: group.linkOnly, icon: 'ti ti-link' },
};
const query = ref('');
const filter = ref('');
let session = 0;
const rows = ref<Row[]>([]);
const messages = ref<Endpoints['admin/chat-room-messages']['res']>([]);
const active = ref<string | null>(null);
const more = ref(false);
const moreMessages = ref(false);
const busy = ref(false);
const failed = ref(false);
const reviewFailed = ref(false);

function search() {
	if (busy.value || !iAmModerator || inactive) return;
	filter.value = query.value.trim().replace(/^＠/u, '@');
	void loadRooms(false);
}

watch(query, value => {
	if (filter.value && !value.trim()) search();
});

async function loadRooms(append: boolean) {
	if (busy.value || !iAmModerator || inactive) return;
	const current = session;
	busy.value = true;
	failed.value = false;
	if (!append) {
		active.value = null;
		messages.value = [];
		rows.value = [];
		more.value = false;
	}
	try {
		const page = await misskeyApi('admin/chat-rooms', { query: filter.value, untilId: rows.value.at(-1)?.room.id, limit: 20 });
		if (current !== session) return;
		rows.value.push(...page);
		more.value = page.length === 20;
	} catch {
		if (current !== session) return;
		failed.value = true;
	} finally {
		if (current === session) busy.value = false;
	}
}

function toggle(row: Row) {
	moreMessages.value = false;
	reviewFailed.value = false;
	messages.value = [];
	active.value = active.value === row.room.id ? null : row.room.id;
	if (active.value) void review(row);
}

async function review(row: Row) {
	if (busy.value || !iAmModerator || inactive) return;
	const current = session;
	busy.value = true;
	reviewFailed.value = false;
	try {
		const page = await misskeyApi('admin/chat-room-messages', { roomId: row.room.id, untilId: messages.value.at(-1)?.id, limit: 30 });
		if (current !== session) return;
		messages.value.push(...page);
		moreMessages.value = page.length === 30;
	} catch {
		if (current !== session) return;
		reviewFailed.value = true;
	} finally {
		if (current === session) busy.value = false;
	}
}

async function act(row: Row, action: Action, member?: Row['staffMutes'][number], messageId?: string) {
	if (busy.value || !iAmModerator || inactive) return;
	const current = session;
	busy.value = true;
	try {
		const { canceled, result } = await os.inputText({
			title: t[action] + ' · ' + (member ? '@' + member.username : row.room.name),
			text: t.reason, minLength: 1, maxLength: 300,
		});
		if (current !== session || canceled || !result?.trim()) return;
		await os.apiWithDialog('admin/moderate-chat-room', {
			roomId: row.room.id, action, reason: result.trim(), userId: member?.userId, messageId,
		});
		if (current !== session) return;
		if (action === 'pause' || action === 'resume') row.room.isPaused = action === 'pause';
		if (action === 'remove') messages.value = messages.value.filter(m => m.id !== messageId);
		if (action === 'mute' && member) row.staffMutes.push(member);
		if (action === 'unmute') row.staffMutes = row.staffMutes.filter(u => u.userId !== member?.userId);
	} catch {
		// apiWithDialog displays the error. Keep the existing room state.
	} finally {
		if (current === session) busy.value = false;
	}
}

async function dissolve(row: Row) {
	if (busy.value || !iAmModerator || inactive) return;
	const current = session;
	busy.value = true;
	try {
		const { canceled, result } = await os.inputText({ title: t.dissolve, text: t.confirm, placeholder: row.room.name });
		if (current !== session || canceled) return;
		if (result !== row.room.name) return os.alert({ type: 'error', title: t.confirm });
		await os.apiWithDialog('chat/rooms/delete', { roomId: row.room.id });
		if (current !== session) return;
		rows.value = rows.value.filter(r => r.room.id !== row.room.id);
		if (active.value === row.room.id) toggle(row);
	} catch {
		// apiWithDialog displays the error. Keep the existing room state.
	} finally {
		if (current === session) busy.value = false;
	}
}

let inactive = false;

function leave() {
	inactive = true;
	session++;
	busy.value = false;
	active.value = null;
	messages.value = [];
	rows.value = [];
}

onDeactivated(leave);
onUnmounted(leave);
onActivated(() => {
	if (!inactive) return;
	inactive = false;
	void loadRooms(false);
});
if (iAmModerator) search();
definePage(() => ({ title: i18n.ts._communityPanel.groupAdmin, icon: 'ti ti-message-cog' }));
</script>

<style lang="scss" module>
@use "./search.module.scss" as *;

.page {
	overflow-wrap: anywhere;

	> button, .row > button, .card button {
		min-height: var(--MI-touchTarget);
		box-sizing: border-box;
		border-radius: 12px;
		padding: 0 14px;
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
		font-weight: 600;

		&:hover { background: var(--MI_THEME-buttonHoverBg); }
		&:disabled { opacity: .55; }
		&.secondary { background: transparent; color: var(--MI_THEME-fg); margin-inline-start: auto; }
		&.danger { color: var(--MI_THEME-error); background: transparent; }
	}

	small { font-size: var(--MI-captionSize); color: var(--MI_THEME-muted); line-height: 1.55; }
}

.policy { display: block; line-height: 1.6; }
.card {
	border: 1px solid var(--MI_THEME-divider);
	border-radius: var(--MI-radius);
	padding: var(--MI-adminCardPadding);
	h3 { margin: 0; font-size: var(--MI-sectionTitle); }
	article { border-top: 1px solid var(--MI_THEME-divider); padding-top: 14px; }
}

.row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
}

.body { white-space: pre-wrap; }
</style>
