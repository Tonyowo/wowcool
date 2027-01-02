<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<component :is="prefer.s.enablePullToRefresh ? MkPullToRefresh : 'div'" :refresher="() => reload()">
	<div :class="feed.feed">
		<div ref="rootEl" class="ftskorzw" :class="{ wide: !narrow }" style="container-type: inline-size;">
			<div class="main _gaps">
				<div class="profile _gaps">
					<MkAccountMoved v-if="user.movedTo" :movedTo="user.movedTo"/>
					<MkRemoteCaution v-if="user.host != null" :limited="user.canFederate" :href="user.url ?? user.uri!"/>
					<MkInfo v-if="user.host == null && user.username.includes('.')">{{ i18n.ts.isSystemAccount }}</MkInfo>

					<div :key="user.id" class="main _panel" :class="card.card">
						<div ref="bannerEl" class="banner-container" :class="[card.cover, { [card.emptyCover]: !user.bannerUrl }]">
							<div class="banner" :style="style"></div>
						</div>
						<div :class="card.top">
							<div :class="card.portrait"><MkAvatar :class="card.avatar" :user="user" :indicator="!restricted"/></div>
							<div :class="card.actions">
								<button class="_button" :class="card.action" aria-haspopup="menu" :title="i18n.ts.more" :aria-label="i18n.ts.more" @click="menu"><i class="ti ti-dots" aria-hidden="true"></i></button>
								<template v-if="$i?.id === user.id">
									<MkA to="/settings/profile" :class="card.home">{{ i18n.ts._community.editProfile }}</MkA>
								</template>
								<template v-else>
									<button v-if="user.isBlocking" class="_button" :class="card.action" @click="toggleBlock(user)">{{ i18n.ts._communityProtection.unblock }}</button>
									<button v-else-if="user.host && user.canFederate && !user.isBlocked" class="_button" :class="[card.action, card.home]" :title="i18n.ts._communityViewing.contact" :aria-label="i18n.ts._communityViewing.contact" @click="os.post({ specified: user, initialText: '@' + user.username + '@' + user.host + ' ' })">
										<i class="ti ti-mail" aria-hidden="true"></i> {{ i18n.ts._communityRelations.contact }}
									</button>
									<MkA v-else-if="canChat" :class="card.chat" :to="`/chat/user/${user.id}`" :title="i18n.ts._communityRelations.direct" :aria-label="i18n.ts._communityRelations.direct"><i class="ti ti-message-circle" aria-hidden="true"></i><span>{{ i18n.ts._communityRelations.direct }}</span></MkA>
									<MkFollowButton v-if="!user.isBlocking && !user.isBlocked" v-model:user="user" inline full suggested relation class="follow" :class="{ invite: !user.isFollowing && !user.hasPendingFollowRequestFromYou }"/>
								</template>
							</div>
						</div>
						<div :class="card.name">
							<MkUserName :user="user" :nowrap="false"/>
							<small v-if="$i && $i.id !== user.id && user.isFollowed && !user.isFollowing && !user.isBlocking && !user.isBlocked && (user.isLocked || user.hasPendingFollowRequestFromYou || (user.host && instance.federation === 'none'))">{{ i18n.ts.followsYou }}</small>
							<button class="_button" :class="card.acct" :title="i18n.ts.copyUsername" :aria-label="i18n.ts.copyUsername + ' @' + acct(user)" @click="copyAccount">
								<MkAcct dir="ltr" :user="user"/>
							</button>
						</div>
						<div v-if="user.host == null && user.isStaff" :class="$style.verification">
							<strong>{{ i18n.ts._team.title }}</strong>
						</div>
						<div v-if="user.host == null && user.verification" :class="$style.verification">
							<strong>{{ i18n.ts._accountVerification[user.verification.kind] }}</strong>
							<span v-if="user.verification.description" :class="$style.identityText">{{ displayVerification(user.verification.kind, user.verification.description) }}</span>
						</div>
						<div v-if="!restricted && user.followedMessage?.trim()" class="followedMessage">
							<MkFukidashi class="fukidashi" :tail="narrow ? 'none' : 'left'" negativeMargin>
								<div class="messageHeader">{{ i18n.ts.messageToFollower }}</div>
								<div><MkSparkle><Mfm :plain="true" :text="user.followedMessage" :author="user" class="_selectable"/></MkSparkle></div>
							</MkFukidashi>
						</div>
						<div v-if="canManage && $i?.id !== user.id" class="moderationNote">
							<MkTextarea v-if="editModerationNote || (moderationNote != null && moderationNote !== '')" v-model="moderationNote" manualSave @savingStateChange="(changed) => { isModerationNoteDirty = changed; }">
								<template #label>{{ i18n.ts.moderationNote }}</template>
								<template #caption>{{ i18n.ts.moderationNoteDescription }}</template>
							</MkTextarea>
							<div v-else>
								<MkButton small @click="editModerationNote = true">{{ i18n.ts.addModerationNote }}</MkButton>
							</div>
						</div>
						<div v-if="user.memo && $i && $i.id !== user.id" class="memo">
							<div class="heading">{{ i18n.ts._communityRelations.privateMemo }}</div>
							<span class="_selectable">{{ user.memo }}</span>
						</div>
						<div v-if="restricted" :class="$style.restricted" role="status">
							<span v-if="user.isBlocking"><i class="ti ti-ban" aria-hidden="true"></i> {{ i18n.ts._communityRelations.blockedAccount }}</span>
							<template v-else>{{ i18n.ts._communityRelations.unavailableProfile }}</template>
						</div>
						<div v-else-if="showApproval || user.isBot || user.isMuted" :class="$style.status">
							<span v-if="user.isMuted"><i class="ti ti-eye-off" aria-hidden="true"></i> {{ i18n.ts._communityRelations.mutedPosts }}</span>
							<span v-if="showApproval">{{ i18n.ts._honors.approval }}</span>
							<span v-if="user.isBot">{{ i18n.ts._honors.bot }}</span>
						</div>
						<div v-if="!restricted && user.description?.trim()" :class="card.bio">
							<MkOmit>
								<Mfm :text="user.description" :isNote="false" :author="user" class="_selectable"/>
							</MkOmit>
						</div>
						<dl v-if="!restricted && highlights.length" :class="card.highlights" class="_selectable">
							<div v-for="(field, i) in highlights" :key="i">
								<dt>{{ field.name }}</dt>
								<dd><Mfm :text="field.value" :author="user" :colored="false"/></dd>
							</div>
						</dl>
						<details v-if="!restricted && extraFields.length" :class="card.fields">
							<summary>{{ i18n.ts._communityProfile.fieldsTitle }} <i class="ti ti-chevron-down" aria-hidden="true"></i></summary>
							<dl v-for="(field, i) in extraFields" :key="i" class="field">
								<dt class="name">
									<Mfm :text="field.name" :author="user" :plain="true" :colored="false" class="_selectable"/>
								</dt>
								<dd class="value">
									<Mfm :text="field.value" :author="user" :colored="false" class="_selectable"/>
									<i v-if="user.verifiedLinks.includes(field.value)" v-tooltip:dialog="i18n.ts.verifiedLink" class="ti ti-circle-check" :class="$style.verifiedLink"></i>
								</dd>
							</dl>
						</details>
						<div v-if="!restricted && showcase.length" :class="$style.showcase">
							<button v-for="item in showcase" :key="item.name" class="_button" @click="showAchievement(item)">
								<img :src="ACHIEVEMENT_BADGES[item.name].img" alt=""/>
								<span class="_nowrap">{{ titles[`_${item.name}`].title }}</span>
							</button>
						</div>
						<div v-if="!restricted" :class="card.stats">
							<span v-if="showTimeline && instance.federation === 'none' && user.host == null">
								<b>{{ number(user.notesCount) }}</b>
								<span>{{ i18n.ts.notes }}</span>
							</span>
							<MkA v-else :to="userPage(user, instance.federation === 'none' && user.host == null ? undefined : 'notes')">
								<b>{{ number(user.notesCount) }}</b>
								<span>{{ i18n.ts.notes }}</span>
							</MkA>
							<MkA v-if="isFollowingVisibleForMe(user)" :to="userPage(user, 'following')">
								<b>{{ number(user.followingCount) }}</b>
								<span>{{ i18n.ts._communityProfile.following }}</span>
							</MkA>
							<MkA v-if="isFollowersVisibleForMe(user)" :to="userPage(user, 'followers')">
								<b>{{ number(user.followersCount) }}</b>
								<span>{{ i18n.ts._communityProfile.followers }}</span>
							</MkA>
						</div>
						<MkA v-if="$i?.id === user.id && $i.hasPendingReceivedFollowRequest" :class="$style.requests" to="/my/follow-requests">
							<i class="ti ti-user-plus" aria-hidden="true"></i>{{ i18n.ts._followRequest.recieved }}<i class="ti ti-chevron-right" aria-hidden="true"></i>
						</MkA>
						<MyShortcuts v-if="$i?.id === user.id" :user="user"/>
					</div>
				</div>

				<slot v-if="!restricted" name="tabs"/>
				<slot v-if="!restricted"/>
				<div v-if="aboutOnly && !restricted" class="_panel _gaps" :class="$style.details">
					<div class="fields system">
						<dl v-if="user.location" class="field">
							<dt class="name"><i class="ti ti-map-pin ti-fw"></i> {{ i18n.ts.location }}</dt>
							<dd class="value">{{ user.location }}</dd>
						</dl>
						<dl v-if="user.birthday" class="field">
							<dt class="name"><i class="ti ti-cake ti-fw"></i> {{ i18n.ts.birthday }}</dt>
							<dd class="value">{{ user.birthday.replace('-', '/').replace('-', '/') }} ({{ i18n.tsx.yearsOld({ age }) }})</dd>
						</dl>
						<dl class="field">
							<dt class="name"><i class="ti ti-calendar ti-fw"></i> {{ i18n.ts.registeredDate }}</dt>
							<dd class="value">{{ dateString(user.createdAt) }} (<MkTime :time="user.createdAt"/>)</dd>
						</dl>
					</div>
				</div>
				<div v-if="showTimeline && !aboutOnly && !restricted" :key="visibilityKey" class="contents _gaps">
					<XPortfolio v-if="!user.host && !disableNotes" :key="'portfolio-' + user.id" :user="user"/>
					<XShowcase v-if="!user.host && !disableNotes" :key="user.id" :userId="user.id"/>
					<div v-if="user.pinnedNotes.length > 0" class="_gaps">
						<MkNote v-for="note in user.pinnedNotes" :key="note.id" class="note _panel" :note="note" :pinned="true"/>
					</div>
					<div v-if="!disableNotes">
						<MkLazy>
							<XTimeline ref="timelineEl" :withControl="timelineControls" :user="user"/>
						</MkLazy>
					</div>
				</div>
				<XActivity v-else-if="aboutOnly && narrow && !restricted" :key="user.id" :user="user"/>
			</div>
			<div v-if="!restricted && !narrow && (aboutOnly || showTimeline)" class="sub _gaps" style="container-type: inline-size;">
				<XFiles :key="visibilityKey" :user="user" @showMore="emit('showMoreFiles')" @loaded="emit('mediaLoaded', $event)"/>
				<XActivity v-if="aboutOnly" :key="user.id" :user="user"/>
			</div>
		</div>
	</div>
</component>
</template>

<script lang="ts" setup>
import { defineAsyncComponent, inject, computed, onMounted, onUnmounted, onActivated, onDeactivated, nextTick, watch, ref, useTemplateRef } from 'vue';
import { profileHighlights } from './profile-highlights.js';
import { profileContentKey } from './relationship-cache.js';
import MyShortcuts from '../my.vue';
import card from '../profile-card.module.scss';
import feed from '../community-feed.module.scss';
import * as Misskey from 'misskey-js';
import { getScrollContainer } from '@@/js/scroll.js';
import XPortfolio from './portfolio.vue';
import XShowcase from './kuping-showcase.vue';
import MkNote from '@/components/MkNote.vue';
import MkFollowButton from '@/components/MkFollowButton.vue';
import MkAccountMoved from '@/components/MkAccountMoved.vue';
import MkFukidashi from '@/components/MkFukidashi.vue';
import MkRemoteCaution from '@/components/MkRemoteCaution.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import MkOmit from '@/components/MkOmit.vue';
import MkInfo from '@/components/MkInfo.vue';
import MkButton from '@/components/MkButton.vue';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import { host as localHost } from '@@/js/config.js';
import { getUserMenu, toggleBlock } from '@/utility/get-user-menu.js';
import number from '@/filters/number.js';
import { instance } from '@/instance.js';
import { canWriteInDirectChat } from '../chat/direct-chat-availability.js';
import { acct, userPage } from '@@/js/user.js';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { displayVerification } from '@/utility/verification-description.js';
import { $i, iAmAdmin, iAmModerator } from '@/i.js';
import { canKeepPanelOpen } from '@/utility/admin-access.js';
import { dateString } from '@/filters/date.js';
import { ACHIEVEMENT_BADGES, ACHIEVEMENT_TYPES } from '@/utility/achievements.js';
import { confetti } from '@/utility/confetti.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { isProfileRestricted, isFollowingVisibleForMe, isFollowersVisibleForMe } from '@/utility/isFfVisibleForMe.js';
import { shareUrl } from '@/utility/share-url.js';
import { useRouter } from '@/router.js';
import { getStaticImageUrl } from '@/utility/media-proxy.js';
import MkSparkle from '@/components/MkSparkle.vue';
import { prefer } from '@/preferences.js';
import MkPullToRefresh from '@/components/MkPullToRefresh.vue';
import { isBirthday } from '@/utility/is-birthday.js';
import type XTimeline_TypeReferenceOnly from './index.timeline.vue';

function calcAge(birthdate: string): number {
	const date = new Date(birthdate);
	const now = new Date();

	let yearDiff = now.getFullYear() - date.getFullYear();
	const monthDiff = now.getMonth() - date.getMonth();
	const pastDate = now.getDate() < date.getDate();

	if (monthDiff < 0 || (monthDiff === 0 && pastDate)) {
		yearDiff--;
	}

	return yearDiff;
}

const XFiles = defineAsyncComponent(() => import('./index.files.vue'));
const XActivity = defineAsyncComponent(() => import('./index.activity.vue'));
const XTimeline = defineAsyncComponent(() => import('./index.timeline.vue'));

const props = withDefaults(defineProps<{
	user: Misskey.entities.UserDetailed;
	/** Refetches the user in place. Supplied by the parent page. */
	refreshUser?: () => Promise<void>;
	/** Test only; MkNotesTimeline currently causes problems in vitest */
	disableNotes?: boolean;
	aboutOnly?: boolean;
	showTimeline?: boolean;
	timelineControls?: boolean;
}>(), {
	refreshUser: undefined,
	disableNotes: false,
	showTimeline: true,
});

const emit = defineEmits<{
	(ev: 'showMoreFiles'): void;
	(ev: 'mediaLoaded', hasMedia: boolean): void;
}>();

const router = useRouter();
const mobile = inject('communityMobileLayout', ref(false));

const user = ref(props.user);
const restricted = computed(() => isProfileRestricted(user.value));
const showApproval = computed(() => user.value.isLocked && (!$i || $i.id === user.value.id || user.value.host != null));
const highlights = computed(() => profileHighlights(user.value));
const extraFields = computed(() => user.value.fields.slice(highlights.value.length));
// Refresh restricted media and posts only when the viewer's access changes.
const visibilityKey = computed(() => profileContentKey(user.value));
const approved = ref(false);
const scopeAllowsChat = computed(() => $i && canWriteInDirectChat({
	user: user.value,
	myChatAvailability: $i.policies.chatAvailability,
	hasApprovalFromOtherUser: false,
}));
const canChat = computed(() => $i && canWriteInDirectChat({
	user: user.value,
	myChatAvailability: $i.policies.chatAvailability,
	hasApprovalFromOtherUser: approved.value,
}));

// A previous conversation may still permit replies outside the normal scope.
watch(user, (peer, _, onCleanup) => {
	approved.value = false;
	if (!$i || peer.id === $i.id || scopeAllowsChat.value || !peer.canChat || peer.host != null ||
		peer.isBlocking || peer.isBlocked || $i.policies.chatAvailability !== 'available') return;
	const controller = new AbortController();
	onCleanup(() => controller.abort());
	void misskeyApi('chat/peer', { userId: peer.id }, undefined, controller.signal).then(result => {
		if (!controller.signal.aborted && result.user.id === peer.id) approved.value = result.hasReplyApproval;
	}).catch(() => undefined);
}, { immediate: true });

const titles = i18n.ts._achievements._types;
const showcase = computed(() => {
	const profile = $i?.id === user.value.id ? $i : user.value;
	return profile.displayedAchievements?.filter(item => ACHIEVEMENT_TYPES.includes(item.name)).slice(0, 3) ?? [];
});

function showAchievement(item: Misskey.entities.Achievement) {
	const info = titles[`_${item.name}`];
	void os.alert({
		type: 'info',
		title: info.title,
		text: info.description + '\n' + i18n.ts._honors.unlocked + ' · ' + new Date(item.unlockedAt).toLocaleString(),
	});
}

const narrow = ref(true);
const rootEl = useTemplateRef('rootEl');
const bannerEl = useTemplateRef('bannerEl');
const timelineEl = useTemplateRef<InstanceType<typeof XTimeline_TypeReferenceOnly>>('timelineEl');
const canManage = computed(() => iAmModerator && canKeepPanelOpen($i, iAmAdmin));
const moderationNote = ref(props.user.moderationNote ?? '');
const editModerationNote = ref(false);
const isModerationNoteDirty = ref(false);

watch(moderationNote, async (newValue) => {
	if (!canManage.value) return;
	// 再取得した値を同期しただけの場合は保存しない
	if (newValue === (user.value.moderationNote ?? '')) return;
	await misskeyApi('admin/update-user-note', { userId: user.value.id, text: newValue });
	user.value = { ...user.value, moderationNote: newValue };
});

const style = computed(() => {
	if (props.user.bannerUrl == null) return {};
	if (prefer.s.disableShowingAnimatedImages) {
		return {
			backgroundImage: `url(${ getStaticImageUrl(props.user.bannerUrl) })`,
		};
	} else {
		return {
			backgroundImage: `url(${ props.user.bannerUrl })`,
		};
	};
});

const age = computed(() => {
	return props.user.birthday ? calcAge(props.user.birthday) : NaN;
});

function copyAccount() {
	const account = acct(user.value);
	void copyToClipboard('@' + account + (user.value.host == null && instance.federation !== 'none' ? '@' + localHost : ''));
}

function menu(ev: PointerEvent) {
	const { menu, cleanup } = getUserMenu(user.value, router, 'profile');
	if (mobile.value && $i?.id === user.value.id) {
		const url = userPage(user.value, undefined, true);
		menu.unshift({ icon: 'ti ti-share', text: i18n.ts.share, action: () => shareUrl(url) });
	}
	os.popupMenu(menu, ev.currentTarget ?? ev.target).finally(cleanup);
}

watch(() => props.user, () => {
	user.value = props.user;
	// 編集中は上書きしない (入力中の内容を消してしまう)
	if (!isModerationNoteDirty.value) moderationNote.value = props.user.moderationNote ?? '';
});

// ここでは失敗は握りつぶす（Pull to Refreshがもどらなくなるので）
async function reload() {
	await Promise.allSettled([
		props.refreshUser?.(),
		timelineEl.value?.reload(),
	]);
}

let bannerParallaxResizeObserver: ResizeObserver | null = null;

function calcBannerParallax() {
	if (!bannerEl.value || !CSS.supports('view-timeline-inset', 'auto 100px')) return;
	const elRect = bannerEl.value.getBoundingClientRect();
	const scrollEl = getScrollContainer(bannerEl.value);
	const scrollPosition = scrollEl?.scrollTop ?? window.scrollY;
	const scrollContainerHeight = scrollEl?.clientHeight ?? window.innerHeight;
	const scrollContainerTop = scrollEl?.getBoundingClientRect().top ?? 0;
	const top = scrollPosition + elRect.top - scrollContainerTop;
	const bottom = scrollContainerHeight - top;
	bannerEl.value.style.setProperty('--bannerParallaxInset', `auto ${bottom}px`);
}

function initCalcBannerParallax() {
	if (bannerParallaxResizeObserver) return;
	const scrollEl = bannerEl.value ? getScrollContainer(bannerEl.value) : null;
	if (scrollEl != null && CSS.supports('view-timeline-inset', 'auto 100px')) {
		bannerParallaxResizeObserver = new ResizeObserver(() => {
			calcBannerParallax();
		});
		bannerParallaxResizeObserver.observe(scrollEl);
	}
}

function disposeBannerParallaxResizeObserver() {
	if (bannerParallaxResizeObserver) {
		bannerParallaxResizeObserver.disconnect();
		bannerParallaxResizeObserver = null;
	}
}

const layout = new ResizeObserver(([entry]) => {
	if (entry.contentRect.width > 0) narrow.value = entry.contentRect.width < 1000;
});
onUnmounted(() => layout.disconnect());

onMounted(() => {
	narrow.value = rootEl.value!.clientWidth < 1000;
	layout.observe(rootEl.value!);

	if (!restricted.value && isBirthday(user.value)) {
		confetti({
			duration: 1000 * 4,
		});
	}

	nextTick(() => {
		calcBannerParallax();
	});

	initCalcBannerParallax();
});

onActivated(() => {
	if (bannerEl.value) {
		calcBannerParallax();
		initCalcBannerParallax();
	}
});

onUnmounted(disposeBannerParallaxResizeObserver);
onDeactivated(disposeBannerParallaxResizeObserver);
</script>

<style lang="scss" scoped>
.banner {
	width: 100%;
	height: 100%;
	background: center / cover repeat-y;
}

.ftskorzw .profile .main .follow {
	&.invite {
		background: var(--MI_THEME-primaryButton, var(--MI_THEME-accent));
		color: var(--MI_THEME-primaryButtonFg, var(--MI_THEME-fgOnAccent));
	}
	min-width: 66px;
	max-width: none;
	min-height: var(--MI-actionHeight);
	height: auto;
	padding: 0 11px;
	font-size: .9rem;
}

.profile > .main {
	> .followedMessage {
		padding: 12px 16px 0;

		> .fukidashi {
			display: block;
			--fukidashi-bg: color-mix(in srgb, var(--MI_THEME-accent), var(--MI_THEME-panel) 85%);
			--fukidashi-radius: 16px;
			font-size: 0.9em;

			.messageHeader {
				opacity: 0.7;
				font-size: 0.85em;
			}
		}
	}

	> .moderationNote {
		margin: 12px 16px 0;
	}

	> .memo {
		margin: 12px 16px 0;
		background: transparent;
		color: var(--MI_THEME-fg);
		border: 1px solid var(--MI_THEME-divider);
		border-radius: 8px;
		padding: 8px;
		line-height: 1.5;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
		> .heading {
			color: var(--MI_THEME-muted, var(--MI_THEME-fg));
			font-size: .9rem;
		}
	}

}

.field {
	display: grid;
	grid-template-columns: 30% minmax(0, 1fr);
	overflow-wrap: anywhere;
	margin: 8px 0;
	.name { font-weight: bold; }
	.value { margin: 0; }
}

@media (prefers-reduced-motion: no-preference) {
	@supports (view-timeline-name: --name) {
		.banner-container {
			view-timeline-name: --bannerParallax;
			view-timeline-inset: var(--bannerParallaxInset, auto);

			> .banner {
				animation: bannerParallaxKeyframes linear both;
				animation-timeline: --bannerParallax;
				animation-range: cover;
			}
		}
	}
}

@keyframes bannerParallaxKeyframes {
	from {
		background-position-y: 50%;
	}
	to {
		background-position-y: calc(50% + 7cqw);
	}
}
</style>

<style lang="scss" module>
.restricted {
	padding: 10px var(--inset) 18px;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	font-size: .94rem;
	line-height: 1.6;
	@container (max-width: 520px) { padding-inline: 16px; }
}

.status, .showcase {
	display: flex;
	flex-wrap: wrap;
	padding: 10px 16px 0;
	gap: 8px;
	font-size: .88rem;
}

.status span {
	padding: 3px 9px;
	border-radius: 99px;
	background: var(--MI_THEME-bg);
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}

.requests {
	display: flex;
	align-items: center;
	gap: 8px;
	margin: 0 var(--inset) 10px;
	padding-inline: 12px;
	min-height: 44px;
	background: var(--MI_THEME-accentedBg);
	border-radius: 12px;
	font-size: .93rem;
	i { color: var(--MI_THEME-accent); }
	i:last-child { margin-inline-start: auto; }
}

.showcase { flex-wrap: nowrap; }

.showcase button {
	min-width: 0;
	display: inline-flex;
	align-items: center;
	gap: 6px;
	max-width: 100%;
	min-height: 42px;
	padding: 4px 12px;
	box-sizing: border-box;
	border-radius: 14px;
	background: var(--MI_THEME-bg);
	&:hover, &:focus-visible { background: var(--MI_THEME-accentedBg); }
	img { flex: none; width: 25px; height: 25px; object-fit: contain; }
	span { min-width: 0; }
}

@media (max-width: 410px) {
	.showcase { gap: 5px; padding-inline: 12px; }
	.showcase button {
		padding-inline: 7px;
		gap: 4px;
		img { width: 21px; height: 21px; }
	}
}

.verification {
	display: flex;
	gap: 0 .35em;
	padding: 8px var(--inset) 0;
	@container (max-width: 520px) { padding-inline: 16px; }
	font-size: .94rem;
	line-height: 1.6;
	overflow-wrap: anywhere;
	strong {
		align-self: flex-start;
		flex: none;
		padding-inline: .55em;
		border-radius: 6px;
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
		font-weight: 600;
	}
}
.identityText { white-space: pre-line; min-width: 0; }
.details {
	padding: 16px;
}

.verifiedLink {
	margin-left: 4px;
	color: var(--MI_THEME-success);
}
</style>
