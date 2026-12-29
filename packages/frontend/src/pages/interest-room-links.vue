<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkA v-for="room in rooms" :key="room.id" :class="$style.room" :data-scroll-anchor="'group-' + room.id" :to="'/chat/room/' + room.id">
	<i class="ti ti-users-group" aria-hidden="true"></i>
	<strong class="_nowrap" :title="room.name">{{ room.name }}</strong>
	<small>{{ i18n.tsx._groupChat.members({ n: room.memberCount }) }} · {{ roomStatus(room) }}</small>
	<i class="ti ti-chevron-right" aria-hidden="true"></i>
</MkA>
</template>

<script lang="ts" setup>
import type { entities } from 'misskey-js';
import { roomStatus } from '@/composables/use-interest-rooms.js';
import { i18n } from '@/i18n.js';

defineProps<{ rooms: entities.ChatRoom[] }>();
</script>

<style lang="scss" module>
.room {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr) auto auto;
	align-items: center;
	gap: 2px 10px;
	min-height: 48px;
	margin-top: 8px;
	border-top: 1px solid var(--MI_THEME-divider);
	font-size: .94rem;
	i:first-child { color: var(--MI_THEME-accent); font-size: 1.25em; }
	small, i:last-child { color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
	&:hover strong { color: var(--MI_THEME-accent); }
	@media (max-width: 600px) {
		grid-template-columns: auto minmax(0, 1fr) auto;
		padding-top: 8px;
		i { grid-row: 1 / 3; }
		i:last-child { grid-column: 3; }
		small { grid-column: 2; }
	}
}
</style>
