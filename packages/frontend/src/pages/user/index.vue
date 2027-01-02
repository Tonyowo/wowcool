<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader v-model:tab="tab" :tabs="headerTabs" :swipable="true">
	<template #header>
		<MkProfileHeader :class="{ [$style.staff]: own && mobile && canManage }" :title="own ? i18n.ts._community.myProfile : i18n.ts._communityProfile.publicPage">
			<div v-if="own && mobile" :class="$style.actions">
				<MkA v-if="canManage" to="/admin" :aria-label="i18n.ts.controlPanel"><i class="ti ti-dashboard" aria-hidden="true"></i></MkA>
				<MkA to="/settings" :aria-label="i18n.ts.settings"><i class="ti ti-settings" aria-hidden="true"></i></MkA>
			</div>
			<button v-else-if="user && !isProfileRestricted(user)" class="_button" :aria-label="i18n.ts.share" @click="shareUrl(userPage(user, undefined, true))"><i class="ti ti-share" aria-hidden="true"></i></button>
		</MkProfileHeader>
	</template>
	<XHome v-if="user" :key="user.id" :user="user" :refreshUser="refreshUser" :timelineControls="timelineControls" :aboutOnly="tab === 'about'" :showTimeline="tab === 'home'" @showMoreFiles="tab = 'files'" @mediaLoaded="hasMedia = $event">
		<template #tabs>
			<div v-if="!prefer.s.showPageTabBarBottom || sortable" :class="[feed.tabs, { [$style.local]: instance.federation === 'none' }]">
				<button v-for="item in prefer.s.showPageTabBarBottom ? [] : headerTabs" :key="item.key" class="_button" :aria-pressed="tab === item.key" @click="tab = item.key">
					{{ item.title }}
				</button>
				<button v-if="sortable" type="button" class="_button" :class="$style.sort" :title="i18n.ts.filter" :aria-label="i18n.ts.filter" :aria-expanded="sorting" @click="sorting = !sorting">
					<i class="ti ti-adjustments" aria-hidden="true"></i>
				</button>
				<span v-else-if="instance.federation === 'none'" :class="$style.sort" aria-hidden="true"></span>
			</div>
		</template>
		<XTimeline v-if="local && (tab === 'replies' || tab === 'featured')" ref="subTimeline" :key="tab + visibilityKey" :withControl="timelineControls" :user="user" :view="tab"/>
		<XNotes v-else-if="tab === 'notes'" :key="visibilityKey" :user="user"/>
		<template v-else-if="tab === 'files' || tab === 'gallery'">
			<div v-if="!local && user.host == null" :class="feed.tabs">
				<button type="button" class="_button" :aria-pressed="tab === 'gallery'" @click="tab = 'gallery'">{{ i18n.ts._portfolio.gallery }}</button>
				<button type="button" class="_button" :aria-pressed="tab === 'files'" @click="tab = 'files'">{{ i18n.ts._communityLayout.mediaTab }}</button>
			</div>
			<XGallery v-if="tab === 'gallery'" :key="visibilityKey" :user="user"/>
			<XFiles v-else :key="visibilityKey" :user="user" :withControl="showSort"/>
		</template>
		<XActivity v-else-if="tab === 'activity'" :user="user"/>
		<XAchievements v-else-if="tab === 'achievements'" :user="user"/>
		<XReactions v-else-if="tab === 'reactions'" :user="user"/>
		<XClips v-else-if="tab === 'clips'" :user="user"/>
		<XLists v-else-if="tab === 'lists'" :user="user"/>
		<XPages v-else-if="tab === 'pages'" :user="user"/>
		<XFlashs v-else-if="tab === 'flashs'" :user="user"/>
		<XRaw v-else-if="tab === 'raw'" :user="user"/>
	</XHome>
	<MkError v-else-if="error" @retry="fetchUser()"/>
	<MkLoading v-else/>
</PageWithHeader>
</template>

<script lang="ts" setup>
import type { ShallowRef } from 'vue';
import { defineAsyncComponent, computed, watch, ref, useTemplateRef, inject, watchEffect, onActivated, onDeactivated, onBeforeUnmount } from 'vue';
import * as Misskey from 'misskey-js';
import { profileContentKey, useRelationshipRefresh } from './relationship-cache.js';
import feed from '../community-feed.module.scss';
import MkProfileHeader from '@/components/MkProfileHeader.vue';
import { instance } from '@/instance.js';
import { prefer } from '@/preferences.js';
import { shareUrl } from '@/utility/share-url.js';
import { mainRouter, useRouter } from '@/router.js';
import { acct as getAcct, userPage } from '@@/js/user.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { isProfileRestricted } from '@/utility/isFfVisibleForMe.js';
import { definePage } from '@/page.js';
import { useGlobalEvent } from '@/events.js';
import { i18n } from '@/i18n.js';
import { $i, iAmAdmin, iAmModerator } from '@/i.js';
import { canKeepPanelOpen } from '@/utility/admin-access.js';
import { serverContext, assertServerContext } from '@/server-context.js';

const XHome = defineAsyncComponent(() => import('./home.vue'));
const XTimeline = defineAsyncComponent(() => import('./index.timeline.vue'));
const subTimeline = useTemplateRef<InstanceType<typeof XTimeline>>('subTimeline');
const XNotes = defineAsyncComponent(() => import('./notes.vue'));
const XFiles = defineAsyncComponent(() => import('./files.vue'));
const XActivity = defineAsyncComponent(() => import('./activity.vue'));
const XAchievements = defineAsyncComponent(() => import('./achievements.vue'));
const XReactions = defineAsyncComponent(() => import('./reactions.vue'));
const XClips = defineAsyncComponent(() => import('./clips.vue'));
const XLists = defineAsyncComponent(() => import('./lists.vue'));
const XPages = defineAsyncComponent(() => import('./pages.vue'));
const XFlashs = defineAsyncComponent(() => import('./flashs.vue'));
const XGallery = defineAsyncComponent(() => import('./gallery.vue'));
const XRaw = defineAsyncComponent(() => import('./raw.vue'));

// contextは非ログイン状態の情報しかないためログイン時は利用できない
const CTX_USER = !$i && assertServerContext(serverContext, 'user') ? serverContext.user : null;

const props = withDefaults(defineProps<{
	acct?: string;
	userId?: string;
	page?: string;
}>(), {
	page: 'home',
});

const router = useRouter();
const labels = i18n.ts._communityLayout;
const showSort = ref(false);
const timelineControls = ref(false);
const hasMedia = ref<boolean | null>(null);
const user = ref<null | Misskey.entities.UserDetailed>(CTX_USER);
const mobile = inject('communityMobileLayout', ref(false));
const canManage = computed(() => iAmModerator && canKeepPanelOpen($i, iAmAdmin));
const own = computed(() => !!$i && user.value?.id === $i.id);
const profileOwner = inject<ShallowRef<Misskey.entities.User | null> | null>('profileOwner', null);
const active = ref(true);
onActivated(() => {
	if (active.value) return;
	active.value = true;
	if (user.value) refreshProfile();
});

function leaveProfile() {
	active.value = false;
}

onDeactivated(leaveProfile);
onBeforeUnmount(leaveProfile);
watchEffect(onCleanup => {
	if (!profileOwner || router !== mainRouter || !active.value || !user.value) return;
	const current = user.value;
	profileOwner.value = current;
	onCleanup(() => {
		if (profileOwner.value === current) profileOwner.value = null;
	});
});
const local = computed(() => instance.federation === 'none' && user.value?.host == null);
const tab = computed({
	get: () => allTabs.value.some(t => t.key === props.page) ? props.page : 'home',
	set: (page: string) => {
		if (!user.value || !page) return;
		router.replaceByPath(userPage(user.value, page === 'home' ? undefined : page));
	},
});

// Each tab mounts its own paginator with fresh controls.
watch(() => props.page, () => {
	showSort.value = false;
	timelineControls.value = false;
});

const error = ref<any>(null);

// 初回読込時専用（使える場合はサーバーコンテキストから取得する）
let generation = 0;

// Stacked views stay mounted behind the current screen. Re-resolve an ID on return.
const currentId = computed(() => {
	if (!props.userId || !active.value) return null;
	const route = router.currentRef.value;
	return route.route.path === '/users/:userId' && route.props.get('userId') === props.userId ? props.userId : null;
});

function fetchUser(): void {
	const ticket = ++generation;
	if (props.userId) {
		user.value = null;
		error.value = null;
		const id = currentId.value;
		if (!id) return;
		const isCurrent = () => ticket === generation && currentId.value === id;
		void misskeyApi('users/show', { userId: id }, undefined, AbortSignal.timeout?.(15000)).then(account => {
			if (isCurrent()) router.replaceByPath(userPage(account));
		}).catch(err => {
			if (isCurrent()) error.value = err;
		});
		return;
	}
	if (props.acct == null) return;

	hasMedia.value = null;
	showSort.value = false;
	timelineControls.value = false;
	error.value = null;
	const account = props.acct;
	const { username, host } = Misskey.acct.parse(account);

	if (CTX_USER && CTX_USER.username === username && CTX_USER.host === host) {
		user.value = CTX_USER;
		return;
	}

	user.value = null;
	misskeyApi('users/show', {
		username,
		host,
	}, undefined, AbortSignal.timeout?.(15000)).then(u => {
		if (ticket === generation && account === props.acct) user.value = u;
	}).catch(err => {
		if (ticket === generation && account === props.acct) error.value = err;
	});
}

watch([() => props.acct, currentId], fetchUser, {
	immediate: true,
});

// Keep the current tabs, filters and scroll position when only the profile changes.
async function refreshUser(reloadTimeline = true): Promise<void> {
	if (!user.value || props.acct == null) return;
	const ticket = ++generation;
	const id = user.value.id;
	const [updated] = await Promise.all([
		misskeyApi('users/show', { userId: id }, undefined, AbortSignal.timeout?.(15000)),
		reloadTimeline ? subTimeline.value?.reload().catch(() => undefined) : undefined,
	]);
	if (ticket === generation && user.value?.id === id) user.value = updated;
}

let queued = false;

function refreshProfile() {
	if (queued) return;
	queued = true;
	queueMicrotask(() => {
		queued = false;
		if (!active.value) return;
		if (user.value) {
			subTimeline.value?.refreshRestrictedReplies();
			void refreshUser(false).catch(() => undefined);
		} else if (props.acct != null) {
			// Invalidate the in-flight snapshot if the relationship changed during initial load.
			fetchUser();
		}
	});
}

const me = $i;
if (me) {
	useGlobalEvent('notePosted', note => {
		if (active.value && own.value && note?.userId === me.id) void refreshUser(false).catch(() => undefined);
	});
	watch(() => [me.name, me.description, me.avatarUrl, me.bannerUrl, me.location, me.birthday, me.fields, me.followedMessage, me.isCat, me.isBot, me.followersVisibility, me.followingVisibility, me.isLocked], () => {
		if (own.value) refreshProfile();
	});
	useRelationshipRefresh(refreshProfile, true);
}

const visibilityKey = computed(() => profileContentKey(user.value));
const allTabs = computed(() => user.value ? [{
	key: 'home',
	title: labels.posts,
	icon: 'ti ti-home',
}, local.value ? { key: 'replies', title: i18n.ts.replies, icon: 'ti ti-message-circle' }
		: { key: 'notes', title: i18n.ts.notes, icon: 'ti ti-notes' }, {
	key: 'files',
	title: instance.federation === 'none' ? i18n.ts._communityLayout.mediaTab : labels.works,
	icon: 'ti ti-photo',
}, ...(local.value ? [{
	key: 'featured',
	title: i18n.ts.featured,
	icon: 'ti ti-flame',
}] : []), {
	key: 'about',
	title: labels.profile,
	icon: 'ti ti-user',
}, {
	key: 'activity',
	title: i18n.ts.activity,
	icon: 'ti ti-chart-line',
}, ...(user.value.host == null ? [{
	key: 'achievements',
	title: i18n.ts._honors.short,
	icon: 'ti ti-medal',
}] : []), ...($i && ($i.id === user.value.id || $i.isAdmin || $i.isModerator)) || user.value.publicReactions ? [{
	key: 'reactions',
	title: i18n.ts.reaction,
	icon: 'ti ti-mood-happy',
}] : [], {
	key: 'clips',
	title: i18n.ts.clips,
	icon: 'ti ti-folder-heart',
}, {
	key: 'lists',
	title: i18n.ts.lists,
	icon: 'ti ti-list',
}, {
	key: 'pages',
	title: i18n.ts._communityTools.pages,
	icon: 'ti ti-news',
}, {
	key: 'flashs',
	title: i18n.ts._communityTools.play,
	icon: 'ti ti-player-play',
}, {
	key: 'gallery',
	title: local.value ? labels.works : i18n.ts._communityTools.gallery,
	icon: 'ti ti-icons',
}, {
	key: 'raw',
	title: labels.raw,
	icon: 'ti ti-code',
}] : []);

const sortable = computed(() => tab.value === 'files' || (instance.federation === 'none' && ['home', 'replies', 'featured'].includes(tab.value)));
const sorting = computed({
	get: () => tab.value === 'files' ? showSort.value : timelineControls.value,
	set: value => {
		if (tab.value === 'files') showSort.value = value;
		else timelineControls.value = value;
	},
});

const headerTabs = computed(() => {
	if (user.value && isProfileRestricted(user.value)) return [];
	const localTabs = ['home', 'replies', 'files', 'achievements'];
	const primary = local.value ? allTabs.value.filter(item => localTabs.includes(item.key)) : allTabs.value.filter(item => item.key === 'home' || item.key === 'achievements' ||
		(item.key === 'files' && (user.value?.host == null || hasMedia.value !== false || $i?.id === user.value?.id || tab.value === 'files')));
	const gallery = local.value ? tab.value === 'gallery' : user.value?.host == null && tab.value !== 'files';
	return primary.map(({ key, title }) => ({ key: gallery && key === 'files' ? 'gallery' : key, title }));
});

definePage(() => ({
	title: i18n.ts.user,
	icon: 'ti ti-user',
	...user.value ? {
		title: user.value.name ? `${user.value.name} (@${getAcct(user.value)})` : `@${getAcct(user.value)}`,
		subtitle: `@${getAcct(user.value)}`,
		userName: user.value,
		avatar: user.value,
		path: userPage(user.value),
		share: {
			title: user.value.name,
		},
	} : {},
}));
</script>

<style lang="scss" module>
div.staff {
	grid-template-columns: 94px minmax(0, 1fr) 94px;
	> button { width: 54px; }
}

.actions {
	display: flex;
	justify-content: center;

	> a {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		font-size: 18px;
		&:hover { color: var(--MI_THEME-accent); text-decoration: none; }
	}
}

.local button {
	flex: 1 0 auto;
	padding-inline: clamp(4px, 1.5vw, 14px);
	min-height: 44px;
}

.sort.sort {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: 0 0 44px;
	padding: 0;
	min-height: 44px;
	font-size: 18px;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	&[aria-expanded=true] { color: var(--MI_THEME-accent); }
}
</style>
