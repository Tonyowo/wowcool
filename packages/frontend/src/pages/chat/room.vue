<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div data-chat-pane :class="[$style.pane, { [$style.enter]: prefer.s.animation && initialized }]">
	<header :class="$style.bar">
		<button type="button" class="_button" :class="$style.tool" :aria-label="i18n.ts.goBack" @click="back"><i class="ti ti-arrow-left" aria-hidden="true"></i></button>
		<template v-if="tab === 'chat'">
			<MkA v-if="user" :class="$style.identity" :to="userProfilePath" :title="userChatScopeLabel ?? i18n.ts._messageCenter.viewProfile">
				<MkAvatar :class="$style.portrait" :user="user" :preview="false"/>
				<b class="_nowrap"><MkUserName :user="user"/></b>
				<MkAcct v-if="!reconnecting" class="_nowrap" :user="user"/>
			</MkA>
			<button v-else-if="room" class="_button" :class="$style.identity" :title="i18n.ts._messageCenter.details" @click="tab = 'details'">
				<img v-if="room.avatarUrl" :class="$style.portrait" :src="room.avatarUrl" alt="">
				<b class="_nowrap">{{ room.name }}</b>
				<i v-if="room.isMuted" class="ti ti-bell-off" role="img" :aria-label="i18n.ts._roomDaily.muted"></i>
				<span v-if="!reconnecting">{{ i18n.tsx._messageCenter.people({ count: room.memberCount }) }} <i class="ti ti-chevron-right" aria-hidden="true"></i></span>
			</button>
			<b v-else :class="$style.identity">{{ i18n.ts._communityContent.chat }}</b>
			<span v-if="reconnecting" role="status" class="_nowrap" :class="$style.connectionStatus">{{ i18n.ts._communityRecovery.reconnecting }}</span>
			<button v-if="user || room?.isJoined" class="_button" :class="$style.tool" :aria-label="i18n.ts.search" @click="tab = 'search'"><i class="ti ti-search" aria-hidden="true"></i></button>
			<button v-if="user" class="_button" :class="$style.tool" :aria-label="i18n.ts.reportAbuse" :title="i18n.ts.reportAbuse" @click="reportTarget"><i class="ti ti-flag" aria-hidden="true"></i></button>
		</template>
		<b v-else :class="$style.pageTitle">{{ headerTabs.find(t => t.key === tab)?.title }}</b>
	</header>
	<div v-if="syncFailed && tab === 'chat'" role="status" :class="$style.bulletin">
		<span>{{ i18n.ts._communityContent.syncFailed }}</span>
		<button class="_textButton" @click="retrySync">{{ i18n.ts.retry }}</button>
	</div>
	<div v-if="tab === 'chat' && room?.isJoined && room.announcement && dismissed !== room.id + room.announcement" :class="$style.bulletin">
		<button class="_button" :aria-label="i18n.ts._roomDaily.readNotice" @click="tab = 'details'">
			<i class="ti ti-speakerphone" aria-hidden="true"></i>
			<span class="_nowrap">{{ room.announcement }}</span>
		</button>
		<button class="_button" :class="$style.tool" :aria-label="i18n.ts.close" @click="dismissed = room.id + room.announcement"><i class="ti ti-x" aria-hidden="true"></i></button>
	</div>
	<div ref="scrollHost" :class="$style.scroll">
		<PageWithHeader :reversed="tab === 'chat'" :class="$style.page">
			<template #header></template>
			<div v-if="tab === 'chat'" :class="$style.stream">
				<div class="_gaps">
					<div v-if="!initializing && room?.isJoined && pinnedMessage" class="_gaps">
						<div :class="$style.pinnedBox">
							<div :class="$style.pinnedTitle"><i class="ti ti-pin"></i> {{ i18n.ts._communityContent.chatPinGroup }}</div>
							<XMessage
								:message="pinnedMessage"
								:canReply="canUseChatForm && !room?.isSpeakMuted && canInteract(pinnedMessage.fromUserId)"
								canLocate
								:allowPin="canUseChatForm && !!room?.canPinMessages"
								:isPinned="true"
								@reply="formEl?.replyTo(pinnedMessage)"
								@locate="ensureMessageVisible" @deleted="onDeleted"
								@togglePin="togglePinnedMessage"
								@mentionUser="mentionUser"
							/>
						</div>
					</div>

					<MkLoading v-if="initializing"/>

					<MkError v-else-if="fetchError === 'error'" @retry="initialize()"/>
					<MkResult v-else-if="fetchError === 'notFound'" type="notFound">
						<MkA to="/my/messages">{{ i18n.ts._messageCenter.allChats }}</MkA>
					</MkResult>
					<div v-else-if="room && !room.isJoined">
						<div class="_gaps" style="text-align: center;">
							<div :class="$style.roomHeroAvatar">
								<img v-if="room.avatarUrl" :src="room.avatarUrl" :class="$style.roomHeroAvatarImage" alt="">
								<div v-else :class="$style.roomHeroAvatarFallback">
									<i class="ti ti-users-group"></i>
								</div>
							</div>
							<div>{{ i18n.ts._chat.youAreNotAMemberOfThisRoom }}</div>
							<div v-if="room.description" :class="$style.roomDescription">{{ room.description }}</div>
							<MkInfo v-if="inviteError && inviteError !== roomJoinCta.notice" warn>{{ inviteError }}</MkInfo>
							<MkInfo v-if="requestRejected" warn>{{ i18n.ts._communityContent.requestRejected }}</MkInfo>
							<MkInfo v-if="roomJoinCta.notice">
								{{ roomJoinCta.notice }}
							</MkInfo>
							<div :class="$style.roomActions">
								<MkButton
									v-if="roomJoinCta.action !== 'none'"
									:primary="roomJoinCta.primary"
									rounded
									:disabled="roomJoinCta.disabled || joining"
									@click="handleRoomJoinCta"
								>
									<i :class="roomJoinCta.icon"></i> {{ roomJoinCta.text }}
								</MkButton>
								<div v-if="discussion" :class="$style.related">
									<MkA :to="topicPath(discussion)" class="_link" :class="$style.discussion">
										<i class="ti ti-hash" aria-hidden="true"></i><span class="_nowrap">{{ discussion }}</span>
										{{ i18n.ts._community.topicTitle }} <i class="ti ti-chevron-right" aria-hidden="true"></i>
									</MkA>
									<MkA :to="'/works?q=' + encodeURIComponent(discussion)" class="_link" :class="$style.discussion">
										<i class="ti ti-list-search" aria-hidden="true"></i>{{ i18n.ts._communityGuide.findWork }}
									</MkA>
								</div>
							</div>
						</div>
					</div>

					<MkResult v-else-if="messages.length === 0" type="empty" emptyIcon="ti-messages" :text="i18n.ts._chat.noMessagesYet">
						<div v-if="room?.canInvite && $i.policies.chatAvailability === 'available'">{{ i18n.ts._chat.inviteUserToChat }}</div>
					</MkResult>

					<div v-else ref="timelineEl" class="_gaps">
						<div v-if="!canFetchMore && messages.length" :class="$style.stamp">
							{{ firstMessageTime }}
						</div>
						<div v-if="canFetchMore">
							<MkButton :class="$style.more" :wait="moreFetching" primary rounded @click="fetchMore">{{ i18n.ts._groupChat.more }}</MkButton>
						</div>

						<TransitionGroup
							:enterActiveClass="prefer.s.animation ? $style.transition_x_enterActive : ''"
							:leaveActiveClass="prefer.s.animation ? $style.transition_x_leaveActive : ''"
							:enterFromClass="prefer.s.animation ? $style.transition_x_enterFrom : ''"
							:leaveToClass="prefer.s.animation ? $style.transition_x_leaveTo : ''"
							:moveClass="prefer.s.animation && !awayFromLatest ? $style.transition_x_move : ''"
							tag="div" :class="$style.messages"
						>
							<template v-for="(item, index) in chronological" :key="item.id">
								<div
									v-if="item.type === 'item'"
									:ref="setMessageRef(item.data.id)" :data-message-id="item.data.id"
									:class="[$style.messageItem, highlightedMessageId === item.data.id ? $style.messageItemHighlighted : null]"
								>
									<XMessage
										:message="item.data" :sources="messageIndex"
										:previous="locatedMessageId === item.data.id ? undefined : previousMessage(index)"
										:canReply="canUseChatForm && !room?.isSpeakMuted && canInteract(item.data.fromUserId)"
										canLocate
										:ownerId="room?.ownerId"
										:allowPin="canUseChatForm && !!room?.canPinMessages"
										:isPinned="room?.pinnedMessageId === item.data.id"
										@reply="startReply(item.data)"
										@locate="ensureMessageVisible($event, item.data.id)" @deleted="onDeleted"
										@togglePin="togglePinnedMessage"
										@mentionUser="mentionUser"
									/>
								</div>
								<div v-else-if="item.type === 'date'" :class="$style.dateDivider">
									<span><i class="ti ti-chevron-up"></i> {{ item.nextText }}</span>
									<span style="height: 1em; width: 1px; background: var(--MI_THEME-divider);"></span>
									<span>{{ item.prevText }} <i class="ti ti-chevron-down"></i></span>
								</div>
							</template>
						</TransitionGroup>
					</div>

					<MkInfo v-if="$i.policies.chatAvailability !== 'available'" warn>{{ $i.policies.chatAvailability === 'readonly' ? i18n.ts._chat.chatIsReadOnlyForThisAccountOrServer : i18n.ts._chat.chatNotAvailableForThisAccountOrServer }}</MkInfo>
				</div>
			</div>

			<section v-else-if="tab === 'details' && room" :class="$style.details">
				<div :class="$style.summary">
					<img v-if="room.avatarUrl" :src="room.avatarUrl" alt="">
					<i v-else class="ti ti-users-group" aria-hidden="true"></i>
					<div>
						<b>{{ room.name }}</b>
						<div>{{ i18n.tsx._messageCenter.people({ count: room.memberCount }) }}</div>
					</div>
				</div>
				<p>{{ i18n.ts._messageCenter.groupOwner }} · <MkUserName :user="room.owner"/><span v-if="room.myRole === 'admin'"> · {{ i18n.ts.you }} · {{ i18n.ts._groupChat.admin }}</span></p>
				<p v-if="room.description">{{ room.description }}</p>
				<div v-if="discussion" :class="$style.related">
					<MkA :to="topicPath(discussion)" class="_link" :class="$style.discussion">
						<i class="ti ti-hash" aria-hidden="true"></i><span class="_nowrap">{{ discussion }}</span>
						{{ i18n.ts._community.topicTitle }} <i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
					<MkA :to="'/works?q=' + encodeURIComponent(discussion)" class="_link" :class="$style.discussion">
						<i class="ti ti-list-search" aria-hidden="true"></i>{{ i18n.ts._communityGuide.findWork }}
					</MkA>
				</div>
				<template v-if="room.isJoined && room.announcement">
					<b>{{ i18n.ts._messageCenter.bulletin }}</b>
					<p>{{ room.announcement }}</p>
				</template>
				<div v-if="room.isJoined" :class="$style.memberStrip">
					<MkAvatar v-for="member in members" :key="member.id" :user="member" :class="$style.member" link/>
					<button v-if="room.canInvite && $i.policies.chatAvailability === 'available'" class="_button" :aria-label="i18n.ts.invite" @click="inviteUser()"><i class="ti ti-plus" aria-hidden="true"></i></button>
				</div>
				<button v-if="canMute" role="switch" :aria-checked="!!room.isMuted" :disabled="muting" class="_button" @click="toggleMute">
					<i class="ti ti-bell-off" aria-hidden="true"></i>{{ i18n.ts._roomDaily.quiet }}<span :class="$style.switch"></span>
				</button>
				<small v-if="canMute">{{ i18n.ts._roomDaily.muteHint }}</small>
				<button v-if="room.isJoined && room.canManageJoinRequests && room.pendingRequestCount" class="_button" @click="tab = 'members'">
					<i class="ti ti-shield-check" aria-hidden="true"></i>{{ i18n.ts._community.approvals }} {{ room.pendingRequestCount }}<i class="ti ti-chevron-right" aria-hidden="true"></i>
				</button>
				<button v-for="item in headerTabs.filter(t => t.key === 'info' || t.key === 'members')" :key="item.key" class="_button" @click="tab = item.key">
					<i :class="item.icon" aria-hidden="true"></i>{{ item.title }}<i class="ti ti-chevron-right" aria-hidden="true"></i>
				</button>
				<button v-if="room.ownerId !== $i.id" class="_button" @click="reportTarget">
					<i class="ti ti-flag" aria-hidden="true"></i>{{ i18n.ts._roomModeration.report }}
				</button>
				<button v-if="room.isJoined && room.ownerId !== $i.id && $i.policies.chatAvailability === 'available'" class="_button" :class="$style.leave" @click="leaveRoom">
					<svg viewBox="0 0 24 24" width="1.2em" height="1.2em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M9 12h12m-5-5 5 5-5 5"/></svg>{{ i18n.ts._chat.leave }}
				</button>
			</section>

			<div v-if="(tab === 'search' || fromSearch) && (user || room?.isJoined)" v-show="tab === 'search'" class="_spacer" style="--MI_SPACER-w: 700px;">
				<XSearch :userId="userId" :roomId="roomId" :deletedIds="deletedMessageIds" @deleted="onDeleted" @locate="ensureMessageVisible"/>
			</div>

			<div v-if="tab === 'members'" class="_spacer" style="--MI_SPACER-w: 700px;">
				<XMembers v-if="room != null" :room="room" :revision="membersRevision" @inviteUser="inviteUser" @updated="onRoomUpdated"/>
			</div>

			<div v-else-if="tab === 'info'" class="_spacer" style="--MI_SPACER-w: 700px;">
				<XInfo v-if="room != null" :room="room" @updated="onRoomUpdated"/>
			</div>

			<template #footer>
				<MkInfo v-if="tab === 'chat' && room?.isJoined && room.isPaused" role="status" warn>{{ i18n.ts._roomModeration.paused }}</MkInfo>
				<div v-if="tab === 'chat' && user && !canUseChatForm && $i.policies.chatAvailability === 'available'" role="status" :class="$style.readOnly">
					<template v-if="user.isBlocking">
						{{ i18n.ts._communityProtection.blockedChat }}
						<MkA to="/settings/mute-block#blocked" class="_link">{{ i18n.ts._communityProtection.blocked }}</MkA>
					</template>
					<template v-else>{{ userChatScopeLabel ?? i18n.ts._communityProtection.unavailableChat }}</template>
				</div>
				<div v-show="tab === 'chat'" :class="$style.footer">
					<div :class="$style.composer">
						<Transition name="fade">
							<div v-show="showIndicator || awayFromLatest || returnStack.length || fromSearch" :class="$style.new">
								<button v-if="returnStack.length" class="_button" :class="[$style.newButton, $style.returnButton]" @click="returnToReply">
									{{ i18n.ts._messageCenter.returnToReply }}
								</button>
								<button v-else-if="fromSearch" class="_button" :class="[$style.newButton, $style.returnButton]" @click="tab = 'search'; fromSearch = false">{{ i18n.ts._messageCenter.backToResults }}</button>
								<button v-if="showIndicator || awayFromLatest" class="_buttonPrimary" :class="$style.newButton" @click="onIndicatorClick">
									<i class="ti ti-arrow-down" aria-hidden="true" :class="$style.newIcon"></i>{{ showIndicator ? i18n.ts._chat.newMessage : i18n.ts._messageCenter.jumpLatest }}
								</button>
							</div>
						</Transition>
						<div v-if="room?.isSpeakMuted" role="status" :class="$style.readOnly">{{ speakMuteNotice }}</div>
						<XForm v-if="canUseChatForm && initialized && (user || room)" v-show="!room?.isSpeakMuted" :key="user ? 'user:' + user.id : 'room:' + room?.id" ref="formEl" :user="user" :room="room" :class="$style.form" @confirmed="onConfirmed" @permissionChanged="refreshPermission"/>
					</div>
				</div>
			</template>
		</PageWithHeader>
	</div>
</div>
</template>

<script lang="ts" setup>
import { lang } from '@@/js/config.js';
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, useTemplateRef, watch } from 'vue';
import * as Misskey from 'misskey-js';
import { getScrollContainer } from '@@/js/scroll.js';
import XMessage from './XMessage.vue';
import XForm from './room.form.vue';
import XSearch from './room.search.vue';
import XMembers from './room.members.vue';
import XInfo from './room.info.vue';
import {
	insertChatMessage,
	emitChatHomeInvalidated,
	emitChatRoomCollectionsInvalidated,
	emitChatRoomUpdated,
} from './state.js';
import type { ComponentPublicInstance } from 'vue';
import * as os from '@/os.js';
import { useInterval } from '@@/js/use-interval.js';
import { useStream } from '@/stream.js';
import { i18n } from '@/i18n.js';
import { ensureSignin } from '@/i.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { onAppResume } from '@/utility/app-resume.js';
import { definePage } from '@/page.js';
import { prefer } from '@/preferences.js';
import MkButton from '@/components/MkButton.vue';
import MkInfo from '@/components/MkInfo.vue';
import MkAcct from '@/components/global/MkAcct.vue';
import { mainRouter, useRouter } from '@/router.js';
import { nearLatest } from './mobile-layout.js';
import { useRelationshipRefresh } from '../user/relationship-cache.js';
import { useGlobalEvent } from '@/events.js';
import { makeDateSeparatedTimelineComputedRef } from '@/utility/timeline-date-separate.js';
import { canWriteInDirectChat } from './direct-chat-availability.js';
import { hiddenTopics } from '@/composables/use-search-suggestions.js';
import { roomTopic, topicPath } from '@/utility/community-topics.js';
import { getRoomJoinCta } from './room-join-cta.js';

const $i = ensureSignin();
const router = useRouter();

const emit = defineEmits<{ returnToInbox: [] }>();
const props = defineProps<{
	userId?: string;
	roomId?: string;
	inviteCode?: string;
	messageId?: string;
}>();

export type NormalizedChatMessage = Omit<Misskey.entities.ChatMessageLite, 'fromUser' | 'reactions'> & {
	fromUser: Misskey.entities.UserLite;
	reactions: (Misskey.entities.ChatMessageLite['reactions'][number] & {
		user: Misskey.entities.UserLite;
	})[];
};

const requestRejected = ref(false);
let disposed = false;
let roomVersion = 0;
let membershipRevision = 0;
let recheckMembership = false;
let refreshingRoom = false;
const initializing = ref(false);
const initialized = ref(false);
const inviteError = ref<string | null>(null);
const fetchError = ref<'notFound' | 'error' | null>(null);
const moreFetching = ref(false);
const messages = ref<NormalizedChatMessage[]>([]);
const deletedMessageIds = reactive(new Set<string>());
const canFetchMore = ref(false);
const user = ref<Misskey.entities.UserDetailed | null>(null);
const room = ref<Misskey.entities.ChatRoom | null>(null);
const membersRevision = ref(0);
const pinnedMessage = ref<Misskey.entities.ChatMessage | null>(null);
const connection = ref<Misskey.IChannelConnection<Misskey.Channels['chatUser']> | Misskey.IChannelConnection<Misskey.Channels['chatRoom']> | null>(null);
const messageIndex = computed(() => new Map(messages.value.map(item => [item.id, item])));
const returnStack = ref<string[]>([]);
const awayFromLatest = ref(false);
const fromSearch = ref(false);
const showIndicator = ref(false);
const timelineEl = useTemplateRef('timelineEl');
const formEl = useTemplateRef<InstanceType<typeof XForm>>('formEl');
const timeline = makeDateSeparatedTimelineComputedRef(messages);
const chronological = computed(() => timeline.value.toReversed());

function previousMessage(index: number) {
	const previous = chronological.value[index - 1];
	return previous?.type === 'item' ? previous.data : undefined;
}

const firstMessageTime = computed(() => {
	const first = messages.value.at(-1);
	if (!first) return '';
	const time = new Date(first.createdAt);
	const day = time.toDateString() === new Date().toDateString() ? i18n.ts.today : time.toLocaleDateString();
	return day + '　' + time.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
});
const isJoinedRoom = computed(() => room.value?.isJoined ?? false);
const handledInviteCodeKey = ref<string | null>(null);
// Keep the located sender visible after the highlight fades to avoid shifting the timeline.
const locatedMessageId = ref<string | null>(null);
const highlightedMessageId = ref<string | null>(null);
const messageElements = new Map<string, HTMLElement>();
let highlightTimeoutHandle = 0;
const hasApprovalFromOtherUser = ref(false);
const canUseChatForm = computed(() => {
	if (user.value != null) {
		return canWriteInDirectChat({
			myChatAvailability: $i.policies.chatAvailability,
			user: user.value,
			hasApprovalFromOtherUser: hasApprovalFromOtherUser.value,
		});
	}

	return $i.policies.chatAvailability === 'available' && isJoinedRoom.value && !room.value?.isPaused;
});
const speakMuteNotice = computed(() => {
	if (room.value?.isSpeakMuted !== true) return '';

	const parts = [i18n.ts._groupChat.mutedNow];
	if (room.value.speakMutedUntil) {
		parts.push(`${i18n.ts._groupChat.until}${new Date(room.value.speakMutedUntil).toLocaleString(lang)}`);
	}
	if (room.value.speakMuteReason) {
		parts.push(`${i18n.ts._groupChat.reason}${room.value.speakMuteReason}`);
	}

	return parts.join(' ');
});
const userChatScopeLabel = computed(() => {
	if (canUseChatForm.value || !user.value?.canChat || user.value.host != null || user.value.isBlocked || user.value.isBlocking) return null;
	switch (user.value.chatScope) {
		case 'followers': return i18n.ts._chat.thisUserAllowsChatOnlyFromFollowers;
		case 'following': return i18n.ts._chat.thisUserAllowsChatOnlyFromFollowing;
		case 'mutual': return i18n.ts._chat.thisUserAllowsChatOnlyFromMutualFollowing;
		case 'none': return i18n.ts._chat.thisUserNotAllowedChatAnyone;
		default: return null;
	}
});
const userProfilePath = computed(() => {
	if (user.value == null) return '/chat';
	return `/@${user.value.username}${user.value.host ? `@${user.value.host}` : ''}`;
});
const roomJoinCta = computed(() => room.value == null ? getRoomJoinCta({
	joinPolicy: 'invite_only',
}, $i.policies.chatAvailability) : getRoomJoinCta(room.value, $i.policies.chatAvailability));

let pendingRead: string | null = null;
let subscriptionReady = false;
let firstSubscription = true;
let resumeCursor: string | null | undefined;

function catchUp() {
	const scroller = getScrollContainer(timelineEl.value);
	if (!scroller || locating || restoring || tab.value !== 'chat') return;
	awayFromLatest.value = !nearLatest(scroller.scrollTop);
	if (awayFromLatest.value || !isActivated || window.document.hidden || tab.value !== 'chat') return;
	showIndicator.value = false;
	// The WebSocket queue is flushed before channels are resubscribed. Wait
	// until the conversation is connected and all missing pages are in view.
	if (pendingRead && subscriptionReady && resumeCursor === undefined && connection.value && navigator.onLine !== false && useStream().state === 'connected') {
		connection.value.send('read', { id: pendingRead });
		pendingRead = null;
	}
}

watch(timelineEl, (element, _, onCleanup) => {
	const scroller = getScrollContainer(element);
	if (!scroller) return;
	scroller.addEventListener('scroll', catchUp, { passive: true });
	onCleanup(() => scroller.removeEventListener('scroll', catchUp));
	void nextTick(catchUp);
}, { flush: 'post' });

// Direct conversations omit the reactor in both snapshots and stream
// events. Only the recipient is allowed to react to a direct message.
function reactionUser(senderId: string, actor?: Misskey.entities.UserLite | null) {
	if (actor || !props.userId) return actor;
	return senderId === $i.id ? user.value : $i;
}

function normalizeMessage(message: Misskey.entities.ChatMessageLite | Misskey.entities.ChatMessage): NormalizedChatMessage {
	const reactions: NormalizedChatMessage['reactions'] = [];
	for (const { reaction, user: actor } of message.reactions) {
		const sender = reactionUser(message.fromUserId, actor);
		if (!sender || reactions.some(item => item.user.id === sender.id && item.reaction === reaction)) continue;
		reactions.push({ reaction, user: sender });
	}
	return {
		...message,
		replyPreview: message.replyId && deletedMessageIds.has(message.replyId) ? null : message.replyPreview,
		fromUser: message.fromUser ?? (message.fromUserId === $i.id ? $i : user.value!),
		reactions,
	};
}

function belongsToCurrentContext(message: Misskey.entities.ChatMessage) {
	if (props.roomId != null) {
		return message.toRoomId === props.roomId;
	}

	if (props.userId != null) {
		if (message.toRoomId != null || (message.fromUserId !== $i.id && message.toUserId !== $i.id)) return false;
		const otherUserId = message.fromUserId === $i.id ? message.toUserId : message.fromUserId;
		return otherUserId === props.userId;
	}

	return false;
}

function highlightMessage(messageId: string) {
	highlightedMessageId.value = messageId;
	window.clearTimeout(highlightTimeoutHandle);
	highlightTimeoutHandle = window.setTimeout(() => {
		if (highlightedMessageId.value === messageId) {
			highlightedMessageId.value = null;
		}
	}, 2600);
}

function setMessageRef(messageId: string) {
	return (value: Element | ComponentPublicInstance | null) => {
		if (value instanceof HTMLElement) {
			messageElements.set(messageId, value);
		} else {
			messageElements.delete(messageId);
		}
	};
}

async function scrollToMessage(messageId: string) {
	tab.value = 'chat';
	locatedMessageId.value = messageId;
	await nextTick();
	const element = messageElements.get(messageId);
	if (element == null) return;

	element.scrollIntoView({
		behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
		block: 'center',
	});
	highlightMessage(messageId);
}

let locating = false;

async function returnToReply() {
	const id = returnStack.value.pop();
	if (id) await scrollToMessage(id);
}

async function ensureMessageVisible(messageId: string, originId?: string) {
	if (!messageId || locating) return;
	locating = true;
	const current = messages.value;
	const startTab = tab.value;
	const valid = () => startTab === tab.value && current === messages.value && !disposed && isActivated && (!props.roomId || room.value?.isJoined);
	try {
		const source = await misskeyApi('chat/messages/show', { messageId });
		if (!valid() || !belongsToCurrentContext(source)) return;
		if (!current.some(message => message.id === messageId)) {
			// Fetch contiguous pages. Inserting just the old message would skip everything
			// between it and the current history cursor on subsequent requests.
			let pages = 0;
			while (valid() && canFetchMore.value && !deletedMessageIds.has(messageId) && !current.some(message => message.id === messageId)) {
				if (pages && pages % 5 === 0) {
					const { canceled } = await os.confirm({ type: 'question', title: i18n.ts._communityContent.chatShowOriginal, text: i18n.ts.loadMore });
					if (canceled || !valid()) return;
				}
				if (!await fetchMore()) return;
				pages++;
			}
		}
		if (!valid()) return;
		if (current.some(message => message.id === messageId)) {
			if (tab.value === 'search') returnStack.value = [];
			if (originId && messageIndex.value.has(originId)) {
				returnStack.value = [...returnStack.value.filter(id => id !== originId && id !== messageId), originId].slice(-12);
			}
			fromSearch.value = tab.value === 'search' || fromSearch.value;
			await scrollToMessage(messageId);
		} else {
			os.toast(i18n.ts._communityContent.chatReplyUnavailable);
		}
	} catch (err) {
		if (!valid()) return;
		if ((err as { code?: string })?.code === 'NO_SUCH_MESSAGE') {
			onDeleted(messageId);
			os.toast(i18n.ts._communityContent.chatReplyUnavailable);
		} else {
			os.toast(i18n.ts._communityContent.failed);
		}
	} finally {
		locating = false;
		if (!disposed && current === messages.value) window.requestAnimationFrame(catchUp);
	}
}

function toFetchError(err: unknown): 'notFound' | 'error' {
	const code = (err as { code?: string } | null)?.code;
	return code === 'NO_SUCH_ROOM' || code === 'NO_SUCH_USER' ? 'notFound' : 'error';
}

async function initialize() {
	const LIMIT = 20;

	if (initializing.value || disposed) return;
	cancelRecovery();
	subscriptionReady = false;
	firstSubscription = true;
	resumeCursor = undefined;
	interruptedAt = undefined;

	initializing.value = true;
	initialized.value = false;
	canFetchMore.value = false;
	user.value = null;
	room.value = null;
	pinnedMessage.value = null;
	messages.value = [];
	deletedMessageIds.clear();
	returnStack.value = [];
	fromSearch.value = awayFromLatest.value = false;
	showIndicator.value = false;
	pendingRead = null;
	connection.value?.dispose();
	connection.value = null;
	clearConnectionNotice();
	fetchError.value = null;

	if (props.userId) {
		const result = await Promise.all([
			misskeyApi('chat/peer', { userId: props.userId }, undefined, AbortSignal.timeout?.(15000)),
			misskeyApi('chat/messages/user-timeline', { userId: props.userId, limit: LIMIT }, undefined, AbortSignal.timeout?.(15000)),
		]).catch(err => {
			fetchError.value = toFetchError(err);
			return null;
		});

		if (disposed || result == null) {
			initializing.value = false;
			return;
		}

		const [{ user: u, hasReplyApproval }, m] = result;
		hasApprovalFromOtherUser.value = hasReplyApproval;

		user.value = u;
		messages.value = m.map(x => normalizeMessage(x));

		if (messages.value.length === LIMIT) {
			canFetchMore.value = true;
		}
	} else if (props.roomId) {
		const revision = membershipRevision;
		const r = await misskeyApi('chat/rooms/show', { roomId: props.roomId }, undefined, AbortSignal.timeout?.(15000)).catch(err => {
			fetchError.value = toFetchError(err);
			return null;
		});
		if (revision !== membershipRevision) {
			initializing.value = false;
			if (!disposed) void initialize();
			return;
		}
		if (disposed || r == null) {
			initializing.value = false;
			return;
		}

		if ($i.policies.chatAvailability === 'available' && props.inviteCode && !r.isJoined) {
			const inviteKey = `${r.id}:${props.inviteCode}`;
			if (handledInviteCodeKey.value !== inviteKey) {
				handledInviteCodeKey.value = inviteKey;
				inviteError.value = null;
				try {
					await misskeyApi('chat/rooms/invite-links/use', {
						code: props.inviteCode,
						roomId: r.id,
					});
				} catch (err) {
					if (disposed) return;
					const code = (err as { code?: string } | null)?.code;
					if (!code) handledInviteCodeKey.value = null;
					inviteError.value = code === 'INVALID_INVITE_LINK' ? i18n.ts._groupChat.invalidInvite
						: code === 'ROOM_IS_FULL' ? i18n.ts._groupChat.full
						: code === 'BANNED' ? i18n.ts._groupChat.banned
						: i18n.ts.somethingHappened;
				}
			}
		}

		if (disposed) return;
		if (revision !== membershipRevision) {
			initializing.value = false;
			void initialize();
			return;
		}
		room.value = r;
		if (r.isJoined) {
			requestRejected.value = false;
			const timeline = await misskeyApi('chat/messages/room-timeline', { roomId: r.id, limit: LIMIT }, undefined, AbortSignal.timeout?.(15000)).catch(err => {
				fetchError.value = toFetchError(err);
				return null;
			});
			if (revision !== membershipRevision) {
				initializing.value = false;
				if (!disposed) void initialize();
				return;
			}
			if (disposed || timeline == null) {
				initializing.value = false;
				return;
			}

			messages.value = timeline.map(x => normalizeMessage(x));
			canFetchMore.value = messages.value.length === LIMIT;
		}
	}

	initialized.value = true;
	initializing.value = false;
	subscribe();
	// The first timeline page can predate the server's channel subscription.
	if (connection.value) {
		rememberCursor();
		if (useStream().state === 'connected') onConnected();
		else waitForConnection();
	}
	if (recheckMembership) {
		recheckMembership = false;
		checkMembership();
	}
}

let isActivated = true;

onActivated(() => {
	isActivated = true;
	void nextTick(catchUp);
});

onDeactivated(() => {
	cancelRecovery();
	isActivated = false;
});

let pageRequest: Promise<boolean> | undefined;

function fetchMore() {
	pageRequest ??= fetchHistoryPage().finally(() => {
		pageRequest = undefined;
	});
	return pageRequest;
}

async function fetchHistoryPage() {
	const untilId = messages.value.at(-1)?.id;
	if (moreFetching.value || !untilId || !canFetchMore.value) return false;
	const current = messages.value;
	moreFetching.value = true;
	try {
		const page = { limit: 30, untilId };
		const newMessages = props.userId
			? await misskeyApi('chat/messages/user-timeline', { userId: props.userId, ...page })
			: await misskeyApi('chat/messages/room-timeline', { roomId: room.value!.id, ...page });
		if (disposed || current !== messages.value || (props.roomId && !room.value?.isJoined)) return false;
		const existingIds = new Set(current.map(m => m.id));
		current.push(...newMessages.filter(m => !existingIds.has(m.id) && !deletedMessageIds.has(m.id)).map(x => normalizeMessage(x)));
		canFetchMore.value = newMessages.length === page.limit && current.at(-1)?.id !== untilId;
		return true;
	} catch {
		os.toast(i18n.ts._communityContent.failed);
		return false;
	} finally {
		moreFetching.value = false;
	}
}

let pinVersion = 0;

async function loadPinnedMessage() {
	const version = ++pinVersion;
	const messageId = room.value?.pinnedMessageId;
	if (!room.value?.isJoined || !messageId || deletedMessageIds.has(messageId)) {
		pinnedMessage.value = null;
		return;
	}
	if (pinnedMessage.value?.id !== messageId) pinnedMessage.value = null;
	try {
		const message = await misskeyApi('chat/messages/show', { messageId }, undefined, AbortSignal.timeout?.(15000));
		if (version !== pinVersion || disposed || !room.value?.isJoined || !belongsToCurrentContext(message) || deletedMessageIds.has(messageId)) return;
		if (message.replyId && deletedMessageIds.has(message.replyId)) message.replyPreview = null;
		pinnedMessage.value = message;
	} catch {
		if (version === pinVersion) pinnedMessage.value = null;
	}
}

let directRequest = 0;
// Look up only new authors, once per batch of room history. Keep shared
// messages readable even when a block prevents personal interactions.
const allowedAuthors = ref(new Set<string>());

function canInteract(authorId: string) {
	return !props.roomId || authorId === $i.id || allowedAuthors.value.has(authorId);
}

if (props.userId) {
	useRelationshipRefresh(() => { void refreshPermission(); }, true);
} else if (props.roomId) {
	let checked = new Set<string>();
	const authors = computed(() => {
		const ids = new Set(messages.value.filter(m => m.type === 'message').map(m => m.fromUserId));
		if (pinnedMessage.value) ids.add(pinnedMessage.value.fromUserId);
		ids.delete($i.id);
		return [...ids];
	});

	async function checkAuthors() {
		const batch = checked;
		const ids = authors.value.filter(id => !batch.has(id)).slice(0, 100);
		if (!ids.length) return;
		for (const id of ids) batch.add(id);
		try {
			const result = await misskeyApi('users/relation', { userId: ids }, undefined, AbortSignal.timeout?.(15000));
			if (batch !== checked || disposed) return;
			for (const relation of Array.isArray(result) ? result : [result]) {
				if (relation.isBlocked || relation.isBlocking) {
					for (const message of messages.value) {
						if (message.fromUserId === relation.id) formEl.value?.replyDeleted(message.id);
					}
					if (pinnedMessage.value?.fromUserId === relation.id) formEl.value?.replyDeleted(pinnedMessage.value.id);
				} else {
					allowedAuthors.value.add(relation.id);
				}
			}
		} catch {
			for (const id of ids) batch.delete(id);
			return;
		}
		if (ids.length === 100) void checkAuthors();
	}

	watch(authors, checkAuthors);
	useRelationshipRefresh(() => {
		checked = new Set();
		allowedAuthors.value.clear();
		void checkAuthors();
	}, true, true);
}

async function refreshPermission() {
	if (!props.userId) return refreshRoomState();
	if (!isActivated || disposed || !user.value) return;
	const request = ++directRequest;
	try {
		const updated = await misskeyApi('chat/peer', { userId: props.userId }, undefined, AbortSignal.timeout?.(15000));
		if (!disposed && isActivated && request === directRequest && updated.user.id === user.value?.id) {
			user.value = updated.user;
			hasApprovalFromOtherUser.value = updated.hasReplyApproval;
		}
	} catch {
		// A failed request does not prove a relationship change.
	}
}

// The server remains authoritative, including extensions made while offline.
watch(() => room.value?.speakMutedUntil, (until, _, onCleanup) => {
	if (!until || !room.value?.isSpeakMuted) return;
	const delay = Date.parse(until) - Date.now();
	if (!Number.isFinite(delay) || delay > 2147483000) return;
	const timer = window.setTimeout(() => {
		if (!window.document.hidden && room.value?.isSpeakMuted) void refreshRoomState();
	}, Math.max(0, delay) + 250);
	onCleanup(() => window.clearTimeout(timer));
});

function clearRoomTimeline() {
	cancelRecovery();
	subscriptionReady = false;
	connection.value?.dispose();
	connection.value = null;
	clearConnectionNotice();
	pendingRead = null;
	messages.value = [];
	pinVersion++;
	pinnedMessage.value = null;
	returnStack.value = [];
	fromSearch.value = awayFromLatest.value = showIndicator.value = false;
}

async function refreshRoomState() {
	if (!initialized.value || !isActivated || props.roomId == null || disposed) return;
	if (refreshingRoom) {
		recheckMembership = true;
		return;
	}
	refreshingRoom = true;
	const version = ++roomVersion;
	const roomId = props.roomId;
	const current = () => version === roomVersion && !disposed && isActivated && props.roomId === roomId && room.value?.id === roomId;

	try {
		const updatedRoom = await misskeyApi('chat/rooms/show', { roomId }, undefined, AbortSignal.timeout?.(15000));
		if (!current()) return;
		if (updatedRoom.isJoined && !connection.value) {
			await initialize();
			return;
		}
		if (updatedRoom.isJoined) requestRejected.value = false;
		room.value = updatedRoom;
		emitChatRoomUpdated(updatedRoom.id, updatedRoom);
		if (!updatedRoom.isJoined) clearRoomTimeline();
	} catch (err) {
		// Private rooms disappear from rooms/show after removal. A timeout
		// or a stale response must not evict a conversation that is still valid.
		if (!current() || (err as { code?: string } | null)?.code !== 'NO_SUCH_ROOM') return;
		clearRoomTimeline();
		room.value = null;
		tab.value = 'chat';
		initialized.value = false;
		fetchError.value = 'notFound';
	} finally {
		refreshingRoom = false;
		if (recheckMembership) {
			recheckMembership = false;
			void refreshRoomState();
		}
	}
}

function onConfirmed(message: Misskey.entities.ChatMessageLite) {
	onMessage(message);
	// A stream echo can arrive before the send response. Only a local send
	// should take the reader back to the bottom.
	if (messages.value[0]?.id === message.id && tab.value === 'chat') void nextTick(onIndicatorClick);
}

let anchoring = false;

function onMessage(message: Misskey.entities.ChatMessageLite) {
	if (user.value && message.fromUserId === user.value.id) hasApprovalFromOtherUser.value = true;
	if (deletedMessageIds.has(message.id) || !insertChatMessage(messages.value, normalizeMessage(message), canFetchMore.value)) return;
	// Only the main channel knows whether this unread message should make a sound.
	if (room.value != null && message.type === 'system') {
		const event = message.systemEvent?.type;
		const ownRoleChange = (event === 'member_demoted' || event === 'member_promoted' || event === 'owner_transferred') &&
			(message.systemEvent?.targetUserId === $i.id || (event === 'owner_transferred' && room.value.ownerId === $i.id));
		if (!ownRoleChange && (event?.startsWith('member_') || event === 'owner_transferred' || event === 'invitation_created' || event === 'join_request_accepted')) {
			membersRevision.value++;
		}
		void refreshRoomState();
	}

	const scroller = getScrollContainer(timelineEl.value);
	if (message.type === 'message' && message.fromUserId !== $i.id && (!pendingRead || message.id > pendingRead)) {
		pendingRead = message.id;
		showIndicator.value = true;
	}
	if (!scroller || !isActivated || tab.value !== 'chat' || locating || restoring) return;
	if (nearLatest(scroller.scrollTop)) {
		if (!window.document.hidden) void nextTick(catchUp);
		return;
	}
	// Measure the previous DOM before Vue patches the reversed message list.
	if (anchoring) return;
	const anchor = scroller.querySelector<HTMLElement>('[data-message-id]');
	if (!anchor) return;
	const top = anchor.getBoundingClientRect().top;
	anchoring = true;
	void nextTick(() => {
		anchoring = false;
		if (anchor.isConnected && isActivated && tab.value === 'chat' && !locating && !restoring) {
			scroller.scrollTop += anchor.getBoundingClientRect().top - top;
		}
	});
}

function onDeleted(id: string) {
	if (deletedMessageIds.has(id)) return;
	deletedMessageIds.add(id);
	returnStack.value = returnStack.value.filter(key => key !== id);
	formEl.value?.replyDeleted(id);
	for (const item of messages.value) {
		if (item.replyId === id) item.replyPreview = null;
	}
	if (pinnedMessage.value?.replyId === id) pinnedMessage.value.replyPreview = null;
	const index = messages.value.findIndex(m => m.id === id);
	if (index !== -1) {
		messages.value.splice(index, 1);
	}

	if (room.value?.pinnedMessageId === id) {
		pinnedMessage.value = null;
		void refreshRoomState();
	}
}

type ReactionEvent = Parameters<Misskey.Channels['chatUser']['events']['react']>[0];

function onReact(ctx: ReactionEvent) {
	const message = messageIndex.value.get(ctx.messageId) ?? (pinnedMessage.value?.id === ctx.messageId ? pinnedMessage.value : null);
	if (!message) return;
	const actor = reactionUser(message.fromUserId, ctx.user);
	if (!actor || message.reactions.some(row => row.reaction === ctx.reaction && row.user?.id === actor.id)) return;
	message.reactions = [...message.reactions, { reaction: ctx.reaction, user: actor }];
	if (pinnedMessage.value?.id === ctx.messageId) pinnedMessage.value.reactions = message.reactions;
}

function onUnreact(ctx: ReactionEvent) {
	const message = messageIndex.value.get(ctx.messageId) ?? (pinnedMessage.value?.id === ctx.messageId ? pinnedMessage.value : null);
	if (!message) return;
	const actor = reactionUser(message.fromUserId, ctx.user);
	if (!actor) return;
	message.reactions = message.reactions.filter(row => row.reaction !== ctx.reaction || row.user?.id !== actor.id);
	if (pinnedMessage.value?.id === ctx.messageId) pinnedMessage.value.reactions = message.reactions;
}

function startReply(message: NormalizedChatMessage) {
	formEl.value?.replyTo(message);
	if (messages.value[0]?.id === message.id) void nextTick(onIndicatorClick);
}

function onIndicatorClick() {
	const scroller = getScrollContainer(timelineEl.value);
	if (!scroller) return;
	returnStack.value = [];
	fromSearch.value = false;
	scroller.scrollTop = 0;
	catchUp();
}

async function mentionUser(user: Misskey.entities.UserLite) {
	tab.value = 'chat';
	await nextTick();
	formEl.value?.mentionUser(user);
}

function checkMembership() {
	if (!window.document.hidden && room.value && !room.value.isJoined) void refreshRoomState();
}

// Keep the last contiguous cursor even if live events arrive before catch-up.
function rememberCursor() {
	if (initialized.value && resumeCursor === undefined) resumeCursor = messages.value[0]?.id ?? null;
}

let recoveryVersion = 0;
let interruptedAt: string | undefined;
let retryTimer: number | undefined;
let subscriptionTimer: number | undefined;
const retryDelays = [1500, 3000, 6000, 12000, 24000];
let retryAttempt = 0;

function cancelRecovery() {
	rememberCursor();
	recoveryVersion++;
	directRequest++;
	roomVersion++;
	window.clearTimeout(subscriptionTimer);
	window.clearTimeout(retryTimer);
}

function onVisibilityChange() {
	if (window.document.hidden) cancelRecovery();
}

async function recoverMessages(current: NormalizedChatMessage[], valid: () => boolean) {
	// Cursorless timeline requests mark the conversation read on the server.
	// Use a nonzero date predating chat when the conversation was empty.
	while (valid() && resumeCursor !== undefined) {
		const cursor: string | null = resumeCursor;
		const page = cursor ? { limit: 100, sinceId: cursor } : { limit: 100, sinceDate: Date.UTC(2020, 0, 1) };
		const rows = props.userId
			? await misskeyApi('chat/messages/user-timeline', { userId: props.userId, ...page }, undefined, AbortSignal.timeout?.(15000))
			: await misskeyApi('chat/messages/room-timeline', { roomId: props.roomId!, ...page }, undefined, AbortSignal.timeout?.(15000));
		if (!valid()) return;
		const scroller = getScrollContainer(timelineEl.value);
		const anchor = scroller && !nearLatest(scroller.scrollTop) && !locating ? messageElements.get(current[0]?.id) : null;
		const top = anchor?.getBoundingClientRect().top;
		for (const row of rows) {
			if (deletedMessageIds.has(row.id) || !insertChatMessage(current, normalizeMessage(row), canFetchMore.value)) continue;
			if (row.type === 'system' && room.value) recheckMembership = true;
			if (row.type === 'message' && row.fromUserId !== $i.id && (!pendingRead || row.id > pendingRead)) {
				pendingRead = row.id;
				showIndicator.value = true;
			}
		}
		const next = rows.at(-1)?.id;
		const advanced = next != null && (!cursor || next > cursor);
		const more = rows.length === page.limit && advanced;
		// A successful send over HTTP can arrive while the socket is still
		// offline. Keep the last contiguous server cursor until it reconnects.
		resumeCursor = more || !subscriptionReady || useStream().state !== 'connected' ? (advanced ? next : cursor) : undefined;
		await nextTick();
		if (!valid()) return;
		if (scroller && anchor?.isConnected && top != null && !locating) scroller.scrollTop += anchor.getBoundingClientRect().top - top;
		catchUp();
		if (!more) {
			if (recheckMembership && !refreshingRoom) {
				recheckMembership = false;
				void refreshRoomState();
			}
			return;
		}
	}
}

// A disconnect can also skip deletion events for quoted sources.
let refreshingReplies = false;
let refreshAgain = false;

const reconnecting = ref(false);
const syncFailed = ref(false);
let connectionNotice: number | undefined;

function clearConnectionNotice() {
	window.clearTimeout(connectionNotice);
	connectionNotice = undefined;
	reconnecting.value = false;
	syncFailed.value = false;
}

function waitForConnection() {
	if (!connection.value || connectionNotice != null) return;
	connectionNotice = window.setTimeout(() => {
		reconnecting.value = true;
	}, 1500);
}

function subscribe() {
	if (user.value) {
		connection.value = useStream().useChannel('chatUser', { otherId: user.value.id });
		connection.value.on('message', onMessage);
		connection.value.on('deleted', onDeleted);
		connection.value.on('react', onReact);
		connection.value.on('unreact', onUnreact);
	} else if (room.value?.isJoined) {
		connection.value = useStream().useChannel('chatRoom', { roomId: room.value.id });
		connection.value.on('roomModerated', () => {
			membersRevision.value++;
			void refreshRoomState();
		});
		connection.value.on('message', onMessage);
		connection.value.on('deleted', onDeleted);
		connection.value.on('react', onReact);
		connection.value.on('unreact', onUnreact);
	}
}

function retrySync() {
	if (!syncFailed.value || !connection.value || navigator.onLine === false || !isActivated) return;
	clearConnectionNotice();
	if (subscriptionReady) {
		void refreshReplies();
		return;
	}
	// Replace only the unconfirmed subscription. Keep the conversation,
	// pending read cursor and composer mounted.
	cancelRecovery();
	connection.value.dispose();
	firstSubscription = false;
	subscribe();
	waitForConnection();
	if (useStream().state === 'connected') onConnected();
}

function onOffline() {
	interruptedAt = messages.value[0]?.id ?? interruptedAt;
	cancelRecovery();
}

function onDisconnected() {
	syncFailed.value = false;
	waitForConnection();
	subscriptionReady = false;
	firstSubscription = false;
	onOffline();
}

function onConnected() {
	if (!connection.value) {
		void refreshReplies();
		return;
	}
	// A denied subscription has no confirmation (e.g. removed from a room).
	// Recheck permissions over HTTP without acknowledging any messages.
	window.clearTimeout(subscriptionTimer);
	subscriptionTimer = window.setTimeout(() => {
		if (subscriptionReady || !connection.value) return;
		clearConnectionNotice();
		syncFailed.value = true;
		void refreshReplies();
	}, 2500);
}

function onSubscribed({ id }: { id: string }) {
	if (id !== connection.value?.id || subscriptionReady || useStream().state !== 'connected') return;
	window.clearTimeout(subscriptionTimer);
	subscriptionReady = true;
	// An in-flight HTTP snapshot may predate the subscription.
	if (refreshingReplies) cancelRecovery();
	const initial = firstSubscription;
	firstSubscription = false;
	void refreshReplies(false, initial);
}

async function refreshReplies(retry = false, initial = false) {
	if (disposed || !isActivated || window.document.hidden || navigator.onLine === false) return;
	if (!initialized.value) {
		if (fetchError.value === 'error' && !props.inviteCode) void initialize();
		return;
	}
	window.clearTimeout(retryTimer);
	if (!retry) retryAttempt = 0;
	if (refreshingReplies) {
		refreshAgain = true;
		return;
	}
	refreshingReplies = true;
	rememberCursor();
	const version = recoveryVersion;
	const current = messages.value;
	const valid = () => version === recoveryVersion && !disposed && isActivated && !window.document.hidden && current === messages.value && (!props.roomId || isJoinedRoom.value);
	try {
		if (!initial) {
			await refreshPermission();
			if (valid() && props.roomId) membersRevision.value++;
		}
		await recoverMessages(current, valid);
		if (valid() && subscriptionReady && resumeCursor === undefined) clearConnectionNotice();
		if (initial || !valid()) return;
		formEl.value?.refreshReply();
		// The sinceId cursor cannot report withdrawals and reactions on older
		// messages. Only a real interruption requires checking loaded history.
		const sources = new Set<string>();
		for (const item of [pinnedMessage.value, ...current]) {
			if (item?.replyId && item.replyPreview) sources.add(item.replyId);
			if (interruptedAt && item?.type === 'message' && item.id <= interruptedAt) sources.add(item.id);
		}
		const ids = [...sources];
		for (let i = 0; i < ids.length && valid(); i += 100) {
			const messageIds = ids.slice(i, i + 100);
			const previous = new Map(messageIds.map(id => [id, messageIndex.value.get(id)?.reactions]));
			const pinReactions = pinnedMessage.value?.reactions;
			const page = { messageIds, limit: messageIds.length };
			const found = props.userId
				? await misskeyApi('chat/messages/user-timeline', { userId: props.userId, ...page }, undefined, AbortSignal.timeout?.(15000))
				: await misskeyApi('chat/messages/room-timeline', { roomId: props.roomId!, ...page }, undefined, AbortSignal.timeout?.(15000));
			if (!valid()) return;
			const present = new Set(found.map(item => item.id));
			if (present.size !== found.length || found.some(item => !messageIds.includes(item.id))) {
				throw new Error('Invalid chat history snapshot');
			}
			for (const row of found) {
				const item = messageIndex.value.get(row.id);
				// A live reaction received during this read wins over its snapshot.
				if (item && item.reactions === previous.get(row.id)) item.reactions = normalizeMessage(row).reactions;
				if (pinnedMessage.value?.id === row.id && pinnedMessage.value.reactions === pinReactions) {
					pinnedMessage.value.reactions = normalizeMessage(row).reactions;
				}
			}
			for (const id of messageIds) {
				if (!present.has(id)) onDeleted(id);
			}
		}
		if (valid() && subscriptionReady) interruptedAt = undefined;
	} catch (err) {
		// Only retry interrupted reads. A failed check is not evidence of deletion.
		const code = (err as { code?: unknown } | null)?.code;
		if (!valid() || refreshAgain) return;
		// The timeline also returns NO_SUCH_ROOM for public groups after
		// removal. Query room info so those groups keep their join action.
		if (props.roomId && code === 'NO_SUCH_ROOM') {
			await refreshRoomState();
		} else if (retryAttempt < retryDelays.length && (typeof code !== 'string' || code === 'INTERNAL_ERROR' || code === 'RATE_LIMIT_EXCEEDED')) {
			retryTimer = window.setTimeout(() => void refreshReplies(true), retryDelays[retryAttempt++]);
		} else if (subscriptionReady) {
			clearConnectionNotice();
			syncFailed.value = true;
		}
	} finally {
		refreshingReplies = false;
		if (refreshAgain) {
			refreshAgain = false;
			void refreshReplies();
		}
	}
}

onBeforeUnmount(onAppResume(() => {
	if (connection.value && !subscriptionReady && useStream().state === 'connected') onConnected();
	void refreshReplies();
	catchUp();
}));

useInterval(() => {
	if (!isActivated || refreshingRoom) return;
	if (room.value?.joinRequestExists) checkMembership();
	else if (room.value?.isPaused || room.value?.isSpeakMuted || (user.value && !canUseChatForm.value && $i.policies.chatAvailability === 'available')) void refreshPermission();
}, 30000, { immediate: false, afterMounted: true });

useGlobalEvent('chatJoinRequestResolved', ({ roomId, accepted }) => {
	if (props.roomId !== roomId) return;
	requestRejected.value = !accepted;
	if (initializing.value) {
		recheckMembership = true;
		return;
	}
	if (isActivated && !window.document.hidden) void refreshRoomState();
});

onMounted(() => {
	window.document.addEventListener('visibilitychange', onVisibilityChange);
	window.addEventListener('offline', onOffline);
	useStream().on('_disconnected_', onDisconnected);
	useStream().on('connected', onSubscribed);
	useStream().on('_connected_', onConnected);
	initialize();
});

onActivated(() => {
	if (!initialized.value) {
		initialize();
	} else {
		void refreshReplies();
	}
});

onBeforeUnmount(() => {
	disposed = true;
	clearConnectionNotice();
	cancelRecovery();
	window.removeEventListener('offline', onOffline);
	useStream().off('_disconnected_', onDisconnected);
	useStream().off('connected', onSubscribed);
	useStream().off('_connected_', onConnected);
	connection.value?.dispose();
	window.document.removeEventListener('visibilitychange', onVisibilityChange);
	window.clearTimeout(highlightTimeoutHandle);
});

async function inviteUser(onInvited?: (invitation: Misskey.entities.ChatRoomInvitation) => Promise<void> | void) {
	if (!room.value?.canInvite) return;

	const roomId = room.value.id;
	const invitee = await os.selectUser({ includeSelf: false, localOnly: true });
	if (disposed || !isActivated || room.value?.id !== roomId || !room.value.canInvite || $i.policies.chatAvailability !== 'available') return;
	const invitation = await os.apiWithDialog('chat/rooms/invitations/create', {
		roomId,
		userId: invitee.id,
	}, undefined, {
		'cf4f7a0e-18fe-46b5-b768-9950defa1681': {
			title: i18n.ts._groupChat.invite,
			text: i18n.ts._groupChat.alreadyInvited,
		},
		'09d36d36-2eff-49cf-ad9c-714f2f22f061': {
			title: i18n.ts._groupChat.invite,
			text: i18n.ts._groupChat.alreadyMember,
		},
		'2fe10100-3628-4960-a8ca-2d7f1996758f': {
			title: i18n.ts._groupChat.invite,
			text: i18n.ts._groupChat.full,
		},
		'f24758f4-d12e-47f9-86d2-95a4d1c78029': {
			title: i18n.ts._groupChat.invite,
			text: i18n.ts._groupChat.self,
		},
	});

	emitChatRoomCollectionsInvalidated(roomId, ['invitations']);
	emitChatHomeInvalidated({
		reason: 'room-invitation-created',
		roomId,
		scopes: ['invitations'],
	});

	if (!disposed && room.value?.id === roomId && room.value.canInvite) await onInvited?.(invitation);
}

async function requestToJoinRoom() {
	if (room.value == null || room.value.isJoined) return;

	const { canceled, result } = await os.inputText({
		title: i18n.ts._groupChat.joinRequest,
		text: i18n.ts._groupChat.requestReason,
		maxLength: 1024,
	});
	if (canceled || disposed || !room.value || room.value.isJoined || room.value.joinRequestExists) return;

	requestRejected.value = false;
	await os.apiWithDialog('chat/rooms/requests/create', {
		roomId: room.value.id,
		message: result ?? undefined,
	}, undefined, {
		'41333c6f-0e26-46d7-8f2b-c47f714b4d87': {
			title: i18n.ts._groupChat.joinRequest,
			text: i18n.ts._groupChat.selfRequest,
		},
		'b304846f-e151-434c-88a5-f3961473f679': {
			title: i18n.ts._groupChat.joinRequest,
			text: i18n.ts._groupChat.alreadyJoined,
		},
		'e4c83205-738b-4ee5-89fc-7c0b7081e609': {
			title: i18n.ts._groupChat.joinRequest,
			text: i18n.ts._groupChat.invitedAlready,
		},
		'7d49d89f-e6d3-4601-a337-5afee4c5501c': {
			title: i18n.ts._groupChat.joinRequest,
			text: i18n.ts._groupChat.inReview,
		},
	});

	if (disposed || !room.value || room.value.isJoined) return;
	room.value = {
		...room.value,
		joinRequestExists: true,
	};
	emitChatRoomUpdated(room.value.id, {
		joinRequestExists: true,
	});
	emitChatRoomCollectionsInvalidated(room.value.id, ['myRequests']);
	emitChatHomeInvalidated({
		reason: 'room-join-request-created',
		roomId: room.value.id,
		scopes: ['myRequests', 'counts'],
	});
	void refreshRoomState();
}

const joining = ref(false);

async function acceptRoomInvitation(roomId: string) {
	await os.apiWithDialog('chat/rooms/join', { roomId });
	emitChatRoomUpdated(roomId, { isJoined: true, invitationExists: false, joinRequestExists: false });
	emitChatRoomCollectionsInvalidated(roomId, ['myInvitations', 'joiningRooms', 'myRequests']);
	emitChatHomeInvalidated({ reason: 'room-joined-from-invitation', roomId, scopes: ['myInvitations', 'joiningRooms', 'myRequests', 'counts'] });
	if (!disposed && room.value?.id === roomId && !room.value.isJoined) await initialize();
}

async function handleRoomJoinCta() {
	if (joining.value || roomJoinCta.value.disabled || !room.value) return;
	joining.value = true;
	roomVersion++;
	try {
		switch (roomJoinCta.value.action) {
			case 'accept': await acceptRoomInvitation(room.value.id); break;
			case 'request': await requestToJoinRoom(); break;
			case 'cancel-request': await cancelJoinRequest(); break;
		}
	} catch {
		// The dialog reports the error. An approval may have won the race.
		await refreshRoomState();
	} finally {
		joining.value = false;
	}
}

async function cancelJoinRequest() {
	if (room.value == null || room.value.isJoined || !room.value.joinRequestExists) return;

	await os.apiWithDialog('chat/rooms/requests/cancel', {
		roomId: room.value.id,
	});

	if (disposed || !room.value || room.value.isJoined) return;
	room.value = {
		...room.value,
		joinRequestExists: false,
	};
	emitChatRoomUpdated(room.value.id, {
		joinRequestExists: false,
	});
	emitChatRoomCollectionsInvalidated(room.value.id, ['myRequests']);
	emitChatHomeInvalidated({
		reason: 'room-join-request-canceled',
		roomId: room.value.id,
		scopes: ['myRequests', 'counts'],
	});
	void refreshRoomState();
}

async function leaveRoom() {
	if (room.value == null) return;

	const roomId = room.value.id;
	const { canceled } = await os.confirm({
		type: 'warning',
		danger: true,
		plainText: true,
		okText: i18n.ts._chat.leave,
		text: i18n.tsx._messageCenter.leaveRoomConfirm({ name: room.value.name }),
	});
	if (canceled || room.value?.id !== roomId) return;

	await os.apiWithDialog('chat/rooms/leave', {
		roomId,
	});

	emitChatRoomCollectionsInvalidated(roomId, ['joiningRooms']);
	emitChatHomeInvalidated({
		reason: 'room-left',
		roomId,
		scopes: ['joiningRooms', 'counts'],
	});
	if (room.value?.id === roomId) router.push('/chat');
}

async function togglePinnedMessage(messageId: string | null) {
	if (room.value == null) return;

	const updated = await os.apiWithDialog('chat/rooms/pin-message', {
		roomId: room.value.id,
		messageId,
	});
	room.value = updated;
	await loadPinnedMessage();
}

function onRoomUpdated(updated: Misskey.entities.ChatRoom) {
	room.value = updated;
	emitChatRoomUpdated(updated.id, updated);
}

useGlobalEvent('chatHomeInvalidated', ({ roomId, reason }) => {
	if (!roomId || roomId !== props.roomId || (reason !== 'room-left' && reason !== 'room-deleted')) return;
	membershipRevision++;
	roomVersion++;
	clearRoomTimeline();
	tab.value = 'chat';
	if (room.value) room.value = {
		...room.value,
		isJoined: false,
		announcement: '',
		isMuted: false,
		isSpeakMuted: false,
		canPinMessages: false,
	};
	if (reason === 'room-deleted') {
		room.value = null;
		initialized.value = false;
		fetchError.value = 'notFound';
	} else {
		void refreshRoomState();
	}
});

useGlobalEvent('chatRoomUpdated', ({ roomId, patch }) => {
	if (room.value == null || room.value.id !== roomId) return;
	if (refreshingRoom && patch.isMuted != null && Object.keys(patch).length === 1) {
		roomVersion++;
		recheckMembership = true;
	}

	room.value = {
		...room.value,
		...patch,
	};
});

function back() {
	if (tab.value === 'members' || tab.value === 'info') tab.value = 'details';
	else if (tab.value !== 'chat') tab.value = 'chat';
	else if (router === mainRouter && window.history.state?.fromConversationList) window.history.back();
	else emit('returnToInbox');
}

async function reportTarget() {
	const target = room.value;
	const peer = user.value;
	if (!peer && (!target || target.ownerId === $i.id)) return;
	const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkAbuseReportWindow.vue').then(x => x.default), {
		user: peer ?? target!.owner,
		...(target ? {
			preview: { text: target.name },
			evidence: { kind: 'content' as const, url: new URL('/chat/room/' + target.id, window.location.origin).href },
		} : {}),
	}, { closed: () => dispose() });
}

const dismissed = ref('');
const canMute = computed(() => room.value?.isJoined && room.value.ownerId !== $i.id && $i.policies.chatAvailability === 'available');
const muting = ref(false);

async function toggleMute() {
	if (muting.value || !room.value?.isJoined) return;
	const roomId = room.value.id;
	const mute = !room.value.isMuted;
	muting.value = true;
	try {
		await os.apiWithDialog('chat/rooms/mute', { roomId, mute });
		emitChatRoomUpdated(roomId, { isMuted: mute });
		os.toast(mute ? i18n.ts._roomDaily.muteHint : i18n.ts._roomDaily.notify);
	} finally {
		muting.value = false;
	}
}

const tab = ref('chat');
const discussion = ref<string | null>(null);
useGlobalEvent('communityTopicPreferencesChanged', () => {
	if (discussion.value && hiddenTopics().includes(discussion.value)) discussion.value = null;
});
// Group descriptions are free text. Confirm the explicit title against the
// viewer's public topics before offering a way out of the approval queue.
watch(() => {
	const group = room.value;
	if (!group || group.discoverability !== 'public' || group.isPaused || group.id !== props.roomId) return null;
	if (group.isJoined && tab.value !== 'details') return null;
	return roomTopic(group.name);
}, async (tag, _, cleanup) => {
	discussion.value = null;
	if (!tag) return;
	const controller = new AbortController();
	const timer = window.setTimeout(() => controller.abort(), 8000);
	cleanup(() => {
		window.clearTimeout(timer);
		controller.abort();
	});
	try {
		const rows = await misskeyApi('hashtags/discover', { query: tag, limit: 1 }, undefined, controller.signal);
		if (!controller.signal.aborted && rows[0]?.tag === tag && !hiddenTopics().includes(tag)) discussion.value = tag;
	} catch {
		// Optional public topic. Joining and chatting don't depend on this lookup.
	} finally {
		window.clearTimeout(timer);
	}
}, { immediate: true, flush: 'sync' });
const scrollHost = useTemplateRef('scrollHost');
const offsets = new Map<string, number>();
let restoring = false;
let chatAnchor: { id: string; top: number } | undefined;
watch(tab, async (current, previous) => {
	const page = scrollHost.value?.firstElementChild;
	if (!(page instanceof HTMLElement)) return;
	restoring = true;
	offsets.set(previous, page.scrollTop);
	if (previous === 'chat') {
		chatAnchor = undefined;
		if (!nearLatest(page.scrollTop)) {
			const { top: edge, bottom } = page.getBoundingClientRect();
			for (const [id, item] of messageElements) {
				const rect = item.getBoundingClientRect();
				if (rect.bottom > edge && rect.top < bottom) {
					chatAnchor = { id, top: rect.top - edge };
					break;
				}
			}
		}
	}
	await nextTick();
	if (disposed || tab.value !== current) return;
	restoring = false;
	if (current === 'chat' && locating) return;
	page.scrollTop = offsets.get(current) ?? 0;
	if (current !== 'chat') return;
	if (chatAnchor) {
		const item = messageElements.get(chatAnchor.id);
		if (item) page.scrollTop += item.getBoundingClientRect().top - page.getBoundingClientRect().top - chatAnchor.top;
	}
	catchUp();
});

const members = ref<Misskey.entities.UserLite[]>([]);
useGlobalEvent('chatRoomCollectionsInvalidated', payload => {
	if (tab.value !== 'details' || !payload.scopes.includes('requests')) return;
	if (payload.roomId == null || payload.roomId === props.roomId) void refreshRoomState();
});
watch([tab, () => room.value?.isJoined, membersRevision, () => room.value?.ownerId], async ([current], [previous], onCleanup) => {
	if (current !== 'details' || !room.value?.isJoined) return;
	const controller = new AbortController();
	onCleanup(() => controller.abort());
	const { owner, id } = room.value;
	if (previous !== 'details' || members.value[0]?.id !== owner.id) members.value = [owner];
	const list = await misskeyApi('chat/rooms/members', { roomId: id, limit: 5 }, undefined, controller.signal).catch(() => []);
	if (controller.signal.aborted) return;
	members.value = [owner, ...list.flatMap(m => m.user && m.user.id !== owner.id ? [m.user] : [])].slice(0, 5);
});

const headerTabs = computed(() => room.value ? [{
	key: 'chat',
	title: i18n.ts._communityContent.chat,
	icon: 'ti ti-messages',
}, {
	key: 'details',
	title: i18n.ts._messageCenter.details,
	icon: 'ti ti-info-circle',
}, ...(room.value.isJoined ? [{
	key: 'members',
	title: i18n.ts.members,
	icon: 'ti ti-users',
}, {
	key: 'search',
	title: i18n.ts._groupChat.find,
	icon: 'ti ti-search',
}] : []), ...(room.value.isJoined && $i.policies.chatAvailability === 'available' &&
	(room.value.ownerId === $i.id || room.value.myRole === 'admin' || room.value.canInvite || room.value.canManageAnnouncement) ? [{
	key: 'info',
	title: i18n.ts.settings,
	icon: 'ti ti-settings',
}] : [])] : [{
	key: 'chat',
	title: i18n.ts._communityContent.chat,
	icon: 'ti ti-messages',
}, {
	key: 'search',
	title: i18n.ts._groupChat.find,
	icon: 'ti ti-search',
}]);

watch(headerTabs, () => {
	if (!headerTabs.value.some(headerTab => headerTab.key === tab.value)) {
		tab.value = 'chat';
	}
}, {
	immediate: true,
});

watch(() => [initialized.value, props.messageId] as const, ([ready, messageId]) => {
	if (!ready || messageId == null) return;
	void ensureMessageVisible(messageId);
}, {
	immediate: true,
});

watch(() => [room.value?.id, room.value?.isJoined, room.value?.pinnedMessageId] as const, () => {
	loadPinnedMessage();
}, {
	immediate: true,
});

definePage(computed(() => {
	if (initialized.value) {
		if (user.value) {
			return {
				userName: user.value,
				title: user.value.name ?? user.value.username,
				avatar: user.value,
			};
		} else if (room.value) {
			return {
				title: room.value.name,
				icon: 'ti ti-users',
			};
		} else {
			return {
				title: i18n.ts._communityContent.chat,
			};
		}
	} else {
		return {
			title: i18n.ts._communityContent.chat,
		};
	}
}));
</script>

<style lang="scss" module>
.transition_x_move,
.transition_x_enterActive,
.transition_x_leaveActive {
	transition: opacity 0.2s cubic-bezier(0,.5,.5,1), transform 0.2s cubic-bezier(0,.5,.5,1) !important;
}
.transition_x_enterFrom,
.transition_x_leaveTo {
	opacity: 0;
	transform: translateY(6px);
}
.transition_x_leaveActive {
	position: absolute;
}

.pane {
	display: flex;
	flex-direction: column;
	min-width: 0;
	flex: 1;
	container: chat-pane / size;
}

// Keep the header, scrollbar and input anchored. Only reveal loaded messages.
.enter .stream {
	animation: reveal var(--MI-motionNormal) var(--MI-motionEase);
}

@keyframes reveal {
	from { opacity: 0; }
	to { opacity: 1; }
}

.scroll {
	min-height: 0;
	flex: 1;
	container-type: size;
}

.page { overflow-y: auto; }

.bar, .bulletin, .identity, .tool {
	display: flex;
	align-items: center;
}

.bar, .bulletin {
	flex: none;
	padding-inline: 14px;
	min-height: var(--community-header-height, 54px);
	background: var(--MI_THEME-panel);
	border-bottom: 1px solid var(--MI_THEME-divider);
	box-sizing: border-box;
}

@container chat-pane (max-height: 300px) {
	.bar, .bulletin { min-height: 44px; }
}

.pageTitle { flex: 1; text-align: center; margin-right: 44px; font-size: 1.1rem; }
.tool { flex: none; justify-content: center; width: 44px; height: 44px; font-size: 20px; border-radius: 50%; }
.tool:hover { background: var(--MI_THEME-bg); }

.identity {
	flex: 1;
	min-width: 0;
	gap: 10px;
	min-height: 44px;
	font-size: .92rem;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	b { font-size: 1.12rem; color: var(--MI_THEME-fg); }
	> span:last-child {
		flex: 0 1 auto;
		max-width: 45%;
		white-space: nowrap;
	}
	> img { border-radius: 12px; object-fit: cover; }
}

.connectionStatus {
	flex: none;
	max-width: 36%;
	font-size: .88rem;
	color: var(--MI_THEME-accent);
}

.portrait { width: 38px; height: 38px; flex: none; }
.bulletin {
	box-sizing: border-box;
	width: 100%;
	min-height: 44px;
	> button:first-child {
		display: flex;
		align-items: center;
		min-width: 0;
		flex: 1;
		min-height: 44px;
		gap: 8px;
	}
	.tool { font-size: 16px; }
	gap: 10px;
	font-size: .9rem;
	color: var(--MI_THEME-accent);
	white-space: nowrap;
	span { min-width: 0; flex: 1; text-align: start; }
	&[role="status"] {
		white-space: normal;
		> button { flex: none; min-height: 44px; }
	}
}

.stamp { color: var(--MI_THEME-muted, var(--MI_THEME-fg)); font-size: .86rem; text-align: center; }
.stream { padding: 18px 24px; }
.messages { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }

@container (max-width: 580px) {
	.bar { padding-inline: 4px; }
	.bulletin { padding-inline: 16px; }
	.stream { padding: 16px 14px; }
	.messages { gap: 6px; }
}

.details {
	background: var(--MI_THEME-panel);
	padding: 0 18px 16px;
	overflow-wrap: anywhere;
	p { color: var(--MI_THEME-muted, var(--MI_THEME-fg)); white-space: pre-wrap; line-height: 1.7; }
	> button {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: 54px;
		gap: 12px;
		border-top: 1px solid var(--MI_THEME-divider);
		i:first-child { color: var(--MI_THEME-accent); }
		i:last-child:not(:first-child) { margin-inline-start: auto; }
	}
}

.details > button.leave {
	color: var(--MI_THEME-error);
	i:first-child { color: inherit; }
}

.switch {
	display: flex;
	width: 36px;
	border-radius: 20px;
	padding: 3px;
	margin-inline-start: auto;
	background: var(--MI_THEME-divider);
	&::after {
		content: '';
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: var(--MI_THEME-panel);
		box-shadow: 0 1px 5px var(--MI_THEME-shadow);
	}
	[aria-checked=true] & { justify-content: flex-end; background: var(--MI_THEME-accent); }
}

.memberStrip {
	display: flex;
	gap: 9px;
	flex-wrap: wrap;
	margin-block: 18px;
	.member, button { width: 42px; height: 42px; }
	button { background: var(--MI_THEME-bg); border-radius: 50%; font-size: 20px; }
}

.summary {
	display: flex;
	align-items: center;
	gap: 12px;
	padding-top: 14px;
	> i {
		display: grid;
		place-items: center;
		flex: none;
		width: 52px;
		height: 52px;
		font-size: 24px;
		border-radius: 16px;
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
	}
	img { position: relative; width: 64px; height: 64px; flex: none; object-fit: cover; border-radius: 16px; border: 4px solid var(--MI_THEME-panel); }
	b { font-size: 1.16rem; }
}

.more {
	margin: 0 auto;
}

.readOnly {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: center;
	gap: 4px 8px;
	min-height: 44px;
	box-sizing: border-box;
	padding: 10px 16px;
	background: var(--MI_THEME-panel);
	color: var(--MI_THEME-fg);
	font-size: .9em;
	line-height: 1.6;
	text-align: center;
	overflow-wrap: anywhere;
}

.footer {
	width: 100%;
	position: relative;
}

.composer {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
}

.new {
	padding-block: 4px;
	background: var(--MI_THEME-bg);
	text-align: center;
}

@container chat-pane (max-height: 510px) {
	.new { padding-block: 0; }
	.new .newButton { min-height: 34px; }
}

.newButton.returnButton {
	background: var(--MI_THEME-panel);
	color: var(--MI_THEME-accent);
	box-shadow: 0 2px 8px var(--MI_THEME-divider);
	margin-inline-end: 6px;
}

.newButton {
	pointer-events: auto;
	display: inline-block;
	margin: 0;
	padding: 0 12px;
	min-height: 44px;
	font-size: 13px;
	border-radius: 22px;
}

.newIcon {
	display: inline-block;
	margin-right: 8px;
}

.roomDescription {
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

.roomHeroAvatar {
	width: 88px;
	height: 88px;
	margin: 0 auto;
	border-radius: 999px;
	overflow: hidden;
	box-shadow:
		0 0 0 1px color-mix(in srgb, var(--MI_THEME-divider) 72%, transparent),
		0 12px 28px color(from var(--MI_THEME-shadow) srgb r g b / 0.12);
}

.roomHeroAvatarImage,
.roomHeroAvatarFallback {
	width: 100%;
	height: 100%;
}

.roomHeroAvatarImage {
	display: block;
	object-fit: cover;
}

.roomHeroAvatarFallback {
	display: grid;
	place-items: center;
	font-size: 2rem;
	color: color-mix(in srgb, var(--MI_THEME-fg) 72%, transparent);
	background:
		radial-gradient(circle at top, color(from var(--MI_THEME-accent) srgb r g b / 0.2), transparent 60%),
		color-mix(in srgb, var(--MI_THEME-panel) 82%, var(--MI_THEME-bg) 18%);
}

.related {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: center;
	gap: 0 18px;
	max-width: 100%;
}
.discussion {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	min-width: 0;
	max-width: 100%;
	min-height: 44px;
	white-space: nowrap;
}
.roomActions {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 8px;
}

.pinnedBox {
	border: solid 1px var(--MI_THEME-divider);
	border-radius: 18px;
	padding: 16px;
	background: color-mix(in srgb, var(--MI_THEME-panel) 92%, var(--MI_THEME-accent) 8%);
}

.pinnedTitle {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-bottom: 12px;
	font-weight: 700;
	color: var(--MI_THEME-accent);
}

.form {
	margin: 0 auto;
	width: 100%;
	max-width: 700px;
}

.messageItem {
	border-radius: 20px;
	scroll-margin: 120px;
	transition: background 0.22s ease, box-shadow 0.22s ease;
}

.messageItemHighlighted {
	background: color(from var(--MI_THEME-accent) srgb r g b / 0.12);
	box-shadow: 0 0 0 1px color(from var(--MI_THEME-accent) srgb r g b / 0.28);
}

.fade-enter-active, .fade-leave-active {
	transition: opacity 0.1s;
}

.fade-enter-from, .fade-leave-to {
	transition: opacity 0.5s;
	opacity: 0;
}

.dateDivider {
	display: flex;
	font-size: var(--MI-captionSize);
	align-items: center;
	justify-content: center;
	gap: 0.5em;
	color: var(--MI_THEME-muted);
	border: solid 0.5px var(--MI_THEME-divider);
	border-radius: 999px;
	width: fit-content;
	padding: 0.5em 1em;
	margin: 0 auto;
}
</style>
