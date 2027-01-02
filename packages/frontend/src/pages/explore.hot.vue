<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div class="_gaps">
	<MkLoading v-if="loading && !posts.length"/>
	<MkError v-else-if="error" @retry="load()"/>
	<template v-else>
		<MkResult v-if="!visible.length" class="_panel" type="empty" emptyIcon="ti-sparkles" :text="i18n.ts.noNotes">
			<MkA class="_link" to="/explore#topics">{{ i18n.ts._community.findTopics }}</MkA>
		</MkResult>
		<MkNote v-for="post in visible.slice(0, 2)" :key="post.id" :data-scroll-anchor="post.id" :note="post" class="_panel" :homeCard="homeCard" withHardMute/>
		<XArt :interests="interests" :notes="visible"/>
		<slot/>
		<MkNote v-for="post in visible.slice(2)" :key="post.id" :data-scroll-anchor="post.id" :note="post" class="_panel" :homeCard="homeCard" withHardMute/>
	</template>
</div>
</template>

<script lang="ts" setup>
import XArt from './gallery/discovery.vue';
import { computed, inject, provide, onActivated, onDeactivated, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import MkNote from '@/components/MkNote.vue';
import { discussionPreferences } from '@/utility/discussion-selection.js';
import { discoveryMinimum, freshDiscovery, leadWithDiscussion, fillRecommendations, includeViewedCopies, matchesTopic, recommendationFeed, unreadRecommendations } from '@/utility/discussion-picks.js';
import { useGlobalEvent } from '@/events.js';
import { readProgress } from '@/utility/watchlist.js';
import { watchlist } from '@/composables/use-watchlist.js';
import { canRemember, viewedPosts } from '@/utility/community-history.js';
import { recentDiscovery } from '@/composables/use-discovery-exposure.js';
import { recommendationReturnOrder } from '@/composables/use-reading-position.js';
import { useEventVisibility } from '@/composables/use-event-visibility.js';
import { authorFilter } from '@/utility/author-filter.js';
import { topicNames, topicQuery } from '@/utility/community-topics.js';
import { feedFeedback, pickMenu, recommendationFeedback } from '@/utility/recommendation-feedback.js';
import * as os from '@/os.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const props = defineProps<{ homeCard?: boolean; refresh?: number }>();
const emit = defineEmits<{ busy: [loading: boolean]; refreshed: [] }>();
const loading = ref(false);
const error = ref(false);
const posts = shallowRef<entities.Note[]>([]);
const interests = shallowRef<string[]>([]);
const allowed = useEventVisibility();
const feedback = inject(feedFeedback, () => recommendationFeedback($i?.id ?? 'guest'), true);
const visible = computed(() => {
	const skipped = new Set(feedback.items.value.map(item => item.post));
	return posts.value.filter(post => !skipped.has(post.id) && allowed(post) && !authorFilter.excludes(post.userId));
});
const labels = i18n.ts._communityGrowth;

function skip(id: string, tag?: string) {
	try {
		const undo = feedback.add(id, tag);
		os.toast(labels.pickHint, { label: i18n.ts._communitySafety.undo, run: () => {
			try {
				undo();
			} catch { os.toast(i18n.ts._communitySearch.storageError); }
		} });
	} catch { os.toast(i18n.ts._communitySearch.storageError); }
}

provide(pickMenu, note => {
	if (!$i || !posts.value.some(post => post.id === note.id)) return [];
	const tags = topicNames(note.tags ?? []);
	const skipPost = { icon: 'ti ti-eye-off', text: labels.skipPost, action: () => skip(note.id) };
	const item = { text: labels.skipPick, icon: 'ti ti-heart-off' };
	if (!tags.length) return [{ ...item, caption: labels.pickHint, action: skipPost.action }];
	return [{
		...item, type: 'parent',
		children: [
			{ ...skipPost, caption: labels.pickHint },
			{ type: 'divider' },
			{ type: 'label', text: labels.fewerPicks },
			...tags.map(tag => ({ icon: 'ti ti-hash', text: tag, action: () => skip(note.id, tag) })),
		],
	}];
});
// A deletion can race the chart or its optional topic supplement.
const removed = new Set<string>();
useGlobalEvent('noteDeleted', id => {
	if (loading.value) removed.add(id);
	if (posts.value.some(post => post.id === id)) posts.value = posts.value.filter(post => post.id !== id);
});
let updated = 0;
let subscriptionsChanged = false;
let lastPreferences = '';
let request: AbortController | undefined;
let active = true;

// A slow optional discovery source must not hold the main feed for 15 seconds.
async function optional<T>(signal: AbortSignal, load: (signal: AbortSignal) => Promise<T>) {
	if (signal.aborted) return;
	const controller = new AbortController();
	const stop = () => controller.abort();
	const timer = window.setTimeout(stop, 1500);
	signal.addEventListener('abort', stop, { once: true });
	try {
		return await load(controller.signal);
	} catch {
		return;
	} finally {
		window.clearTimeout(timer);
		signal.removeEventListener('abort', stop);
	}
}

async function loadSubscriptions(hidden: string[], signal: AbortSignal) {
	const registry = async (name: string) => misskeyApi<Record<string, unknown>>('i/registry/get-all', {
		scope: ['client', 'community', name],
	}, undefined, signal);
	const excluded = new Set(hidden);
	const [subscriptions, tracking] = await Promise.allSettled([
		registry('topics'), watchlist.value ?? registry('watchlist').then(readProgress),
	]);
	return topicNames([
		...(subscriptions.status === 'fulfilled' ? Object.values(subscriptions.value) : []),
		...(tracking.status === 'fulfilled' ? tracking.value.keys() : []),
	]).filter(t => !matchesTopic(t, excluded)).slice(0, 100);
}

async function fetchTags(topics: string[], limit: number, signal: AbortSignal) {
	if (!topics.length || signal.aborted) return [];
	const rows = await misskeyApi('notes/search-by-tag', { query: topicQuery(topics), discovery: true, limit }, undefined, signal);
	const since = Date.now() - 7 * 86400000;
	return rows.filter(row => Date.parse(row.createdAt) >= since && canRemember(row) && !row.renoteId && !row.replyId &&
		!row.channelId && !row.tags?.some(tag => /_ep[1-9][0-9]{0,3}$/u.test(tag)));
}

async function load(order: string[] = [], manual = false) {
	request?.abort();
	const controller = new AbortController();
	request = controller;
	removed.clear();
	const { signal } = controller;
	const timeout = window.setTimeout(() => controller.abort(), 15000);
	loading.value = true;
	emit('busy', true);
	error.value = false;
	subscriptionsChanged = false;
	const prefs = discussionPreferences();
	const { personalize, hidden } = prefs;
	const preferences = JSON.stringify(prefs);
	// Never keep a previously personalized feed when the user opts out
	// or hides a topic, even when the replacement request fails.
	if (lastPreferences !== preferences) {
		posts.value = [];
		interests.value = [];
		lastPreferences = preferences;
		updated = 0;
	}

	function failed() {
		if (request !== controller) return;
		if (!visible.value.length) {
			error.value = true;
			return;
		}
		// Keep the current cards and reading anchor on a failed refresh.
		if (active) os.toast(window.navigator.onLine ? i18n.ts._viewFeedback.failed : i18n.ts._communityRecovery.offline, {
			label: i18n.ts.retry,
			run: () => {
				if (active && request === controller) void load(order, manual);
			},
		}, 'recommendations');
	}

	try {
		const [discussion, chart, subscriptions] = await Promise.allSettled([
			misskeyApi('notes/featured', { discussions: true, personalize, limit: 24 }, undefined, signal),
			misskeyApi('notes/featured', { period: 'week', limit: 50 }, undefined, signal),
			personalize && $i ? optional(signal, async deadline => {
				const topics = await loadSubscriptions(hidden, deadline);
				const matches = await fetchTags(topics, 20, deadline).catch(() => []);
				return { topics, matches };
			}) : undefined,
		]);
		if (request !== controller) return;
		const { topics, matches } = subscriptions.status === 'fulfilled' && subscriptions.value ? subscriptions.value : { topics: [], matches: [] };
		const history = personalize ? viewedPosts($i?.id) : new Set<string>();
		const session = personalize ? recentDiscovery() : new Set<string>();
		for (const id of session) history.add(id);
		feedback.refresh();
		const ignored = new Set(feedback.items.value.map(item => item.post));
		const pool = [...(chart.status === 'fulfilled' ? chart.value : []), ...(discussion.status === 'fulfilled' ? discussion.value : []), ...matches];
		const skipped = includeViewedCopies(pool, ignored);
		const reduced = new Set(feedback.items.value.flatMap(item => item.tag ? [item.tag] : []));
		const eligible = (post: entities.Note) => !removed.has(post.id) && !skipped.has(post.id) && post.userId !== $i?.id && !post.deletedAt && allowed(post) && !authorFilter.excludes(post.userId);
		const rank = new Map(order.map((id, index) => [id, index]));

		const popular = chart.status === 'fulfilled' ? chart.value.filter(eligible) : [];
		const discussions = discussion.status === 'fulfilled' ? discussion.value.filter(eligible) : [];
		const primaryIds = new Set([...popular, ...discussions].map(post => post.id));

		function candidates(rows: entities.Note[], seen: Set<string>) {
			const filtered = rows.filter(eligible);
			// Opening a post marks it read. Keep previously displayed, still
			// eligible supplements for this return only, never in stored history.
			for (const post of filtered) if (rank.has(post.id) && !primaryIds.has(post.id)) seen.delete(post.id);
			return filtered;
		}

		const subscribed = candidates(matches, history);
		const viewed = includeViewedCopies([...popular, ...discussions, ...subscribed], history);
		let next = recommendationFeed(
			popular,
			discussions,
			{ interests: topics, hidden, viewed, reduced, returnRank: rank },
			subscribed,
		);
		const preferences = { hidden, reduced, viewed };
		const fresh = unreadRecommendations(next, preferences);
		if (!order.length && fresh.length) {
			next = [...leadWithDiscussion(fresh, topics), ...next.slice(fresh.length)];
		}
		if ($i && fresh.length < discoveryMinimum) {
			// Render the leading cards immediately. Only append below them.
			if (!order.length && !posts.value.length && fresh.length) {
				posts.value = next.slice(0, fresh.length);
				interests.value = topics;
			}
			const rows = await optional(signal, async deadline => {
				const board = await misskeyApi('hashtags/discover', {}, undefined, deadline);
				const excluded = new Set([...hidden, ...reduced]);
				const tags = topicNames(board.map(row => row.tag)).filter(tag => !matchesTopic(tag, excluded));
				return fetchTags(tags.slice(0, 16), 30, deadline);
			});
			if (request !== controller) return;
			if (rows?.length) {
				const excluded = includeViewedCopies([...pool, ...rows], ignored);
				next = fillRecommendations(next, candidates(rows.filter(row => !excluded.has(row.id)), viewed), preferences);
			}
		}
		if (!next.length && (discussion.status === 'rejected' || chart.status === 'rejected')) {
			failed();
			return;
		}
		next = next.filter(eligible);
		// Avoid replaying recently visible home cards on a fresh visit.
		// Keep a sparse feed usable and never discard a return anchor.
		if (!order.length) next = freshDiscovery(next, preferences, includeViewedCopies(pool, session));
		if (order.length) {
			next.sort((a, b) => (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length));
		}
		posts.value = next;
		interests.value = topics;
		updated = Date.now();
		if (active && manual) emit('refreshed');
	} catch {
		failed();
	} finally {
		window.clearTimeout(timeout);
		if (request === controller) {
			loading.value = false;
			emit('busy', false);
		}
	}
}

void load(recommendationReturnOrder());
watch(() => props.refresh, () => { void load([], true); });
useGlobalEvent('communityTopicsChanged', () => {
	subscriptionsChanged = true;
});
onActivated(() => {
	active = true;
	// Switching tabs may change the filters while an old request is in flight.
	if (subscriptionsChanged || lastPreferences !== JSON.stringify(discussionPreferences())) void load();
	// A cached page may expire while reading a detail page. Restore only
	// the current history entry, never on explicit refresh or new filters.
	else if (!loading.value && Date.now() - updated >= 5 * 60000) void load(recommendationReturnOrder());
});
onDeactivated(() => { active = false; });
onUnmounted(() => {
	request?.abort();
	request = undefined;
});
</script>
