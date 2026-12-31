<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.frame, { [$style.detail]: detail, [$style.chats]: split }]">
	<ChatHome ref="home" embedded :class="$style.inbox" :side="detail" :tab="list.tab" :filter="list.filter" :q="list.q" :focus="list.focus" :category="list.category"/>
	<Room v-if="detail" :key="roomKey" :userId="userId" :roomId="roomId" :messageId="messageId" :inviteCode="inviteCode" @returnToInbox="home?.returnToInbox()"/>
	<div v-else-if="split && home?.hasChoices" :class="$style.placeholder">
		<i class="ti ti-messages" aria-hidden="true"></i>
		<span>{{ i18n.ts._messageCenter.pickChat }}</span>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed, shallowRef, useTemplateRef, watchEffect } from 'vue';
import ChatHome from '@/pages/chat/home.vue';
import Room from '@/pages/chat/room.vue';
import { availableChatHomeTab, primaryChatTab } from '@/pages/chat/home.route.js';
import type { ChatHomeFocusTarget, ChatHomeTab } from '@/pages/chat/home.route.js';
import type { ChatConversationFilter } from '@/pages/chat/history-items.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import { definePage } from '@/page.js';

type Inbox = {
	tab?: ChatHomeTab;
	filter?: ChatConversationFilter;
	q?: string;
	category?: string;
	focus?: ChatHomeFocusTarget;
};

const props = defineProps<Inbox & {
	userId?: string;
	roomId?: string;
	inviteCode?: string;
	messageId?: string;
}>();

// The list stays mounted as the route changes. Never reuse a draft or a stream
// across peers, rooms, invitation links or jumps to a specific message.
const home = useTemplateRef<InstanceType<typeof ChatHome>>('home');
const detail = computed(() => Boolean(props.userId || props.roomId));
const roomKey = computed(() => JSON.stringify([props.userId, props.roomId, props.messageId, props.inviteCode]));
const list = shallowRef<Inbox>({});
const listTab = computed(() => availableChatHomeTab(list.value.tab, $i?.policies.chatAvailability !== 'unavailable'));
// Keep the inbox rail stable when a filter or a search has no matches.
const split = computed(() => listTab.value === 'conversation' && !home.value?.emptyHistory);
watchEffect(() => {
	if (detail.value) {
		// Groups use the full directory until a room opens, then stay in its side rail.
		if (primaryChatTab(listTab.value) !== 'conversation') list.value = {};
		return;
	}
	const { tab, filter, q, focus, category } = props;
	list.value = { tab, filter, q, focus, category };
});

definePage(() => ({
	title: detail.value ? i18n.ts._communityContent.chat : i18n.ts._community.messages,
	icon: 'ti ti-messages',
}));
</script>

<style lang="scss" module>
.frame {
	display: flex;
	container: inbox / inline-size;
	height: 100%;
	width: 100%;
	min-height: 0;
	max-width: var(--home-chat-width, 1020px);
	margin-inline: auto;
	box-sizing: border-box;
	background: var(--MI_THEME-bg);
	overflow: clip;

	@media (min-width: 961px) {
		height: calc(100% - 16px);
		margin-block-end: 16px;
		border: 1px solid var(--MI_THEME-divider);
		border-top: 0;
		border-radius: 0 0 var(--MI-radius) var(--MI-radius);
		box-shadow: var(--home-shadow);
	}
}

.frame > .inbox {
	max-width: none;
	margin: 0;
	height: 100%;
	border: 0;
	border-radius: 0;
	box-shadow: none;
}

.placeholder, .detail > .inbox {
	display: none;
}

@media (min-width: 961px) {
	@container inbox (min-width: 718px) {
		.frame > .inbox {
			--inbox-rail: 320px;
			--inbox-bar-width: calc(var(--inbox-rail) - 16px);
		}

		.chats > .inbox, .detail > .inbox {
			display: flex;
			flex: 0 0 var(--inbox-rail);
			box-shadow: 1px 0 var(--MI_THEME-divider);
		}

		.placeholder {
			flex: 1;
			display: grid;
			place-content: center;
			justify-items: center;
			gap: 14px;
			color: var(--MI_THEME-fg);
			opacity: .72;
			i { font-size: 42px; color: var(--MI_THEME-accent); }
		}
	}
}
</style>
