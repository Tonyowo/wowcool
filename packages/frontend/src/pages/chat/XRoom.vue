<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkA :to="`/chat/room/${room.id}`" class="_panel _gaps_s" :class="$style.root">
	<div :class="$style.header">
		<div :class="$style.roomAvatar">
			<img v-if="room.avatarUrl" :src="room.avatarUrl" :class="$style.roomAvatarImage" alt="">
			<div v-else :class="$style.roomAvatarFallback">
				<i class="ti ti-users-group"></i>
			</div>
		</div>
		<div :class="$style.titleBlock">
			<div :class="$style.title">{{ room.name }}</div>
			<div :class="$style.metaLine">
				<span v-if="room.myRole !== 'owner'">{{ i18n.ts._groupChat.owner }} {{ room.owner.name ?? room.owner.username }}</span>
				<span>{{ i18n.tsx._groupChat.members({ n: room.memberCount }) }}</span>
				<MkTime v-if="requestedAt" :time="requestedAt"/>
			</div>
		</div>
		<div v-if="room.isJoined && (!inDirectory || room.myRole === 'owner' || room.myRole === 'admin')" :class="[$style.badge, $style.stateJoined]">{{ room.myRole === 'owner' ? i18n.ts._groupChat.owner : room.myRole === 'admin' ? i18n.ts._groupChat.admin : i18n.ts._groupChat.joined }}</div>
		<template v-else-if="!room.isJoined">
			<div v-if="room.isPaused" :class="$style.badge">{{ i18n.ts._roomModeration.paused }}</div>
			<div v-else-if="room.memberCount >= room.maxMembers" :class="$style.badge">{{ i18n.ts._roomDaily.full }}</div>
			<div v-else-if="room.invitationExists" :class="[$style.badge, $style.stateInvited]">{{ i18n.ts._groupChat.invited }}</div>
			<div v-else-if="room.joinRequestExists || requestedAt" :class="[$style.badge, $style.stateRequested]">{{ i18n.ts._groupChat.applied }}</div>
			<div v-else-if="room.allowJoinRequest && room.joinPolicy !== 'invite_only'" :class="$style.joinPolicy">{{ i18n.ts._groupChat.approval }} <i class="ti ti-chevron-right" aria-hidden="true"></i></div>
		</template>
	</div>
	<div v-if="requestMessage" :class="$style.requestMessage">{{ requestMessage }}</div>
	<div v-else-if="room.description" :class="$style.description">{{ room.description }}</div>
	<div v-if="room.isMuted || (room.pendingRequestCount ?? 0) > 0" :class="$style.badges">
		<div v-if="room.isMuted" :class="$style.badge"><i class="ti ti-bell-off" aria-hidden="true"></i> {{ i18n.ts._roomDaily.muted }}</div>
		<div v-if="(room.pendingRequestCount ?? 0) > 0" :class="[$style.badge, $style.statePending]">{{ i18n.ts._groupChat.pending }} {{ room.pendingRequestCount }}</div>
	</div>
</MkA>
</template>

<script lang="ts" setup>
import MkTime from '@/components/global/MkTime.vue';
import { i18n } from '@/i18n.js';
import * as Misskey from 'misskey-js';

defineProps<{
	room: Misskey.entities.ChatRoom;
	inDirectory?: boolean;
	requestedAt?: string;
	requestMessage?: string | null;
}>();
</script>

<style lang="scss" module>
.joinPolicy {
	flex: none;
	color: var(--MI_THEME-muted);
	font-size: var(--MI-captionSize);
}

.root {
	min-width: 0;
	overflow-wrap: anywhere;
	padding: 16px;
	display: block;
	text-decoration: none;
	border-radius: 18px;
	background: color-mix(in srgb, var(--MI_THEME-panel) 96%, var(--MI_THEME-bg) 4%);
	border: 1px solid color-mix(in srgb, var(--MI_THEME-divider) 72%, transparent);
	transition: background 0.18s ease, border-color 0.18s ease;

	&:hover {
		text-decoration: none;
		background: color-mix(in srgb, var(--MI_THEME-panel) 92%, var(--MI_THEME-bg) 8%);
		border-color: color-mix(in srgb, var(--MI_THEME-accent) 24%, var(--MI_THEME-divider));
	}
}

.requestMessage {
	margin-top: var(--MI-marginHalf);
	padding: var(--MI-marginHalf);
	border-radius: var(--MI-radius);
	background: var(--MI_THEME-accentedBg);
	white-space: pre-wrap;
}

.header {
	display: flex;
	align-items: center;
	gap: 12px;
}

.roomAvatar {
	width: 48px;
	height: 48px;
	flex-shrink: 0;
	border-radius: 14px;
	overflow: hidden;
	box-shadow: 0 0 0 3px color(from var(--MI_THEME-panel) srgb r g b / 0.9);
}

.roomAvatarImage,
.roomAvatarFallback {
	width: 100%;
	height: 100%;
}

.roomAvatarImage {
	display: block;
	object-fit: cover;
}

.roomAvatarFallback {
	display: grid;
	place-items: center;
	font-size: 1.35rem;
	color: var(--MI_THEME-accent);
	background: var(--MI_THEME-accentedBg);
}

.titleBlock {
	min-width: 0;
	flex: 1;
}

.title {
	font-weight: 700;
	font-size: 1rem;
	line-height: 1.3;
	color: color-mix(in srgb, var(--MI_THEME-fg) 92%, var(--MI_THEME-accent) 8%);
}

.metaLine {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
	margin-top: 4px;
	font-size: var(--MI-captionSize);
	color: var(--MI_THEME-muted);
}

.description {
	margin-top: 12px;
	font-size: 0.92rem;
	line-height: 1.5;
	color: color-mix(in srgb, var(--MI_THEME-fg) 84%, transparent);
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
}

.badges {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 14px;
}

.badge {
	padding: 6px 10px;
	border-radius: 999px;
	font-size: var(--MI-captionSize);
	line-height: 1;
	background: color-mix(in srgb, var(--MI_THEME-bg) 76%, var(--MI_THEME-panel) 24%);
	border: solid 1px color-mix(in srgb, var(--MI_THEME-divider) 80%, transparent);
}

.stateJoined {
	flex: none;
	color: var(--MI_THEME-accent);
}

.stateInvited {
	color: var(--MI_THEME-warnText, var(--MI_THEME-warn));
}

.stateRequested {
	color: var(--MI_THEME-accent);
}

.statePending {
	color: var(--MI_THEME-warnText, var(--MI_THEME-warn));
}
</style>
