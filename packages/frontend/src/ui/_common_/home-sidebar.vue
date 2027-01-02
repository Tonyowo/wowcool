<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.sidebar, { [$style.embedded]: embedded }]">
	<XQuickSearch v-if="!embedded && !searching" :class="$style.search" :tags="trends.map(row => row.tag)"/>
	<section v-if="!embedded && discovering && (loading || failed || visibleTopics.length)" class="_panel" :class="$style.panel">
		<header>
			<i class="ti ti-hash" aria-hidden="true"></i>
			<strong>{{ i18n.ts._community.myTopics }}</strong>
			<MkA to="/explore#subscriptions">{{ i18n.ts.all }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
		</header>
		<MkLoading v-if="loading"/>
		<MkError v-else-if="failed" @retry="refresh"/>
		<MkA v-for="tag in visibleTopics.slice(0, 5)" :key="tag" :to="topicPath(tag)" :class="$style.topic">
			<span class="_nowrap">#{{ tag }}</span><i class="ti ti-chevron-right" aria-hidden="true"></i>
		</MkA>
	</section>
	<section v-else-if="!embedded && !discovering && trends.length" class="_panel" :class="$style.panel">
		<header>
			<i class="ti ti-flame" aria-hidden="true"></i>
			<strong>{{ i18n.ts._communityContent.trending }}</strong>
			<MkA to="/explore#topics" :aria-label="i18n.ts.more + ' · ' + i18n.ts._communityContent.trending">{{ i18n.ts.more }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
		</header>
		<MkA v-for="(stat, index) in trends" :key="stat.tag" :to="topicPath(stat.tag)" :class="$style.topic">
			<b>{{ index + 1 }}</b>
			<span class="_nowrap">{{ stat.tag }}</span>
			<small>{{ i18n.tsx._communitySearch.volume({ n: stat.posts }) }}</small>
		</MkA>
	</section>
	<MkA v-else-if="!embedded && !discovering" class="_panel" :class="[$style.panel, $style.topic]" to="/explore#topics">
		<i class="ti ti-hash" aria-hidden="true"></i><span>{{ i18n.ts._community.findTopics }}</span><i class="ti ti-chevron-right" aria-hidden="true"></i>
	</MkA>
	<section v-if="embedded || pending || loading || error || authors.length" class="_panel" :class="$style.panel">
		<header>
			<i class="_peopleSuggestionIcon" aria-hidden="true"></i>
			<strong>{{ i18n.ts._communityGrowth.people }}</strong>
			<button v-if="authors.length > 3" class="_button" type="button" @click="nextBatch">{{ i18n.ts._communityGrowth.next }} <i class="ti ti-arrows-shuffle" aria-hidden="true"></i></button>
			<MkA v-else-if="!embedded" to="/explore#users" :aria-label="i18n.ts.more + ' · ' + i18n.ts._communityGrowth.people">{{ i18n.ts.more }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
		</header>
		<MkLoading v-if="pending || loading"/>
		<button v-else-if="error" type="button" class="_textButton" @click="recommend">{{ i18n.ts.retry }}</button>
		<template v-else>
			<small v-if="embedded && !authors.length">{{ i18n.ts._communityGrowth.noPeople }}</small>
			<small v-else-if="embedded && interests.length && authors.length && !authors.some(item => item.tag)">{{ i18n.ts._communityGrowth.noMatches }}</small>
			<MkCreatorRow v-for="(item, index) in authors" v-show="index >= offset && index < offset + 3" :key="item.user.id + (item.note?.id ?? '')" :item="item" :compact="!embedded"/>
			<div v-if="embedded" :class="$style.creatorLinks">
				<button type="button" class="_button" @click="emit('edit')"><i class="ti ti-adjustments-star" aria-hidden="true"></i> {{ i18n.ts._communityGrowth.editInterests }}</button>
				<MkA to="/works/peers"><i class="ti ti-user-heart" aria-hidden="true"></i> {{ i18n.ts._communityGrowth.reviewPeers }}</MkA>
			</div>
		</template>
	</section>
	<section v-if="roomsEnabled && rooms.length" class="_panel" :class="$style.panel">
		<header>
			<i class="ti ti-heart-handshake" aria-hidden="true"></i>
			<strong>{{ i18n.ts._community.publicRooms }}</strong>
			<MkA to="/explore#groups" :aria-label="i18n.ts.more + ' · ' + i18n.ts._community.publicRooms">{{ i18n.ts.more }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
		</header>
		<MkA v-for="room in rooms" :key="room.id" :to="'/chat/room/' + room.id" :class="$style.room">
			<img v-if="room.avatarUrl" :src="room.avatarUrl" alt="" loading="lazy" referrerpolicy="no-referrer"/>
			<i v-else class="ti ti-users-group" aria-hidden="true"></i>
			<span><strong class="_nowrap" :title="room.name">{{ room.name }}</strong><small>{{ i18n.tsx._groupChat.members({ n: room.memberCount }) }} · {{ roomStatus(room) }}</small></span>
			<i class="ti ti-chevron-right" aria-hidden="true"></i>
		</MkA>
	</section>
	<footer v-if="!embedded" :class="$style.links">
		<MkA to="/about"><i class="ti ti-info-circle" aria-hidden="true"></i> {{ i18n.ts._communityLayout.about }}</MkA>
		<a v-if="source" :href="source" target="_blank" rel="noopener noreferrer"><i class="ti ti-code" aria-hidden="true"></i> {{ i18n.ts.sourceCode }}</a>
		<MkA to="/about-misskey">{{ i18n.ts._communityLayout.poweredBy }} Misskey</MkA>
	</footer>
</div>
</template>

<script lang="ts" setup>
import XQuickSearch from './quick-search.vue';
import { computed, ref, shallowRef, watch } from 'vue';
import { version } from '@@/js/config.js';
import { $i } from '@/i.js';
import { useRouter } from '@/router.js';
import { instance } from '@/instance.js';
import { roomStatus, useInterestRooms } from '@/composables/use-interest-rooms.js';
import { i18n } from '@/i18n.js';
import MkCreatorRow from '@/components/MkCreatorRow.vue';
import { useCreatorSuggestions } from '@/composables/use-creator-suggestions.js';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { useGlobalEvent } from '@/events.js';
import { matchesTopic } from '@/utility/discussion-picks.js';
import { discussionPreferences } from '@/utility/discussion-selection.js';
import { topicPath, topicBoards } from '@/utility/community-topics.js';
import type { TopicActivity } from '@/utility/community-topics.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const emit = defineEmits<{ edit: [] }>();
const props = defineProps<{ embedded?: boolean; roomsEnabled?: boolean }>();
const directory = useInterestRooms(() => props.roomsEnabled);
const rooms = computed(() => directory.value.slice(0, 3));

const source = computed(() => instance.repositoryUrl || (instance.providesTarball ? '/tarball/misskey-' + version + '.tar.gz' : null));
const prefs = shallowRef(discussionPreferences());
useGlobalEvent('communityTopicPreferencesChanged', () => {
	prefs.value = discussionPreferences();
});
const activity = shallowRef<TopicActivity[]>([]);
const hidden = computed(() => new Set(prefs.value.hidden));
const trends = computed(() => {
	// Tags sharing the same sole post should not take over the sidebar.
	const singlePosts = new Set<number>();
	return topicBoards(activity.value, prefs.value.hidden).hot.filter(item => {
		if (matchesTopic(item.tag, hidden.value)) return false;
		if (item.posts !== 1 || !item.latest) return true;
		if (singlePosts.has(item.latest)) return false;
		singlePosts.add(item.latest);
		return true;
	}).slice(0, 5);
});
const offset = ref(0);

function nextBatch() {
	offset.value = offset.value + 3 >= authors.value.length ? 0 : offset.value + 3;
}

const router = useRouter();
const searching = computed(() => router.currentRef.value.route.path === '/search');

const discovering = computed(() => {
	const route = router.currentRef.value;
	return searching.value || (route.route.path === '/explore' && route.props.get('initialTab') === 'topics');
});

// Search and Topics own their rankings. Reuse the sidebar data on return.
watch(() => !props.embedded && !discovering.value, async (visible, _, onCleanup) => {
	if (!visible || !$i || activity.value.length) return;
	const controller = new AbortController();
	const timeout = window.setTimeout(() => controller.abort(), 10000);
	onCleanup(() => {
		window.clearTimeout(timeout);
		controller.abort();
	});
	try {
		const rows = await misskeyApi('hashtags/discover', {}, undefined, controller.signal);
		if (!controller.signal.aborted) activity.value = rows;
	} catch { /* Keep the topic directory accessible offline. */ } finally {
		window.clearTimeout(timeout);
	}
}, { immediate: true });

const { topics, loading, failed, refresh } = useTopicSubscriptions();
const visibleTopics = computed(() => topics.value.filter(tag => !matchesTopic(tag, hidden.value)));
const interests = computed<string[]>(previous => {
	const next = prefs.value.personalize ? visibleTopics.value : [];
	if (next.length === topics.value.length) return topics.value;
	return previous?.length === next.length && previous.every((tag, index) => tag === next[index]) ? previous : next;
});
const { people, busy: pending, error, recommend } = useCreatorSuggestions(() => loading.value ? null : interests.value);
const authors = computed(() => {
	const eligible = people.value.filter(item => !item.note?.tags?.some(tag => matchesTopic(tag, hidden.value)) &&
		(!item.tag || !matchesTopic(item.tag, hidden.value)));
	// Keep relevant member posts first. Move a second desk to the next
	// batch when another creator is available, without dropping anyone.
	const members = eligible.filter(item => item.user.verification?.kind !== 'official');
	const first = members.filter(item => item.tag && item.note).slice(0, 3);
	// No topic match: use the API's recent creator order rather than
	// advertising the same desks that already dominate the timeline.
	if (!eligible.some(item => item.tag)) first.push(...members.filter(item => item.user.notesCount > 0).slice(0, 3));
	let desk = false;
	for (const item of eligible) {
		if (first.length === 3) break;
		if (first.includes(item)) continue;
		if (item.user.verification?.kind === 'official') {
			if (desk) continue;
			desk = true;
		}
		first.push(item);
	}
	return [...first, ...eligible.filter(item => !first.includes(item))];
});
watch(authors, list => { if (offset.value >= list.length) offset.value = 0; });
</script>

<style lang="scss" module>
.creatorLinks {
	display: flex;
	align-items: center;
	justify-content: space-around;
	gap: 8px;
	margin-top: 8px;
	border-top: 1px solid var(--MI_THEME-divider);
	font-size: 13px;

	> * {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
	}

	i {
		color: var(--MI_THEME-accent);
	}
}

.sidebar > .search {
	position: sticky;
	top: 0;
	z-index: 10;
	padding-block: 14px 10px;
	margin-bottom: -10px;
	background: var(--MI_THEME-bg);
}

.sidebar {
	display: flex;
	flex-direction: column;
	gap: 16px;
}

.topic, .panel header {
	display: flex;
	align-items: center;
	gap: 8px;
}

.panel {
	padding: 12px 20px 17px;
	box-shadow: var(--home-shadow);
	line-height: 1.5;

	header {
		min-height: 40px;
		margin-bottom: 3px;

		> i { font-size: 17px; }
	}

	header > i, .topic > i {
		color: var(--MI_THEME-accent);
	}

	header strong {
		flex: 1;
		font-size: var(--MI-sectionTitle);
	}

	header a, header button, small {
		color: var(--MI_THEME-muted, var(--MI_THEME-fg));
		font-size: .9rem;
	}

	header a, header button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 40px;
	}

	header button:hover, header a:hover {
		color: var(--MI_THEME-accent);
	}
}

.topic {
	color: var(--home-ink);
	min-height: 40px;

	span { flex: 1; min-width: 0; }
	b { width: 16px; color: var(--MI_THEME-accent); }
	i { font-size: 14px; }
}

.links {
	display: flex;
	flex-wrap: wrap;
	padding-inline: 12px;
	line-height: 2;
	font-size: .86rem;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));

	a:last-child {
		flex-basis: 100%;
	}

	a:not(:last-child, :first-child)::before {
		content: '|';
		margin-inline: 9px;
	}
}

.room {
	display: grid;
	grid-template-columns: 40px minmax(0, 1fr) auto;
	align-items: center;
	gap: 12px;
	min-height: 60px;

	> img, > i:first-child {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 10px;
		object-fit: cover;
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
	}

	strong, small { display: block; }
}

.embedded {
	gap: var(--home-gap, 12px);
	.room { grid-template-columns: 42px minmax(0, 1fr) auto; }
}
</style>
