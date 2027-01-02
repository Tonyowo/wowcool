<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<section class="_panel _gaps" :class="[$style.panel, { [$style.wizard]: step }]">
	<MkInfo v-if="failed" warn role="alert">
		<span v-if="failedTag" class="_nowrap" :class="$style.failedTag">#{{ discussionLabel(failedTag) }}</span>
		{{ atLimit ? i18n.tsx._community.topicLimit({ count: topicLimit }) : i18n.ts._community.topicSyncError }}
		<button ref="retryButton" type="button" class="_textButton" :class="$style.retry" @click="retry">{{ i18n.ts.retry }}</button>
	</MkInfo>
	<div v-if="step !== 'people'" :class="step ? $style.picker : '_gaps_s'">
		<strong v-if="!step"><i class="ti ti-hash" aria-hidden="true"></i> {{ labels.choose }}</strong>
		<small>{{ step ? setup.pickTopics : labels.intro }}</small>
		<MkInput v-if="searchable" ref="search" v-model="input" :class="feed.searchInput" type="search" :placeholder="searchLabel" :ariaLabel="searchLabel" @enter="search?.blur()">
			<template #prefix><i class="ti ti-search" aria-hidden="true"></i></template>
			<template v-if="input" #suffix>
				<button type="button" class="_button" :class="feed.clearSearch" :aria-label="i18n.ts._communitySearch.clearInput" @click="input = ''; search?.focus()"><i class="ti ti-x" aria-hidden="true"></i></button>
			</template>
		</MkInput>
		<small v-if="prompt" role="status">{{ prompt === 'topic' ? i18n.ts._community.topicInput : searchLabel }}</small>
		<MkLoading v-else-if="searching"/>
		<template v-else>
			<small v-if="searchError" role="status">
				{{ i18n.ts._communitySearch.searchFailed }}
				<button type="button" class="_textButton" :class="$style.retry" @click="searchRetry++">{{ i18n.ts.retry }}</button>
			</small>
			<small v-else-if="input.trim() && !choices.length && !visibleWorks.length" role="status">
				{{ i18n.ts._communitySearch.empty }}
			</small>
			<div v-if="choices.length" :class="[$style.tags, { [$style.categories]: step && !input.trim() }]">
				<button v-for="{ id, tag, label } in choices" :key="id" type="button" class="_button _nowrap" :aria-pressed="topics.includes(tag)" v-bind="pickState(tag)" @click="toggle(tag)">
					<i v-if="!step || topics.includes(tag)" :class="topics.includes(tag) ? 'ti ti-check' : 'ti ti-plus'" aria-hidden="true"></i> {{ label }}
				</button>
			</div>
			<template v-if="visibleWorks.length">
				<div :class="$style.row">
					<strong>{{ setup.chooseWorks }}</strong>
					<button v-if="shelf.length > 4" type="button" class="_textButton" @click="batch = (batch + 1) % Math.ceil(shelf.length / 4)">{{ labels.next }}</button>
				</div>
				<div :class="[$style.works, { [$style.textOnly]: visibleWorks.every(work => !work.cover || failedCovers.has(work.cover)) }]">
					<button v-for="work in visibleWorks" :key="work.tag" type="button" class="_button" :class="{ [$style.noCover]: !work.cover || failedCovers.has(work.cover) }" :title="work.title" :aria-pressed="topics.includes(work.tag)" v-bind="pickState(work.tag)" @click="toggle(work.tag)">
						<img v-if="work.cover && !failedCovers.has(work.cover)" :src="getProxiedImageUrl(work.cover, 'preview')" alt="" loading="lazy" referrerpolicy="no-referrer" @error="failedCovers.add(work.cover)"/>
						<i v-if="topics.includes(work.tag)" class="ti ti-check" aria-hidden="true"></i>
						<span>{{ work.title }}</span>
					</button>
				</div>
			</template>
			<template v-if="step && !input.trim() && suggestions.length">
				<strong>{{ setup.otherTopics }}</strong>
				<div :class="$style.tags">
					<button v-for="tag in suggestions" :key="tag" type="button" class="_button _nowrap" :aria-pressed="topics.includes(tag)" v-bind="pickState(tag)" @click="toggle(tag)"><i v-if="topics.includes(tag)" class="ti ti-check" aria-hidden="true"></i> #{{ discussionLabel(tag) }}</button>
				</div>
			</template>
		</template>
		<div v-if="step && hiddenSelections.length" :class="$style.selected" role="group" :aria-label="i18n.ts._community.myTopics">
			<small>{{ i18n.ts._community.followingTopic }}</small>
			<button v-for="tag in hiddenSelections" :key="tag" type="button" class="_button _nowrap" v-bind="pickState(tag)" :aria-label="i18n.ts._community.stopFollowingTopic + ' #' + discussionLabel(tag)" @click="toggle(tag)">#{{ discussionLabel(tag) }} <i class="ti ti-x" aria-hidden="true"></i></button>
		</div>
	</div>
	<div v-if="step !== 'topics'" :class="step ? $style.people : '_gaps_s'">
		<div v-if="!step" :class="$style.row">
			<strong>{{ labels.people }}</strong>
			<button v-if="people.length > size" type="button" class="_textButton" @click="page = (page + 1) % Math.ceil(people.length / size)">
				<i class="ti ti-refresh" aria-hidden="true"></i> {{ labels.next }}
			</button>
		</div>
		<small v-if="!busy && !loading && people.length">{{ topics.length && !currentPeople.some(item => item.tag) ? labels.noMatches : step ? setup.meetHint : topics.length ? labels.why : labels.popular }}</small>
		<MkLoading v-if="busy || loading"/>
		<MkError v-else-if="error" @retry="recommend"/>
		<div v-else-if="people.length">
			<MkCreatorRow v-for="(item, index) in people" v-show="Math.floor(index / size) === page" :key="item.user.id + (item.note?.id ?? '')" :item="item"/>
		</div>
		<small v-else>{{ labels.noPeople }}</small>
		<div v-if="step && (people.length > size || $i?.notesCount === 0)" :class="$style.first">
			<small v-if="$i?.notesCount === 0 && topics.length">{{ setup.firstTopicHint }}</small>
			<div :class="$style.tags">
				<button v-if="people.length > size" type="button" class="_textButton" @click="page = (page + 1) % Math.ceil(people.length / size)">
					<i class="ti ti-refresh" aria-hidden="true"></i> {{ labels.next }}
				</button>
				<template v-if="$i?.notesCount === 0">
					<button type="button" class="_button" :class="$style.write" data-testid="setup-first-post" @click="emit('compose')"><i class="_publishIcon" aria-hidden="true"></i> {{ setup.firstPost }}</button>
					<button v-for="tag in postTopics" :key="tag" type="button" class="_button _nowrap" :aria-label="setup.firstPost + ' #' + discussionLabel(tag)" @click="emit('compose', tag)">#{{ discussionLabel(tag) }}</button>
				</template>
			</div>
		</div>
	</div>
</section>
</template>

<script lang="ts" setup>
import { computed, ref, useTemplateRef, watch } from 'vue';
import feed from './community-feed.module.scss';
import { $i } from '@/i.js';
import { getProxiedImageUrl } from '@/utility/media-proxy.js';
import MkCreatorRow from '@/components/MkCreatorRow.vue';
import { useCreatorSuggestions } from '@/composables/use-creator-suggestions.js';
import MkInput from '@/components/MkInput.vue';
import MkInfo from '@/components/MkInfo.vue';
import { discussionLabel } from '@/utility/discussion-post.js';
import { useInterestSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { instance } from '@/instance.js';
import type { StarterWork } from '@/utility/interest-directory.js';
import { catalogueCategories, starterCategories, starterWorks } from '@/utility/interest-directory.js';
import { eventTopic, seasonCategories } from '@/utility/community-growth.js';
import { searchPrompt, searchTerms, topicSearchName } from '@/utility/search-session.js';
import { topicLimit, topicName, topicNames } from '@/utility/community-topics.js';
import { misskeyApi, misskeyApiGet } from '@/utility/misskey-api.js';
import { i18n } from '@/i18n.js';

const props = defineProps<{ searchable?: boolean; step?: 'topics' | 'people' }>();

const emit = defineEmits<{ compose: [tag?: string]; unsaved: [failed: boolean]; selection: [topic: string | undefined, saving: boolean] }>();
const labels = i18n.ts._communityGrowth;
const setup = i18n.ts._communityLayout;
const { topics, loading, saving, pending, failed, atLimit, canToggle, retry, toggle } = useInterestSubscriptions({ continueOnUnmount: !props.step });
const failedTag = computed(() => pending.value.keys().next().value);
const retryButton = useTemplateRef<HTMLButtonElement>('retryButton');
watch(retryButton, button => {
	if (button && props.step) button.scrollIntoView?.({ block: 'nearest' });
}, { flush: 'post' });
const search = useTemplateRef<{ focus(): void; blur(): void }>('search');

function pickState(tag: string) {
	return {
		'aria-busy': saving.value && pending.value.has(tag),
		disabled: !canToggle(tag),
	};
}

watch(() => failed.value && pending.value.size > 0, value => emit('unsaved', value), { immediate: true });
watch([topics, saving], () => emit('selection', topics.value[0], saving.value), { immediate: true, flush: 'sync' });
const trends = ref<string[]>([]);
const input = ref('');
const searchLabel = setup.findInterest;
const found = ref<StarterWork[]>([]);
const batch = ref(0);
const failedCovers = ref(new Set<string>());
watch(() => props.searchable, () => { input.value = ''; });
const prompt = computed(() => searchPrompt(input.value));
const term = computed(() => topicSearchName(input.value));
const matches = ref<string[]>([]);
const searching = ref(false);
const searchError = ref(false);
const searchRetry = ref(0);

watch([() => input.value.trim(), searchRetry], ([query], _, onCleanup) => {
	matches.value = [];
	found.value = [];
	const tag = term.value;
	searchError.value = false;
	const { quoted, text, workQuery } = searchTerms(query);
	// Retain book marks for catalogue year/edition parsing, compare bare titles locally.
	const title = quoted ? text : query.replace(/^[#＃](.*?)[#＃]?$/u, '$1').trim();
	const searchWorks = props.searchable && title && query.length <= 120 && !title.includes('\0');
	searching.value = !prompt.value && !!(tag || searchWorks);
	if (!searching.value) return;
	const controller = new AbortController();
	let stale = false;
	const timer = window.setTimeout(async () => {
		const deadline = window.setTimeout(() => controller.abort(), 10000);
		try {
			const [tags, works] = await Promise.allSettled([
				tag ? misskeyApi('hashtags/search', { query: tag, limit: 12 }, undefined, controller.signal) : null,
				searchWorks ? misskeyApi('works/search', { query: quoted ? workQuery : title, limit: 12 }, undefined, controller.signal) : null,
			]);
			if (stale) return;
			const remoteWorks = works.status === 'fulfilled' && Array.isArray(works.value) ? works.value : [];
			const remoteTags = tags.status === 'fulfilled' && Array.isArray(tags.value) ? tags.value : [];
			// Curated choices may not have posts yet. Keep them searchable, even on a partial response.
			const needle = title.normalize('NFKC').toLowerCase();
			const localWorks = searchWorks ? onboarding.flatMap(row => row.works?.length ? row.works : catalogue.value[row.id] ?? [])
				.filter(work => (work.title || work.tag).normalize('NFKC').toLowerCase().includes(needle) || (tag && topicName(work.tag) === tag)) : [];
			found.value = [...remoteWorks, ...localWorks];
			const localTags = tag ? [...topics.value, ...categories, ...suggestions.value].filter(name => name.startsWith(tag)) : [];
			matches.value = topicNames([...localTags, ...remoteTags]).slice(0, 12);
			searchError.value = tags.status === 'rejected' || works.status === 'rejected';
		} catch {
			if (!stale) searchError.value = true;
		} finally {
			window.clearTimeout(deadline);
			if (!stale) searching.value = false;
		}
	}, 250);
	onCleanup(() => {
		stale = true;
		window.clearTimeout(timer);
		controller.abort();
	});
});

const directory = instance.interestCategories?.length ? instance.interestCategories : starterCategories();
const onboarding = catalogueCategories(directory);
const categoryChoices = (props.step ? onboarding : directory.filter(item => !item.parent)).flatMap(item => {
	const tag = topicName(item.topics[0] ?? item.keywords[0] ?? item.name);
	return tag ? [{ id: item.id, tag, label: props.step || item.name.toLowerCase() === tag ? item.name : item.name + ' #' + tag }] : [];
});
const categories = categoryChoices.map(item => item.tag);
const starterTopics = computed(() => topicNames([...topics.value.slice(0, 6), ...trends.value, ...categories]).slice(0, 12));
const events = ref<string[]>([]);
const catalogue = ref<Record<string, StarterWork[]>>({});
const preferred = computed(() => categoryChoices.filter(item => topics.value.includes(item.tag)).map(item => item.id));
const shelf = computed(() => {
	if (input.value.trim()) return starterWorks([found.value]);
	if (!props.step) return [];
	const rows = onboarding.filter(item => !preferred.value.length || preferred.value.includes(item.id));
	return starterWorks(rows.map(row => row.works?.length ? row.works : catalogue.value[row.id] ?? []));
});
watch([input, () => preferred.value.join(',')], () => { batch.value = 0; });
watch(shelf, items => {
	if (batch.value * 4 >= items.length) batch.value = 0;
});
const visibleWorks = computed(() => shelf.value.slice(batch.value * 4, batch.value * 4 + 4)
	.map(work => ({ ...work, title: work.title || discussionLabel(work.tag) })));
const suggestions = computed(() => topicNames([...trends.value, ...events.value, ...onboarding.flatMap(row => row.topics.slice(1))])
	.filter(tag => !categories.includes(tag) && !onboarding.some(row => row.works?.some(work => topicName(work.tag) === tag)) && !shelf.value.some(work => work.tag === tag)).slice(0, 4));
const postTopics = computed(() => [...topics.value].sort((a, b) => Number(categories.includes(a)) - Number(categories.includes(b))).slice(0, 3));
const choices = computed(() => {
	if (!input.value.trim() && props.step) return categoryChoices;
	return (input.value.trim() ? matches.value : starterTopics.value).filter(tag => !visibleWorks.value.some(work => work.tag === tag))
		.map(tag => ({ id: tag, tag, label: (props.step ? '#' : '') + discussionLabel(tag) }));
});
const hiddenSelections = computed(() => {
	if (searching.value) return topics.value;
	const visible = new Set([...choices.value.map(item => item.tag), ...visibleWorks.value.map(work => work.tag)]);
	if (!input.value.trim()) for (const tag of suggestions.value) visible.add(tag);
	return topics.value.filter(tag => !visible.has(tag));
});
const size = props.step ? 3 : 4;
const { people, busy, error, recommend } = useCreatorSuggestions(() => props.step === 'topics' || loading.value ? null : topics.value, false, props.step === 'people');
const page = ref(0);
const currentPeople = computed(() => people.value.slice(page.value * size, (page.value + 1) * size));
watch(people, list => { if (page.value * size >= list.length) page.value = 0; });

if (props.step === 'topics') {
	misskeyApi('hashtags/discover', { limit: 12 }).then(items => {
		trends.value = topicNames(items.map(item => item.tag));
	}).catch(() => { /* The category choices remain available. */ });
} else if (!props.step) {
	misskeyApiGet('hashtags/trend').then(items => {
		trends.value = topicNames(items.map(item => item.tag)).slice(0, 6);
	}).catch(() => { /* The starter topics are available offline. */ });
}

if (props.step === 'topics') {
	watch(() => preferred.value.join(','), (_, __, onCleanup) => {
		const ids = preferred.value;
		const controller = new AbortController();
		onCleanup(() => controller.abort());
		const missing = onboarding.filter(row => (!ids.length || ids.includes(row.id)) && !row.works?.length && !catalogue.value[row.id]);
		for (const row of missing) {
			misskeyApi('works/search', { category: row.id, limit: 8 }, undefined, controller.signal).then(items => {
				if (!controller.signal.aborted) catalogue.value[row.id] = items;
			}).catch(() => { /* The category and topic choices remain available. */ });
		}
	}, { immediate: true });
	// Supplement the curated catalog with active public events.
	misskeyApi('announcements', { communityEvents: true, isActive: true, limit: 50 }).then(items => {
		events.value = topicNames(items.filter(item => !item.forYou &&
			seasonCategories.some(kind => kind.key !== 'art' && item.title.startsWith(kind.prefix)))
			.map(item => eventTopic(item.text, item.eventTarget))).filter(tag => !categories.includes(tag));
	}).catch(() => { /* Fall back to other community topics. */ });
}

</script>

<style lang="scss" module>
.panel {
	padding: 16px;

	small {
		line-height: 1.6;
		color: var(--MI_THEME-muted);
		font-size: .93rem;
	}

	strong i {
		color: var(--MI_THEME-accent);
	}
}

.tags {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;

	button {
		min-height: 44px;
		border-radius: 22px;
		padding: 10px 12px;
		background: var(--MI_THEME-buttonBg);
		font-size: .92em;
		max-width: 100%;

		&[aria-pressed=true] {
			background: var(--MI_THEME-accentedBg);
			color: var(--MI_THEME-accent);
			box-shadow: inset 0 0 0 1px var(--MI_THEME-accent);
		}
	}
}

.row {
	display: flex;
	align-items: center;
	gap: 12px;
	justify-content: space-between;
	min-height: 36px;

	& + .row {
		border-top: 1px solid var(--MI_THEME-divider);
		padding-top: 10px;
	}
}

.wizard {
	padding: 0;
	border-radius: 0;
	overflow: visible;
	box-shadow: none;

	small {
		display: block;
		text-align: center;
		line-height: 1.8;
		padding-block: var(--MI-authHintGap);
	}

	.tags {
		padding-block: 8px;
		gap: 9px;

		button {
			background: var(--MI_THEME-bg);
			font-size: 1rem;
			font-weight: 500;
			line-height: 1.55;
			min-height: 38px;
			padding: 8px 12px;

			&[aria-pressed=true] {
				background: var(--MI_THEME-accentedBg);
				box-shadow: inset 0 0 0 1px var(--MI_THEME-accent);
			}

			@media (max-width: 600px) {
				padding: 8px 10px;
				min-height: 36px;
				font-size: .93rem;
			}
		}
	}
}

.wizard .categories {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));

	button {
		min-height: 44px;
		padding-inline: 2px;
	}
}

@media (max-width: 359px) {
	.wizard .categories {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}

.failedTag {
	display: block;
	max-width: min(58vw, 310px);
	font-weight: 600;
}

.panel button[aria-busy=true] {
	cursor: progress;
	outline: 1px dashed var(--MI_THEME-accent);
	outline-offset: -1px;
}

.retry {
	min-height: 40px;
	padding-inline: 6px;
}

.picker > strong {
	display: block;
	line-height: 30px;
	margin-top: 7px;
}

.people {
	position: relative;
}

.works {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));
	gap: 10px;
	button {
		position: relative;
		min-width: 0;
		align-self: start;
		font-size: .9em;
		line-height: 1.4;
		span {
			display: -webkit-box;
			-webkit-line-clamp: 2;
			-webkit-box-orient: vertical;
			overflow: hidden;
			margin-top: 5px;
			overflow-wrap: anywhere;
			text-wrap: balance;
		}
		&[aria-pressed=true] {
			color: var(--MI_THEME-accent);
			font-weight: bold;
			> img { outline: 2px solid var(--MI_THEME-accent); }
		}
		i {
			position: absolute;
			top: 4px;
			right: 4px;
			padding: 3px;
			border-radius: 50%;
			background: var(--MI_THEME-accent);
			color: var(--MI_THEME-fgOnAccent);
		}
	}
}

.works img {
	display: block;
	width: 100%;
	aspect-ratio: .704;
	object-fit: cover;
	border-radius: 9px;
}

.works.textOnly {
	grid-template-columns: repeat(2, minmax(0, 1fr));
	button.noCover {
		aspect-ratio: auto;
		min-height: 46px;
		font-size: 1em;
		padding-inline: 20px;
		span { margin: 0; }
		i { top: 50%; transform: translateY(-50%); }
	}
}

.works button.noCover {
	display: grid;
	place-items: center;
	aspect-ratio: .704;
	background: var(--MI_THEME-bg);
	padding: 6px;
	border-radius: 9px;
	&[aria-pressed=true] { outline: 2px solid var(--MI_THEME-accent); }
}

.selected, .first {
	margin-top: 10px;
	border-top: 1px solid var(--MI_THEME-divider);
	padding-top: 10px;
}

.selected {
	display: flex;
	align-items: center;
	small { flex: none; }
	gap: 8px;
	overflow-x: auto;
	button {
		flex: none;
		max-width: 100%;
		color: var(--MI_THEME-accent);
		min-height: 40px;
	}
}

.first .tags {
	justify-content: center;
	padding-bottom: 0;
	button.write {
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
	}
}
</style>
