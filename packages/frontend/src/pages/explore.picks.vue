<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<section v-if="!browse" class="_panel" :class="$style.panel">
	<header>
		<strong>{{ settings ? labels.topicPreferences : hot.length ? topics.hotTopics : topics.recentTopics }}</strong>
		<button type="button" class="_button" :aria-expanded="settings" :aria-label="settings ? i18n.ts.close : labels.topicPreferences" @click="settings = !settings">
			<i class="ti" :class="settings ? 'ti-x' : 'ti-adjustments'" aria-hidden="true"></i>{{ settings ? i18n.ts.close : labels.topicPreferences }}
		</button>
		<button ref="searchToggle" type="button" class="_button" @click="browse = true; settings = false">
			<i class="ti ti-list-search" aria-hidden="true"></i>{{ topics.topicSearchAction }}
		</button>
	</header>
	<div v-if="settings" class="_gaps_s" :class="$style.preferences">
		<MkSwitch v-if="$i" :ariaLabel="labels.topicPersonal" :modelValue="personal" @update:modelValue="setPersonal">{{ labels.topicPersonal }}</MkSwitch>
		<small v-if="$i">{{ topics.topicPersonalHint }}</small>
		<small v-if="manageable.length">{{ labels.topicHelp }}</small>
		<div :class="$style.tags">
			<button v-for="tag in manageable" :key="tag" type="button" class="_button" :aria-label="(hidden.includes(tag) ? labels.topicRestore : labels.topicHide) + ' #' + tag" @click="toggleTag(tag)">
				#{{ tag }} <span v-if="hidden.includes(tag)">{{ labels.topicRestore }}</span> <i class="ti" :class="hidden.includes(tag) ? 'ti-rotate-2' : 'ti-x'" aria-hidden="true"></i>
			</button>
		</div>
	</div>
	<template v-else>
		<div v-if="hot.length" :class="$style.ranking">
			<div v-for="(row, index) in hot" :key="row.tag" :class="$style.entry">
				<MkA :to="topicPath(row.tag)">
					<b>{{ index + 1 }}</b>
					<span class="_nowrap">#{{ row.tag }}</span>
					<small>{{ i18n.tsx._community.weekActivity({ n: row.posts }) }}</small>
				</MkA>
				<span v-if="$i && subscribed.includes(row.tag)" :class="$style.followed" role="status">{{ topics.followingTopic }}</span>
				<button v-else-if="$i" type="button" class="_button" :disabled="disabled" :aria-label="topics.followTopic + ' #' + row.tag" @click="emit('subscribe', row.tag)">
					<span>{{ topics.subscriptions }}</span>
				</button>
			</div>
		</div>
		<template v-if="suggestions.length">
			<strong v-if="hot.length" :class="$style.heading">{{ personal && interests.length ? labels.topicPicks : topics.recentTopics }}</strong>
			<div :class="$style.tags">
				<MkA v-for="tag in suggestions" :key="tag" :to="topicPath(tag)" class="_nowrap">#{{ tag }}</MkA>
			</div>
		</template>
		<MkA v-if="!sidebar && $i?.policies?.chatAvailability === 'available'" to="/explore#groups" :class="$style.rooms">
			<i class="ti ti-users-group" aria-hidden="true"></i>{{ topics.publicRooms }} <i class="ti ti-chevron-right" aria-hidden="true"></i>
		</MkA>
	</template>
</section>
<div v-if="browse" @keydown.esc="closeSearch">
	<slot :closeSearch="closeSearch"></slot>
</div>
<MkLoading v-else-if="pending"/>
<MkError v-else-if="failed" @retry="load"/>
<MkResult v-else-if="!posts.length" type="empty" :text="topics.boardEmpty">
	<button class="_textButton" @click="browse = true">{{ i18n.ts._community.findTopics }}</button>
</MkResult>
<template v-else>
	<strong :class="$style.discussions">{{ i18n.ts._communityLayout.nowDiscussing }}</strong>
	<MkNote v-for="post in posts.slice(0, count)" :key="post.id" :note="post" :data-scroll-anchor="post.id" :homeCard="communityHome" class="_panel" withHardMute/>
	<MkButton v-if="posts.length > count" full @click="count += 12">{{ i18n.ts.loadMore }}</MkButton>
</template>
</template>

<script lang="ts" setup>
import { computed, inject, nextTick, onActivated, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import MkButton from '@/components/MkButton.vue';
import MkNote from '@/components/MkNote.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import { globalEvents, useGlobalEvent } from '@/events.js';
import { rememberDiscoverySearch, returningDiscoverySearch } from '@/utility/search-session.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { miLocalStorage } from '@/local-storage.js';
import { toast } from '@/os.js';
import { singleDeskTopic, suggestedTopics, topicBoards, topicNames, topicPath, topicQuery } from '@/utility/community-topics.js';
import { useEventVisibility } from '@/composables/use-event-visibility.js';
import { discussionPicks, freshDiscovery, leadWithDiscussion, unreadRecommendations, includeViewedCopies, rankInterests } from '@/utility/discussion-picks.js';
import { provideDiscovery, recentDiscovery } from '@/composables/use-discovery-exposure.js';
import { recommendationReturnOrder } from '@/composables/use-reading-position.js';
import { authorFilter } from '@/utility/author-filter.js';
import { recommendationFeedback } from '@/utility/recommendation-feedback.js';
import { viewedPosts } from '@/utility/community-history.js';
import { topicMix } from '@/utility/community-growth.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const props = defineProps<{ subscribed: string[]; disabled: boolean; activity: entities.HashtagsDiscoverResponse; trends: string[]; preferred: string[]; searching: boolean; searchFailed: boolean; syncing?: boolean }>();
const emit = defineEmits<{ subscribe: [tag: string]; retry: [] }>();
const sidebar = inject('communitySidebarSearch', ref(false));
const communityHome = inject('communityHome', ref(false));
const labels = i18n.ts._communityGrowth;
const topics = i18n.ts._community;
const settings = ref(false);
const browse = ref(!!($i && returningDiscoverySearch($i.id)));
const searchToggle = useTemplateRef('searchToggle');

async function closeSearch(event?: KeyboardEvent) {
	if (event?.isComposing || event?.keyCode === 229) return;
	event?.preventDefault();
	if ($i) rememberDiscoverySearch($i.id, '');
	browse.value = false;
	await nextTick();
	searchToggle.value?.focus({ preventScroll: true });
}

const key = `topicPicks:${$i?.id ?? 'guest'}` as const;
const personal = ref(true);
const hidden = ref<string[]>([]);

function readPreferences() {
	try {
		const saved = miLocalStorage.getItemAsJson(key);
		personal.value = saved?.personal !== false;
		hidden.value = Array.isArray(saved?.hidden) ? topicNames(saved.hidden) : [];
	} catch { /* Keep the current settings if browser storage is unavailable. */ }
}

readPreferences();

provideDiscovery(() => personal.value && $i ? 'topics' : null);

function save() {
	try {
		miLocalStorage.setItemAsJson(key, { personal: personal.value, hidden: hidden.value });
		globalEvents.emit('communityTopicPreferencesChanged');
	} catch {
		toast(i18n.ts._communitySearch.storageError);
	}
}

function setPersonal(value: boolean) {
	personal.value = value;
	save();
}

function toggleTag(tag: string) {
	hidden.value = hidden.value.includes(tag) ? hidden.value.filter(t => t !== tag) : [...hidden.value, tag];
	save();
}

const allowed = useEventVisibility();
const boards = computed(() => topicBoards(props.activity, hidden.value));
const hot = computed(() => boards.value.hot.slice(0, 4));
const interests = computed(() => personal.value ? topicNames([...props.preferred, ...boards.value.active.filter(row => row.participated).map(row => row.tag)]).filter(t => !hidden.value.includes(t)).slice(0, 100) : []);
const recent = computed(() => $i ? boards.value.active.slice(0, 20).map(row => row.tag) : props.trends.filter(t => !hidden.value.includes(t)));
const manageable = computed(() => [...new Set([...hidden.value, ...interests.value, ...props.trends, ...posts.value.flatMap(n => n.tags ?? [])])]);
const candidates = shallowRef<entities.Note[]>([]);
const posts = computed(() => candidates.value.filter(post => allowed(post) && !authorFilter.excludes(post.userId)));
const removed = new Set<string>();
useGlobalEvent('noteDeleted', id => {
	if (request) removed.add(id);
	if (candidates.value.some(post => post.id === id)) candidates.value = candidates.value.filter(post => post.id !== id);
});
const suggestions = computed(() => {
	const related = posts.value.filter(n => n.tags?.some(t => interests.value.includes(t))).flatMap(n => n.tags ?? []);
	const adjacent = related.filter(tag => !interests.value.includes(tag));
	const desks = boards.value.active.filter(row => singleDeskTopic(row) && !interests.value.includes(row.tag));
	return suggestedTopics([...adjacent, ...recent.value, ...interests.value], hidden.value, props.subscribed, [...hot.value, ...desks]);
});
const count = ref(12);
const pending = ref(true);
const failed = ref(false);
let request: AbortController | undefined;
let returnOrder = recommendationReturnOrder('topics');
let activated = false;
onActivated(() => {
	if (activated) returnOrder = recommendationReturnOrder('topics');
	activated = true;
	readPreferences();
});
watch(() => JSON.stringify([personal.value, hidden.value]), () => { returnOrder = []; });

async function load() {
	request?.abort();
	request = undefined;
	removed.clear();
	if (props.searchFailed && !interests.value.length) {
		pending.value = true;
		emit('retry');
		return;
	}
	const controller = new AbortController();
	request = controller;
	// The board can arrive before subscriptions and watch progress. Keep
	// the visible rows while updating the personalised results in place.
	const restore = returnOrder;
	pending.value = !restore.length || !posts.value.length;
	failed.value = false;
	const timer = window.setTimeout(() => controller.abort(), 15000);
	const fetchTags = (tags: string[]) => tags.length ? misskeyApi('notes/search-by-tag', {
		query: topicQuery(tags), limit: 30, discovery: true,
	}, undefined, controller.signal) : Promise.resolve([]);
	try {
		const preferred = fetchTags(interests.value);
		const sameQuery = interests.value.length === recent.value.length && interests.value.every((tag, index) => tag === recent.value[index]);
		const [matches, trending] = await Promise.all([preferred, sameQuery ? preferred : fetchTags(recent.value)]);
		if (controller !== request) return;
		const feedback = recommendationFeedback($i?.id ?? 'guest').items.value;
		const skipped = new Set(feedback.map(rule => rule.post));
		const reduced = new Set(feedback.flatMap(rule => rule.tag ? [rule.tag] : []));
		const viewed = personal.value && $i ? viewedPosts($i.id) : new Set<string>();
		const session = personal.value && $i ? recentDiscovery() : new Set<string>();
		for (const id of session) viewed.add(id);
		const pool = topicMix(matches, trending, hidden.value).filter(post => !removed.has(post.id) && !post.deletedAt && allowed(post) && !authorFilter.excludes(post.userId));
		const ignored = includeViewedCopies(pool, skipped);
		const mixed = pool.filter(post => !ignored.has(post.id));
		const rankedPosts = personal.value && $i
			? rankInterests(mixed.filter(post => post.userId !== $i?.id), props.preferred, interests.value)
			: mixed;
		// Keep the returning reader's exact post when two authors shared the same story.
		const order = new Map(restore.map((id, index) => [id, index]));
		const byAnchor = (a: entities.Note, b: entities.Note) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size);
		if (order.size) rankedPosts.sort(byAnchor);
		const preferences = { hidden: hidden.value, viewed: includeViewedCopies(rankedPosts, viewed), reduced };
		const next = discussionPicks(rankedPosts, { limit: mixed.length, ...preferences });
		if (order.size) {
			candidates.value = next.sort(byAnchor);
		} else {
			const rows = freshDiscovery(next, preferences, includeViewedCopies(rankedPosts, session));
			const fresh = unreadRecommendations(rows, preferences);
			candidates.value = [...leadWithDiscussion(fresh, interests.value), ...rows.slice(fresh.length)];
		}
		count.value = restore.length ? Math.max(count.value, restore.length) : 12;
	} catch {
		if (controller === request) failed.value = true;
	} finally {
		window.clearTimeout(timer);
		if (controller === request) {
			request = undefined;
			removed.clear();
			pending.value = false;
		}
	}
}

watch([() => JSON.stringify([personal.value, interests.value, recent.value, hidden.value, props.searching, props.searchFailed]), () => props.syncing], ([query, syncing], [previous]) => {
	if (props.searching) return;
	if (props.searchFailed && !interests.value.length) {
		pending.value = false;
		failed.value = true;
		return;
	}
	if (query !== previous) void load();
	// Every request in this return gets the same snapshot, even when the
	// first response is already visible. A later preference edit starts fresh.
	if (!syncing) returnOrder = [];
}, { immediate: true });
onUnmounted(() => request?.abort());
</script>

<style lang="scss" module>
.panel {
	padding: 4px 16px 14px;
	box-shadow: var(--home-shadow);

	header {
		display: flex;
		align-items: center;
		gap: 8px;
		strong { flex: 1; font-size: var(--MI-sectionTitle); }
		button {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			gap: 4px;
			min-height: 44px;
			min-width: var(--MI-touchTarget);
			font-size: .93em;
			color: var(--MI_THEME-muted, var(--MI_THEME-fg));
		}
		button:hover, button[aria-expanded=true] { color: var(--MI_THEME-accent); }
	}
}

.rooms {
	display: flex;
	align-items: center;
	gap: 8px;
	min-height: 44px;
	color: var(--MI_THEME-accent);
	border-top: 1px solid var(--MI_THEME-divider);
	i:last-child { margin-inline-start: auto; }
}

.ranking {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	column-gap: 28px;
}
.entry {
	display: flex;
	align-items: center;
	min-width: 0;
	a {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		min-width: 0;
	}
	b { color: var(--MI_THEME-accent); }
	small { margin-left: auto; flex: none; font-size: .9rem; font-variant-numeric: tabular-nums; color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
	button, .followed {
		display: grid;
		place-items: center;
		flex: none;
		margin-inline-start: 8px;
		min-width: 60px;
		min-height: 44px;
		font-size: .9em;
	}
	.followed { color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
	button {
		color: var(--MI_THEME-accent);
		span { width: 100%; line-height: 2.3; border-radius: 20px; background: var(--MI_THEME-accentedBg); }
		&:hover:enabled span { color: var(--MI_THEME-fgOnAccent); background: var(--MI_THEME-accent); }
	}
}
.heading {
	font-size: var(--MI-sectionTitle);
	display: block;
	border-top: 1px solid var(--MI_THEME-divider);
	margin: 6px 0 8px;
	padding-top: 10px;
}
.discussions { padding-inline: 14px; }
@media (max-width: 700px) {
	.ranking { grid-template-columns: minmax(0, 1fr); }
}

.tags {
	display: flex;
	gap: 8px;
	flex-wrap: wrap;
	padding-bottom: 10px;
	scrollbar-width: none;

	a, button {
		flex: none;
		max-width: 85%;
		border-radius: 20px;
		padding: 0 11px;
		line-height: var(--MI-actionHeight);
		font-size: .95em;
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
		&:hover { text-decoration: none; background: var(--MI_THEME-buttonHoverBg); }
	}
}

.preferences .tags {
	flex-wrap: wrap;
	max-height: 28dvh;
	overflow-y: auto;
	button { overflow-wrap: anywhere; }
}
</style>
