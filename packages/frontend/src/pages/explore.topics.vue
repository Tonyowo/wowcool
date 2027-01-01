<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div ref="rootEl" :class="styles.feed">
	<div v-if="failed && !sharedSubscriptions" class="_panel" :class="$style.error" role="alert">
		{{ i18n.ts._community.topicSyncError }}
		<MkButton small rounded @click="refresh">{{ i18n.ts.retry }}</MkButton>
	</div>
	<template v-if="subscriptions">
		<MkLoading v-if="loading && !topics.length"/>
		<template v-else-if="!failed || topics.length">
			<section v-if="topics.length" class="_panel" :class="$style.panel">
				<header :class="$style.manage">
					<MkA v-if="topics.length === 1 && !managing" class="_link _nowrap" :class="$style.single" :to="topicPath(topics[0])">#{{ discussionLabel(topics[0]) }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
					<h2 v-else :class="$style.title">{{ i18n.ts._community.myTopics }} <small>{{ topics.length }}</small></h2>
					<button type="button" class="_textButton" :aria-expanded="managing" @click="managing = !managing"><i class="ti" :class="managing ? 'ti-check' : 'ti-list-check'" aria-hidden="true"></i> {{ managing ? i18n.ts.done : i18n.ts._community.topicManagement }}</button>
				</header>
				<template v-if="managing">
					<div v-for="tag in topics" :key="tag" :class="$style.row">
						<MkA class="_nowrap" :to="topicPath(tag)">#{{ discussionLabel(tag) }}</MkA>
						<button class="_button" :class="styles.pill" :aria-label="i18n.ts._community.stopFollowingTopic + ' #' + tag" :disabled="loading || saving || failed" @click="remove(tag)">{{ i18n.ts._community.stopFollowingTopic }}</button>
					</div>
				</template>
				<div v-else-if="topics.length > 1" :class="$style.chips">
					<button class="_button" :aria-pressed="!selected" @click="selected = null">{{ i18n.ts.all }}</button>
					<button v-for="tag in topics" :key="tag" class="_button _nowrap" :aria-pressed="selected === tag" @click="selected = tag">#{{ discussionLabel(tag) }}</button>
				</div>
			</section>
			<MkResult v-else type="empty" emptyIcon="ti-hash" :text="i18n.ts._community.topicsHint">
				<button class="_button _link" type="button" @click="emit('browse')">{{ i18n.ts._community.findTopics }} <i class="ti ti-chevron-right" aria-hidden="true"></i></button>
			</MkResult>
			<XUpdates v-if="$i && updateTags.length && !managing" :tags="updateTags" :displayed="displayed" @updates="discussionLinks = $event"/>
			<template v-if="feed && !managing">
				<header :class="$style.manage">
					<h2 :class="$style.title">{{ i18n.ts._community.topicFeed }}</h2>
					<MkA v-if="selected" class="_link _nowrap" :to="topicPath(selected)">{{ i18n.ts._community.topicTitle }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
				</header>
				<MkNotesTimeline :key="JSON.stringify(feedTags)" :homeCard="communityHome" :dateSeparators="false" :paginator="feed" :withControl="false" :discussionLinks="discussionLinks">
					<template #empty>
						<MkResult type="empty" emptyIcon="ti-messages" :text="i18n.ts.noNotes">
							<MkButton v-if="$i && activeTopic" rounded small :aria-disabled="writing" @click="write">
								<i class="_publishIcon" aria-hidden="true"></i> {{ i18n.ts._community.topicPost }}
							</MkButton>
							<button v-else type="button" class="_button _link" @click="emit('browse')">{{ i18n.ts._community.findTopics }} <i class="ti ti-chevron-right" aria-hidden="true"></i></button>
						</MkResult>
					</template>
				</MkNotesTimeline>
			</template>
		</template>
	</template>
	<XPicks v-else-if="discover" v-slot="{ closeSearch }" :subscribed="topics" :disabled="loading || saving || failed" :syncing="loading || progressLoading" :activity="activity" :trends="results" :searching="searching" :searchFailed="searchFailed" :preferred="[...topics, ...tracking]" @subscribe="toggle" @retry="search">
		<slot :closeSearch="closeSearch" :subscriptionState="subscriptionState" :recentTopics="!searching && !searchFailed ? activity : undefined"></slot>
	</XPicks>
	<template v-else>
		<div :class="$style.searchBar">
			<MkInput v-model="input" type="search" :autofocus="!!sharedSubscriptions && !restored" :placeholder="i18n.ts._community.topicsSearch" :ariaLabel="i18n.ts._community.topicsSearch" large @enter="openTopic">
				<template #prefix><i class="ti ti-search" aria-hidden="true"></i></template>
				<template v-if="term && !results.includes(term) && !showTopicLink" #suffix>
					<button type="button" class="_button" :class="$style.open" :aria-label="i18n.ts._community.topicTitle + ' #' + term" @click="openTopic"><i class="ti ti-arrow-right" aria-hidden="true"></i></button>
				</template>
			</MkInput>
			<button v-if="sharedSubscriptions" type="button" class="_textButton" @click="emit('close')">{{ i18n.ts.close }}</button>
		</div>
		<section class="_panel" :class="$style.panel">
			<div v-if="incomplete" role="status">{{ i18n.ts._community.topicInput }}</div>
			<h2 v-else-if="!invalid" :class="$style.title">{{ term ? i18n.ts.searchResult : i18n.ts._community.recentTopics }}</h2>
			<MkInfo v-if="invalid" warn>{{ i18n.ts._community.invalidTopic }}</MkInfo>
			<template v-else-if="!incomplete">
				<div v-for="tag in results" :key="tag" :class="$style.row">
					<MkA :to="topicPath(tag)" :class="$style.name" @click.capture="rememberResult">
						<XDiscoveryCover :src="covers?.get(tag)?.image" :class="styles.cover" icon="ti ti-hash" lazy/>
						<b class="_nowrap">{{ tag }}</b>
					</MkA>
					<button
						v-if="$i"
						type="button"
						class="_button"
						:class="$style.follow"
						:aria-label="(topics.includes(tag) ? i18n.ts._community.stopFollowingTopic : i18n.ts._community.followTopic) + ' #' + tag"
						:aria-pressed="topics.includes(tag)"
						:disabled="loading || saving || failed"
						@click="toggle(tag)"
					>
						<i :class="topics.includes(tag) ? 'ti ti-check' : 'ti ti-plus'" aria-hidden="true"></i>
						{{ topics.includes(tag) ? i18n.ts._community.followingTopic : i18n.ts._community.subscriptions }}
					</button>
				</div>
				<MkLoading v-if="searching || (roomsLoading && !results.length)"/>
				<MkError v-else-if="searchFailed" @retry="search"/>
				<MkResult v-else-if="!results.length && !groups.length" type="empty" emptyIcon="ti-hash" :text="term ? i18n.ts._communitySearch.empty : i18n.ts._community.topicsEmpty">
					<MkA v-if="term && showTopicLink" class="_link" :to="topicPath(term)" @click.capture="rememberResult">{{ i18n.ts._community.topicPost }} #{{ term }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
				</MkResult>
				<div v-if="groups.length" @click.capture="rememberResult">
					<XInterestRooms :rooms="groups"/>
				</div>
			</template>
		</section>
	</template>
</div>
</template>

<script lang="ts" setup>
import XInterestRooms from './interest-room-links.vue';
import { useInterestRooms } from '@/composables/use-interest-rooms.js';
import XDiscoveryCover from './discovery-cover.vue';
import { discussionLabel, starterDiscussionPost } from '@/utility/discussion-post.js';
import XPicks from './explore.picks.vue';
import XUpdates from './discussion-updates.vue';
import styles from './community-feed.module.scss';
import { onActivated, computed, inject, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { readingScope, useReadingPosition } from '@/composables/use-reading-position.js';
import MkButton from '@/components/MkButton.vue';
import MkInfo from '@/components/MkInfo.vue';
import MkInput from '@/components/MkInput.vue';
import MkNotesTimeline from '@/components/MkNotesTimeline.vue';
import { useTopicCovers } from '@/composables/use-topic-covers.js';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { rememberDiscoverySearch, returningDiscoverySearch, searchPrompt, topicSearchName } from '@/utility/search-session.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { useRouter } from '@/router.js';
import { confirm, post } from '@/os.js';
import { useGlobalEvent } from '@/events.js';
import { getScrollPosition } from '@@/js/scroll.js';
import { watchlist, progressLoading, refreshProgress } from '@/composables/use-watchlist.js';
import { instance } from '@/instance.js';
import { workTags } from '@/utility/interest-directory.js';
import type { TopicActivity } from '@/utility/community-topics.js';
import { topicNames, topicPath, topicQuery } from '@/utility/community-topics.js';
import { misskeyApi, misskeyApiGet } from '@/utility/misskey-api.js';
import { Paginator } from '@/utility/paginator.js';

const communityHome = inject('communityHome', ref(false));
const props = defineProps<{
	subscriptions: boolean;
	discover?: boolean;
	sharedSubscriptions?: ReturnType<typeof useTopicSubscriptions>;
	initialQuery?: string;
	recentTopics?: TopicActivity[];
}>();
// Only the search list renders event artwork. Its parent and subscription
// feed must not issue additional announcement requests for the same covers.
const covers = props.discover ? undefined : useTopicCovers();
const emit = defineEmits<{ browse: []; close: [] }>();
const router = useRouter();
const subscriptionState = props.sharedSubscriptions ?? useTopicSubscriptions();
const { topics, loading, saving, failed, refresh, toggle } = subscriptionState;
const managing = ref(false);
watch(() => props.subscriptions, () => { managing.value = false; });

async function remove(tag: string) {
	if (loading.value || saving.value || failed.value) return;
	const result = await confirm({ type: 'question', title: i18n.ts._community.topicRemove, text: '#' + tag, plainText: true, okText: i18n.ts._community.stopFollowingTopic });
	if (!result.canceled && topics.value.includes(tag)) await toggle(tag);
	if (!topics.value.length) managing.value = false;
}

const restored = props.sharedSubscriptions && $i ? returningDiscoverySearch($i.id) : undefined;
const input = ref(props.initialQuery ?? restored ?? '');
watch(input, () => {
	if (props.sharedSubscriptions && $i) rememberDiscoverySearch($i.id, '');
});
watch(() => props.initialQuery, value => { input.value = value ?? ''; });
const term = computed(() => topicSearchName(input.value));
const incomplete = computed(() => {
	const prompt = searchPrompt(input.value);
	return prompt === 'topic' || prompt === 'work';
});
const invalid = computed(() => !!input.value.trim() && !term.value && !incomplete.value);
const searching = ref(false);
const searchFailed = ref(false);
// Wait for the debounced query. The discovery board and the subscription feed never issue room searches.
const resolvedTerm = ref<string | null>(null);
const roomsLoading = ref(false);
const groups = useInterestRooms(() => !props.discover && !props.subscriptions && $i?.policies?.chatAvailability === 'available' ? resolvedTerm.value : null, roomsLoading);
const results = ref<string[]>([]);
const showTopicLink = computed(() => !!$i && !searching.value && !searchFailed.value && !roomsLoading.value && !results.value.length && !groups.value.length);
const activity = ref<TopicActivity[]>([]);
const workIndex = computed(() => {
	const index = new Map<string, string[]>();
	for (const row of instance.interestCategories ?? []) {
		for (const work of row.works ?? []) {
			const tags = workTags(work);
			index.set(tags[0], tags);
		}
	}
	return index;
});
onActivated(() => { if (props.subscriptions || props.discover) refreshProgress(); });
watch(() => props.subscriptions || props.discover, enabled => { if (enabled) refreshProgress(); }, { immediate: true });
const tracking = computed(() => Array.from(watchlist.value?.keys() ?? []));
const selected = ref<string | null>(null);
let savedSelection = props.subscriptions ? readingScope() : undefined;
watch([topics, () => props.subscriptions], ([list, subscribed]) => {
	if (!subscribed) savedSelection = undefined;
	if (savedSelection && list.length) {
		// Only a current subscription may become a feed query. Ignore removed
		// topics and consume the choice once, before mounting the timeline.
		selected.value = list.find(tag => JSON.stringify(['subscriptions', tag]) === savedSelection) ?? null;
		savedSelection = undefined;
	}
	if (selected.value && (list.length < 2 || !list.includes(selected.value))) selected.value = null;
	if (!list.length) managing.value = false;
}, { immediate: true });
const feedTags = computed<string[]>(previous => {
	const next = [...new Set((selected.value ? [selected.value] : topics.value).flatMap(tag => workIndex.value.get(tag) ?? [tag]))];
	return previous?.length === next.length && previous.every((tag, i) => tag === next[i]) ? previous : next;
});
const updateTags = computed(() => feedTags.value.filter(tag => tag.length <= 128).slice(0, 100));
const feed = computed(() => feedTags.value.length ? new Paginator('notes/search-by-tag', {
	limit: 15,
	canFetchDetection: 'limit',
	params: { query: topicQuery(feedTags.value) },
}) : null);

const activeTopic = computed(() => selected.value ?? (topics.value.length === 1 ? topics.value[0] : null));
const writing = ref(false);

async function write() {
	if (!$i || !activeTopic.value || writing.value) return;
	writing.value = true;
	try {
		await post(starterDiscussionPost(activeTopic.value, $i.id, instance.interestCategories ?? []));
	} finally {
		writing.value = false;
	}
}

const rootEl = useTemplateRef('rootEl');
useGlobalEvent('notePosted', note => {
	if (!props.subscriptions || managing.value || !rootEl.value?.isConnected || !$i || note?.userId !== $i.id) return;
	if (note.replyId || note.channelId || !['public', 'home'].includes(note.visibility) || !note.tags?.some(tag => feedTags.value.includes(tag))) return;
	// Respect server filtering and leave an in-progress reading session in place.
	const list = feed.value;
	if (!list || (list.items.value.length && getScrollPosition(rootEl.value) > 2)) return;
	void list.init({ keepUntilSuccess: true });
});

useReadingPosition(rootEl, () => {
	if (props.subscriptions) return managing.value ? undefined : JSON.stringify(['subscriptions', selected.value]);
	return props.discover ? 'topics' : undefined;
}, () => {
	if (!props.subscriptions) return;
	const list = feed.value;
	if (list?.canFetchOlder.value && !list.fetchingOlder.value && !list.fetchOlderFailed.value) return list.fetchOlder();
	return undefined;
});

const discussionLinks = shallowRef(new Map<string, string>());
const displayed = computed(() => new Set(feed.value?.items.value.map(note => note.id) ?? []));
watch(() => JSON.stringify(updateTags.value), () => { discussionLinks.value = new Map(); });

let request: AbortController | undefined;
let timer: number | undefined;

function rememberResult(event?: MouseEvent) {
	if (event && !(event.target instanceof Element && event.target.closest('a[href]'))) return;
	if (props.sharedSubscriptions && $i && term.value) rememberDiscoverySearch($i.id, input.value);
}

function openTopic() {
	rememberResult();
	if (term.value) router.push('/tags/:tag', { params: { tag: term.value } });
}

async function search() {
	request?.abort();
	const current = request = new AbortController();
	const timeout = window.setTimeout(() => current.abort(), 10000);
	const tag = term.value;
	searching.value = true;
	searchFailed.value = false;
	try {
		if ($i) {
			const rows = !tag && props.recentTopics ? props.recentTopics
				: await misskeyApi('hashtags/discover', tag ? { query: tag } : {}, undefined, current.signal);
			if (request !== current) return;
			activity.value = rows;
			resolvedTerm.value = tag;
			const visible = tag || props.discover ? rows : [...rows].sort((a, b) => b.latest - a.latest).slice(0, 15);
			results.value = topicNames(visible.map(row => row.tag));
			return;
		}
		const items = tag
			? await misskeyApi('hashtags/search', { query: tag, limit: 15 }, undefined, current.signal)
			: (await misskeyApiGet('hashtags/trend', {}, current.signal)).map(item => item.tag);
		if (props.discover && !tag && !items.length) {
			const popular = await misskeyApi('hashtags/list', { sort: '+mentionedLocalUsers', limit: 12 }, undefined, current.signal);
			items.push(...popular.filter(t => t.mentionedLocalUsersCount > 0).map(t => t.tag));
		}
		if (request === current) results.value = topicNames(items);
	} catch {
		if (request === current) searchFailed.value = true;
	} finally {
		window.clearTimeout(timeout);
		if (request === current) {
			searching.value = false;
			request = undefined;
		}
	}
}

watch([input, () => props.subscriptions], () => {
	window.clearTimeout(timer);
	request?.abort();
	request = undefined;
	searchFailed.value = false;
	resolvedTerm.value = null;
	results.value = [];
	searching.value = false;
	if (props.subscriptions || incomplete.value || invalid.value) return;
	if (term.value) {
		searching.value = true;
		timer = window.setTimeout(search, 250);
	} else {
		void search();
	}
}, { immediate: true });

onUnmounted(() => {
	window.clearTimeout(timer);
	request?.abort();
	request = undefined;
});
</script>

<style lang="scss" module>
.searchBar {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	grid-auto-flow: column;
	gap: var(--home-gap);
	> button { min-width: var(--MI-touchTarget); min-height: 44px; }
}

.manage {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	button { flex: none; min-height: 44px; }
}
.panel .manage h2 { margin: 0; }
.open {
	pointer-events: auto;
	width: 44px;
	height: 44px;
}

.panel, .error {
	padding: 16px;
}

.title {
	font-size: 1em;
	margin: 0;
}

.panel h2 {
	margin-bottom: 12px;

	small {
		opacity: .7;
	}
}

.row, .error {
	display: flex;
	gap: 12px;
	align-items: center;
	justify-content: space-between;
}

.row {
	padding: 10px 0;

	& + & {
		border-top: 1px solid var(--MI_THEME-divider);
	}
}

.name {
	display: flex;
	align-items: center;
	gap: 10px;
	min-width: 0;
	flex: 1;
	min-height: 44px;
}

.follow {
	background: var(--MI_THEME-accentedBg);
	color: var(--MI_THEME-accent);
	border-radius: 24px;
	padding: 10px 14px;
	font-size: .9em;

	&[aria-pressed=true] {
		background: var(--MI_THEME-buttonBg);
		color: var(--MI_THEME-fg);
	}
}

.single {
	display: block;
	line-height: 44px;
}
.chips {
	display: flex;
	gap: 8px;
	flex-wrap: wrap;
	max-height: 145px;
	overflow: auto;

	button {
		max-width: 100%;
		min-height: 40px;
		border-radius: 22px;
		padding: 9px 12px;
		font-size: .92em;
		background: var(--MI_THEME-buttonBg);
	}

	button[aria-pressed=true] {
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
	}
}
</style>
