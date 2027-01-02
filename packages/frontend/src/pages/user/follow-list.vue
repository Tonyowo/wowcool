<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<template #header>
		<MkProfileHeader :class="frame.bar" :title="title" fallback="/my">
			<button class="_button" aria-haspopup="menu" :aria-label="i18n.ts.more" @click="menu"><i class="ti ti-dots" aria-hidden="true"></i></button>
		</MkProfileHeader>
	</template>
	<div :class="frame.body">
		<MkError v-if="failed" @retry="load(acct)"/>
		<MkLoading v-else-if="!user"/>
		<template v-else>
			<XRelationTabs :user="user" :current="current" :hideCounts="staleCounts"/>
			<template v-if="list">
				<div :class="$style.tools">
					<label :class="$style.search">
						<i class="ti ti-search" aria-hidden="true"></i>
						<input v-model="query" type="search" maxlength="320" :placeholder="i18n.ts.searchUser" :title="labels.search" :aria-label="labels.search" @keydown.esc="query = ''"/>
					</label>
					<MkA v-if="mine && current !== 'mutual'" :class="$style.scope" to="/settings/privacy" :aria-label="labels.visibility + ' · ' + visibilityLabel" :title="labels.visibility + ' · ' + visibilityLabel">
						<i class="ti" :class="scope === 'public' ? 'ti-world' : scope === 'followers' ? 'ti-users' : 'ti-lock'" aria-hidden="true"></i>
						<span>{{ visibilityLabel }}</span>
					</MkA>
					<button class="_button" :class="$style.sort" :aria-label="i18n.ts.sort + ' · ' + (oldest ? i18n.ts._order.oldest : i18n.ts._order.newest)" :title="oldest ? i18n.ts._order.oldest : i18n.ts._order.newest" :aria-pressed="oldest" @click="oldest = !oldest">
						<i class="ti ti-arrows-sort" aria-hidden="true"></i>
						<span>{{ oldest ? i18n.ts._community.oldest : i18n.ts._community.newest }}</span>
					</button>
				</div>
				<button v-if="staleCounts || retryList" type="button" class="_textButton" :class="$style.retry" @click="load(acct)">{{ i18n.ts._viewFeedback.retryPage }}</button>
				<MkPagination :key="listKey" :paginator="list">
					<template v-if="search" #empty><MkResult type="empty" :text="i18n.ts._communityLibrary.noResults"/></template>
					<template #default="{ items }">
						<div>
							<XRelationRow v-for="person in items.map(item => type === 'followers' ? item.follower! : item.followee!)" :key="person.id" :user="person">
								<MkA v-if="mine && person.id !== $i?.id && canChat(person)" :class="$style.chat" :aria-label="labels.direct + ' @' + formatAccount(person)" :title="labels.direct" :to="'/chat/user/' + person.id"><i class="ti ti-message-circle" aria-hidden="true"></i></MkA>
								<MkFollowButton v-if="person.id !== $i?.id && !person.isBlocked && !person.isBlocking" :user="person" full suggested relation/>
								<button v-if="mine && person.id !== $i?.id" class="_button" aria-haspopup="menu" :class="$style.manage" :aria-label="i18n.ts.more + ' @' + formatAccount(person)" @click="manage($event, person)">
									<i class="ti ti-dots" aria-hidden="true"></i>
								</button>
							</XRelationRow>
						</div>
					</template>
				</MkPagination>
			</template>
			<MkInfo v-else>{{ i18n.ts.private }}</MkInfo>
		</template>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue';
import * as Misskey from 'misskey-js';
import { acct as formatAccount, userPage } from '@@/js/user.js';
import { canWriteInDirectChat } from '../chat/direct-chat-availability.js';
import { useRelationshipRefresh } from './relationship-cache.js';
import frame from '../library/library.module.scss';
import XRelationTabs from './relation-tabs.vue';
import XRelationRow from './relation-row.vue';
import MkInfo from '@/components/MkInfo.vue';
import MkPagination from '@/components/MkPagination.vue';
import MkProfileHeader from '@/components/MkProfileHeader.vue';
import MkFollowButton from '@/components/MkFollowButton.vue';
import { getProtectionMenu, removeFollower } from '@/utility/get-user-menu.js';
import { Paginator } from '@/utility/paginator.js';
import { isFollowersVisibleForMe, isFollowingVisibleForMe } from '@/utility/isFfVisibleForMe.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { definePage } from '@/page.js';
import number from '@/filters/number.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import * as os from '@/os.js';

const props = defineProps<{ acct: string; type: 'followers' | 'following'; section?: string }>();
const labels = i18n.ts._communityRelations;
const user = shallowRef<Misskey.entities.UserDetailed>();
const failed = ref(false);
const staleCounts = ref(false);
const retryList = ref(false);
const query = ref('');
const oldest = ref(false);
const mine = computed(() => !!$i && user.value?.id === $i.id);
const current = computed(() => mine.value && props.type === 'following' && props.section === 'mutual' ? 'mutual' : props.type);
const scope = computed(() => {
	const owner = mine.value ? $i : user.value;
	return props.type === 'followers' ? owner?.followersVisibility : owner?.followingVisibility;
});
const visibilityLabel = computed(() => scope.value === 'public' ? i18n.ts.public : scope.value === 'followers' ? labels.onlyFans : i18n.ts._communityAccount.onlyMe);
const visible = computed(() => !!user.value && (props.type === 'followers' ? isFollowersVisibleForMe(user.value) : isFollowingVisibleForMe(user.value)));
const search = ref('');
const visibleUserId = computed(() => visible.value ? user.value?.id : undefined);
const listKey = computed(() => JSON.stringify([visibleUserId.value, current.value, search.value, oldest.value]));
const title = computed(() => {
	if (mine.value) return labels.title;
	const target = user.value;
	const name = i18n.ts._communityProfile[props.type];
	if (!target) return name;
	const count = props.type === 'followers' ? target.followersCount : target.followingCount;
	const heading = visible.value && count != null ? name + ' ' + number(count) : name;
	return heading + ' · @' + props.acct;
});
const list = computed(() => {
	const userId = visibleUserId.value;
	if (!userId) return null;
	const followers = current.value === 'followers';
	const paginator = followers
		? new Paginator('users/followers', { limit: 20, params: { userId } })
		: new Paginator('users/following', { limit: 20, params: { userId, mutualOnly: current.value === 'mutual' || undefined } });
	paginator.searchQuery.value = search.value;
	paginator.order.value = oldest.value ? 'oldest' : 'newest';
	paginator.initialDirection = oldest.value ? 'newer' : 'older';
	return paginator;
});

let request = 0;
let loading = false;

async function load(account: string) {
	const id = ++request;
	loading = true;
	failed.value = false;
	staleCounts.value = false;
	retryList.value = false;
	try {
		const result = await misskeyApi('users/show', Misskey.acct.parse(account), undefined, AbortSignal.timeout?.(15000));
		if (request !== id) return;
		const source = list.value;
		user.value = result;
		// Counts change on a follow-back. Keep the current rows mounted for
		// our own lists, but recheck other members' visibility from scratch.
		if (source && source === list.value) {
			await source.init({ keepUntilSuccess: mine.value, preservePages: source.items.value.length <= 100 });
			if (request === id && source === list.value && mine.value) retryList.value = source.fetchNewerFailed.value;
		}
	} catch {
		if (request !== id) return;
		if (mine.value && list.value?.items.value.length) {
			staleCounts.value = true;
			return;
		}
		user.value = undefined;
		failed.value = true;
	} finally {
		if (request === id) loading = false;
	}
}

function manage(ev: MouseEvent, person: Misskey.entities.UserDetailed) {
	os.popupMenu([
		person.host && person.canFederate && !person.isBlocked && !person.isBlocking ? {
			icon: 'ti ti-mail', text: i18n.ts._communityViewing.contact,
			action: () => { os.post({ specified: person, initialText: '@' + formatAccount(person) + ' ' }); },
		} : null,
		...getProtectionMenu(person),
		current.value === 'followers' && person.isFollowed ? { icon: 'ti ti-link-off', text: labels.removeFollower, action: () => removeFollower(person) } : null,
	], ev.currentTarget as HTMLElement);
}

function canChat(person: Misskey.entities.UserDetailed) {
	return $i && canWriteInDirectChat({ user: person, myChatAvailability: $i.policies.chatAvailability, hasApprovalFromOtherUser: false });
}

function menu(ev: MouseEvent) {
	os.popupMenu([
		{ icon: 'ti ti-refresh', text: i18n.ts.reload, action: () => load(props.acct) },
		user.value && !mine.value ? { type: 'link', icon: 'ti ti-user', text: i18n.ts.profile, to: userPage(user.value) } : null,
		{ type: 'link', icon: 'ti ti-user-search', text: i18n.ts._communityLayout.peers, to: '/explore#users' },
		{ type: 'link', icon: 'ti ti-ban', text: i18n.ts._communityLayout.mute, to: '/settings/mute-block' },
	], ev.currentTarget as HTMLElement);
}

if ($i) useRelationshipRefresh(() => load(props.acct), true);

// Another member can restrict their lists while this route is cached.
onDeactivated(() => {
	if (!mine.value) {
		request++;
		loading = false;
		user.value = undefined;
	}
});
onActivated(() => {
	if (!user.value && !loading) void load(props.acct);
});

watch(() => props.acct, account => {
	user.value = undefined;
	void load(account);
}, { immediate: true });
watch([() => props.acct, () => props.type, () => props.section], () => {
	query.value = search.value = '';
	oldest.value = false;
}, { flush: 'sync' });
watch(listKey, () => { retryList.value = false; });

watch(query, (value, _, onCleanup) => {
	const term = value.normalize('NFKC').trim().replace(/^@(?=[^@]+$)/u, '').trim();
	const timer = window.setTimeout(() => { search.value = term; }, term ? 250 : 0);
	onCleanup(() => window.clearTimeout(timer));
});

definePage(() => ({ title: title.value, icon: 'ti ti-users' }));
</script>

<style lang="scss" module>
.retry {
	display: block;
	margin: auto;
	min-height: 44px;
}

.tools, .search, .sort {
	display: flex;
	align-items: center;
	gap: 8px;
}

.scope, .manage {
	display: inline-flex;
	align-items: center;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	gap: 6px;
	font-size: .9rem;
	min-height: 44px;
}

a.scope:hover, .manage:hover { color: var(--MI_THEME-accent); text-decoration: none; }

.manage {
	justify-content: center;
	width: 44px;
	min-height: 44px;
	font-size: 18px;
}

.tools {
	margin: 8px 0 4px;
	container-type: inline-size;
}

.scope {
	justify-content: center;
	min-width: 44px;
	@container (max-width: 320px) {
		i { display: none; }
	}
}

.search {
	flex: 1;
	min-width: 0;
	padding: 0 13px;
	border-radius: 99px;
	background: var(--MI_THEME-bg);
	color: var(--MI_THEME-fgTransparentWeak);

	&:focus-within { outline: 2px solid var(--MI_THEME-accent); }

	input {
		min-width: 0;
		width: 100%;
		height: 40px;
		background: transparent;
		border: 0;
		outline: none;
		font: inherit;
		font-size: .93rem;
		color: var(--MI_THEME-fg);
	}
}

.sort {
	@container (max-width: 320px) {
		width: 44px;
		justify-content: center;
		span { display: none; }
	}
	min-height: 44px;
	font-size: .9rem;
	&:hover, &[aria-pressed=true] { color: var(--MI_THEME-accent); }
}

.chat {
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: 18px;
	border-radius: 50%;
	&:hover, &:focus-visible { background: var(--MI_THEME-accentedBg); }
	min-width: 44px;
	min-height: 44px;
	color: var(--MI_THEME-accent);
	font-weight: 500;
}
</style>
