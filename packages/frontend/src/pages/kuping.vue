<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XFrame :current="$i && !featured ? 'discover' : undefined" :searchOpen="searchOpen" @search="toggleSearch">
	<template #tools>
		<button v-if="$i?.canPublishSubtitles" class="_button" :class="$style.subtitleManager" :title="i18n.ts._subtitles.manage" :aria-label="i18n.ts._subtitles.manage" @click="router.push('/works/subtitles/manage')"><i class="ti ti-badge-cc" aria-hidden="true"></i></button>
		<button v-if="!mobile" class="_button" :aria-label="searchOpen ? i18n.ts.close : i18n.ts._communityGuide.findWork" :aria-expanded="searchOpen" @click="toggleSearch"><i class="ti" :class="searchOpen ? 'ti-x' : 'ti-search'" aria-hidden="true"></i></button>
	</template>
	<template #header>
		<div v-if="featured || !$i" :class="[feed.bar, $style.header]">
			<button v-if="featured || query || category" type="button" class="_button" :aria-label="i18n.ts.goBack" @click="back"><i class="ti ti-arrow-left" aria-hidden="true"></i></button>
			<i v-else class="ti ti-star" aria-hidden="true"></i>
			<strong>{{ featured ? kp.featured : kp.name }}</strong>
			<div :class="$style.tools">
				<MkA v-if="$i && !rail" to="/works/calendar" :aria-label="kp.calendarTitle"><i class="ti ti-calendar-event" aria-hidden="true"></i></MkA>
				<MkA v-if="$i && !rail" to="/works/library" :aria-label="kp.library"><i class="ti ti-books" aria-hidden="true"></i></MkA>
				<button class="_button" :aria-label="searchOpen ? i18n.ts.close : i18n.ts.search" :aria-expanded="searchOpen" @click="toggleSearch"><i class="ti" :class="searchOpen ? 'ti-x' : 'ti-search'" aria-hidden="true"></i></button>
			</div>
		</div>
		<div v-if="searchOpen" :class="$style.search">
			<input ref="input" v-model="text" type="search" maxlength="120" :aria-label="kp.search" :placeholder="kp.search" @keydown.esc="closeSearch" @keydown.enter="finishSearch"/>
		</div>
	</template>
	<div ref="rootEl" :class="feed.feed">
		<div v-if="categories.length" role="group" :aria-label="kp.all" :class="[feed.tabs, $style.categories]">
			<button class="_button" :aria-pressed="!category" @click="category = ''">{{ i18n.ts.all }}</button>
			<button v-for="row in categories" :key="row.id" class="_button" :title="counts.has(row.id) ? row.name + ' · ' + counts.get(row.id) : row.name" :aria-pressed="category === row.id" @click="category = row.id">{{ row.name }}</button>
		</div>
		<XWorkAlerts v-if="$i && !featured && !category && !searchTerm"/>
		<section v-if="$i && !featured && !category && !searchTerm && recentShelf.length" class="_panel" :class="$style.resume" :aria-label="kp.library">
			<strong :class="$style.shelfLink"><i class="ti ti-books" aria-hidden="true"></i> {{ kp.library }} · {{ kp.journalRecent }}</strong>
			<div v-for="item in recentShelf" :key="item.id">
				<MkA :to="'/works/' + item.id">{{ item.title }}</MkA>
				<MkWorkInterest :work="item"/>
				<MkA v-if="item.hasSubtitles && catalogueCategory(item.category, item.parent) !== 'game'" :to="'/works/' + item.id + '?section=subtitles'" :aria-label="item.title + ' · ' + i18n.ts._subtitles.title"><i class="ti ti-badge-cc" aria-hidden="true"></i> {{ i18n.ts._subtitles.title }}</MkA>
				<MkA :to="'/works/' + item.id + '?section=discussion'" :aria-label="editionTitle(item) + ' · ' + kp.discussion"><i class="ti ti-messages" aria-hidden="true"></i> {{ kp.discussion }}</MkA>
			</div>
		</section>
		<section v-if="spotlight.length" class="_panel" :class="$style.section">
			<div :class="$style.heading">
				<h2><i class="ti" :class="isHot ? 'ti-flame' : 'ti-calendar-heart'" aria-hidden="true"></i> {{ isHot ? kp.hotWeek : kp.dailyShelf }}</h2>
				<MkA :to="isHot ? hotPath : rankingPath" class="_link">{{ isHot ? kp.hotRank : kp.ranking }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
			</div>
			<div :class="[$style.grid, $style.hot, { [$style.shortShelf]: spotlight.length < 3 }]" :style="{ '--tiles': spotlight.length }">
				<div v-for="(work, index) in spotlight" :key="work.id" :data-scroll-anchor="'hot-' + work.id" :class="$style.pick">
					<MkA :to="'/works/' + work.id" :class="$style.tile">
						<XCover :work="work"/>
						<span v-if="isHot" :class="$style.rank">{{ index + 1 }}</span>
						<strong :class="$style.pickTitle" :title="work.title">{{ work.title }}</strong>
						<small><b v-if="work.count >= minimumRatings" :title="fmt.voters({ n: work.count })">★ {{ work.average.toFixed(1) }}</b> {{ catalogueName(work.category, work.categoryName, work.parent) }}<span v-if="spotlight.length >= 3 && seasonLabel(work)"> · {{ seasonLabel(work) }}</span><span v-if="work.year"> · {{ work.year }}</span></small>
						<small v-if="spotlight.length < 3 && work.count">{{ fmt.voters({ n: work.count }) }}</small>
						<p v-if="spotlight.length < 3 && (mediaLine(work.mediaInfo, work.title) || work.description)">{{ mediaLine(work.mediaInfo, work.title) || work.description }}</p>
					</MkA>
					<MkWorkInterest :work="work"/>
				</div>
			</div>
			<div :class="$style.shelfFoot">
				<details v-if="isHot" :class="$style.rule"><summary>{{ kp.rankRules }}</summary>{{ kp.hotRule }}</details>
				<small v-else :class="$style.rule">{{ $i ? kp.privateShelf : kp.dailyRule }}</small>
				<button class="_button _link" @click="jumpToCatalogue">{{ kp.all }} <i class="ti ti-arrow-down" aria-hidden="true"></i></button>
			</div>
		</section>
		<XRecommendations v-if="$i && !featured && !category && !searchTerm" :hotIds="shelfIds"/>
		<section v-if="fresh.length" class="_panel" :class="$style.section">
			<div :class="$style.heading">
				<h2><i class="ti ti-new-section" aria-hidden="true"></i> {{ kp.freshShelf }}</h2>
				<small class="_nowrap" :class="$style.rule">{{ kp.freshRule }}</small>
			</div>
			<div :class="$style.fresh">
				<div v-for="work in fresh" :key="work.id" :data-scroll-anchor="'fresh-' + work.id" :class="$style.release">
					<MkA :to="'/works/' + work.id">
						<XCover :work="work"/>
						<div>
							<strong class="_nowrap" :title="work.title">{{ work.title }}</strong>
							<small>{{ catalogueName(work.category, work.categoryName, work.parent) }} · <time :datetime="work.releaseDate" :title="work.releaseDate">{{ work.releaseDate }}</time></small>
							<p v-if="fresh.length < 3 && (mediaLine(work.mediaInfo, work.title) || work.description)">{{ mediaLine(work.mediaInfo, work.title) || work.description }}</p>
						</div>
					</MkA>
					<MkWorkInterest v-if="$i" :work="work"/>
				</div>
			</div>
		</section>
		<section v-if="season.length" :data-scroll-anchor="'season-' + season[0].id" :class="$style.hero">
			<svg viewBox="0 0 720 200" :class="$style.land" preserveAspectRatio="none" aria-hidden="true">
				<path d="M0 156L85 134 135 147 232 123 257 128 322 97 346 110 401 71 472 118 604 91 720 105V200H0" fill="currentColor" opacity=".32"/>
				<path d="M354 105L401 71 452 105 410 92 404 97 391 90 379 100 372 97Z" fill="var(--MI_THEME-panel)"/>
				<path d="M0 157Q180 188 280 140T520 119L720 82V200H0" fill="currentColor" opacity=".32"/>
				<path v-for="n in 29" :key="n" :transform="`translate(${200+n*18} ${174-16*Math.cos(n/3)}) scale(${0.4+((n*7)%11)/14})`" d="M-3 1h6v-6h12l-8-15h5L4-34h4L0-53l-8 19h4l-8 14h5L-15-5h12z" fill="currentColor" opacity=".62"/>
				<path d="M0 188Q120 167 250 183T600 165L720 157V200H0" fill="var(--MI_THEME-panel)"/>
			</svg>
			<h2><i class="ti ti-stars" aria-hidden="true"></i> {{ kp.featured }}</h2>
			<small>{{ kp.seasonRule }}</small>
			<MkA v-for="work in season" :key="work.id" :to="'/works/' + work.id" :class="$style.seasonLink">
				<strong class="_nowrap">{{ [work.title, seasonLabel(work)].filter(Boolean).join(' · ') }}</strong><i class="ti ti-chevron-right" aria-hidden="true"></i>
			</MkA>
			<div v-if="seasonCovers.length" :class="$style.stack">
				<MkA v-for="work in seasonCovers" :key="work.id" :to="'/works/' + work.id" :aria-label="work.title" tabindex="-1">
					<XCover :work="work" @unavailable="failedCovers.add(work.cover)"/>
				</MkA>
			</div>
			<MkA v-if="!category && picks.length" to="/works?featured=1" class="_link" :class="$style.editorial">
				{{ kp.allPicks }} <i class="ti ti-chevron-right" aria-hidden="true"></i>
			</MkA>
		</section>
		<MkA v-else-if="!featured && !category && !searchTerm && picks.length" to="/works?featured=1" class="_link" :class="$style.editorial">
			{{ kp.allPicks }} <i class="ti ti-chevron-right" aria-hidden="true"></i>
		</MkA>
		<section v-if="discovery?.reviews.length || discoveryError" class="_panel" :class="$style.section">
			<template v-if="discovery?.reviews.length">
				<h2><i class="ti ti-message-circle" aria-hidden="true"></i> {{ kp.reviews }}</h2>
				<div :class="$style.reviews">
					<div v-for="item in discovery.reviews" :key="item.work.id + item.user.id" :data-scroll-anchor="item.work.id + item.user.id" :class="$style.review">
						<MkAvatar :user="item.user" :class="$style.avatar"/>
						<div>
							<div :class="$style.author">
								<MkUserName :user="item.user" class="_nowrap"/>
								<b v-if="item.score">★ {{ item.score.toFixed(1) }}</b>
								<small><MkTime :time="item.updatedAt"/></small>
							</div>
							<MkA :to="'/works/' + item.work.id + '?review=' + item.reviewId">
								<p v-if="item.spoiler"><i class="ti ti-eye-off" aria-hidden="true"></i> {{ kp.spoiler }} · {{ kp.readReview }}</p>
								<p v-else>{{ item.review }}</p>
								<div :class="$style.reviewWork">
									<XCover :work="item.work"/>
									<strong class="_nowrap">{{ item.work.title }}</strong>
									<i class="ti ti-chevron-right" aria-hidden="true"></i>
								</div>
							</MkA>
						</div>
					</div>
				</div>
			</template>
			<MkError v-if="discoveryError" @retry="discover"/>
		</section>
		<div v-if="$i && !rail && !featured && !category && !searchTerm" :class="$style.links">
			<MkA to="/works/peers" class="_panel" :class="$style.peers">
				<i class="ti ti-user-heart" aria-hidden="true"></i>
				<div><strong>{{ kp.peersTitle }}</strong><small>{{ kp.peersLead }}</small></div>
				<i class="ti ti-chevron-right" aria-hidden="true"></i>
			</MkA>
		</div>
		<XEssays v-if="!featured && !category && !searchTerm"/>
		<section ref="catalogue" tabindex="-1" class="_panel" :class="[$style.section, $style.catalogue]">
			<div :class="$style.heading">
				<h2 v-if="searchTerm" aria-live="polite"><i class="ti ti-list-search" aria-hidden="true"></i> {{ i18n.ts._communitySearch.results }} <small v-if="works.length && !more">{{ works.length }}</small></h2>
				<h2 v-else><i class="ti ti-layout-grid" aria-hidden="true"></i> {{ featured ? kp.featured : selectedName || kp.all }} <small v-if="category && !featured && counts.has(category)">{{ counts.get(category) }}</small></h2>
				<MkA v-if="tileRanks.size" :to="hotPath" class="_link">{{ kp.hotWeek }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
				<MkA v-else-if="!searchTerm && !spotlight.length" :to="rankingPath" class="_link">{{ kp.ranking }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
			</div>
			<div v-if="featured && works.length" :class="$style.selections">
				<MkA v-for="work in works" :key="work.id" :data-scroll-anchor="work.id" :to="'/works/' + work.id">
					<XCover :work="work"/>
					<div>
						<strong>{{ work.title }}</strong>
						<small><b v-if="work.count >= minimumRatings">★ {{ work.average.toFixed(1) }}</b> {{ [catalogueName(work.category, work.categoryName, work.parent), work.year || '', mediaLine(work.mediaInfo, work.title), work.aliases].filter(Boolean).join(' · ') }}</small>
						<p v-if="work.description">{{ work.description }}</p>
						<span class="_link">{{ hub.work }} <i class="ti ti-chevron-right" aria-hidden="true"></i></span>
					</div>
				</MkA>
			</div>
			<div v-else-if="works.length" :class="searchTerm ? $style.matches : $style.grid">
				<div v-for="work in catalogueTiles" :key="work.id" :data-scroll-anchor="work.id" :class="$style.pick">
					<MkA :to="'/works/' + work.id" :class="$style.tile">
						<XCover :work="work"/>
						<span v-if="tileRanks.has(work.id)" :class="$style.rank">{{ tileRanks.get(work.id) }}</span>
						<span :class="$style.tileText">
							<strong :title="work.title">{{ work.title }}</strong>
							<small v-if="searchTerm || !selectedName || work.count >= minimumRatings || work.year">
								<b v-if="work.count >= minimumRatings" :title="fmt.voters({ n: work.count })">★ {{ work.average.toFixed(1) }}</b>
								{{ [(!selectedName || searchTerm) && catalogueName(work.category, work.categoryName, work.parent), work.year].filter(Boolean).join(' · ') }}
							</small>
							<small v-if="mediaLine(work.mediaInfo, work.title)" class="_nowrap" :title="mediaLine(work.mediaInfo, work.title)">{{ mediaLine(work.mediaInfo, work.title) }}</small>
							<small v-if="searchTerm && work.aliases && work.aliases !== work.title" class="_nowrap" :title="work.aliases">{{ work.aliases }}</small>
							<small v-if="work.episodes && isSeries(work.category, work.parent)" class="_link">{{ fmt.available({ n: work.episodes }) }}</small>
						</span>
					</MkA>
					<div v-if="searchTerm" :class="$style.matchActions">
						<MkWorkInterest :work="work"/>
						<MkA :to="'/works/' + work.id + '?section=discussion'" class="_link" :aria-label="editionTitle(work) + ' · ' + kp.discussion">{{ kp.discussion }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
					</div>
					<MkWorkInterest v-else :work="work"/>
				</div>
			</div>
			<MkLoading v-if="loading"/>
			<MkError v-else-if="failed" @retry="load(works.length > 0)"/>
			<MkResult v-else-if="!works.length" type="empty" emptyIcon="ti-search" :text="text || category || featured ? kp.noMatch : kp.empty">
				<p v-if="searchTerm">{{ searchHint }}</p>
				<button v-if="searchTerm && category" type="button" class="_textButton" @click="category = ''">{{ i18n.ts._communitySearch.moreScope }}</button>
				<button v-else-if="searchTerm" type="button" class="_textButton" @click="text = ''; input?.focus()">{{ i18n.ts._communitySearch.clearInput }}</button>
				<button v-else-if="category" type="button" class="_textButton" @click="category = ''">{{ kp.all }}</button>
				<MkA v-else-if="featured" class="_link" to="/works">{{ kp.explore }}</MkA>
				<MkA v-else class="_link" to="/explore#topics">{{ i18n.ts._community.findTopics }}</MkA>
			</MkResult>
			<MkButton v-else-if="more" rounded full @click="load(true)">{{ i18n.ts.more }}</MkButton>
		</section>
		<XLookup v-if="$i && searchTerm && !featured && !loading && !failed && !more" :key="JSON.stringify([text, category])" :query="searchTerm" :missing="!works.length" :category="category" @imported="load()"/>
	</div>
</XFrame>
</template>

<script lang="ts" setup>
import { editionTitle, mediaLine, seasonLabel } from './kuping-media.js';
import XEssays from './kuping-essays.vue';
import XWorkAlerts from '@/pages/kuping-alerts.vue';
import { catalogueCategory, catalogueName, catalogueCategories } from '@/utility/interest-directory.js';
import { computed, inject, nextTick, onActivated, onDeactivated, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import { useReadingPosition } from '@/composables/use-reading-position.js';
import { changedWorkScore } from '@/composables/work-score.js';
import { mainRouter, useRouter } from '@/router.js';
import { instance } from '@/instance.js';
import { definePage } from '@/page.js';
import { minimumRatings } from '@/utility/work-rating-display.js';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { recentShelf, useRecentInterests } from '@/composables/use-work-interest.js';
import MkWorkInterest from '@/components/MkWorkInterest.vue';
import MkButton from '@/components/MkButton.vue';
import { $i } from '@/i.js';
import XRecommendations from './kuping-recommendations.vue';
import { lang } from '@@/js/config.js';
import XLookup from './kuping-lookup.vue';
import XCover from './kuping-cover.vue';
import XFrame from './kuping-frame.vue';
import feed from './community-feed.module.scss';

const props = defineProps<{ query?: string; featured?: string; initialCategory?: string }>();
const searchHint = lang === 'zh-CN' ? '可加上季度、分篇或年份，如「进击的巨人 S3」'
	: lang === 'zh-TW' ? '可加上季度、分篇或年份，如「進擊的巨人 S3」'
		: lang === 'ja-JP' ? 'シーズン、パート、公開年を追加できます（例：進撃の巨人 S3）'
			: 'Try a season, part or year, e.g. Attack on Titan S3';
const kp = i18n.ts._kuping;
useRecentInterests(() => !!$i);
const hub = i18n.ts._communityWorks;
const fmt = i18n.tsx._kuping;
const router = useRouter();
const rail = inject('kupingRail', ref(false));
const mobile = inject('communityMobileLayout', ref(false));

function back() {
	if (router === mainRouter && window.history.state?.fromApp) window.history.back();
	else router.replace('/works');
}

const counts = shallowRef(new Map<string, number>());

function isSeries(id: string, parent?: string) {
	const kind = catalogueCategory(id, parent);
	return kind === 'anime' || kind === 'tv';
}

const categories = computed(() => catalogueCategories(instance.interestCategories ?? []));

function selectedCategory(id?: string) {
	return categories.value.find(row => row.id === id)?.id ?? '';
}

const category = ref(selectedCategory(props.initialCategory));
const selectedName = computed(() => categories.value.find(row => row.id === category.value)?.name);
const rankingPath = computed(() => '/works/ranking' + (category.value ? '?category=' + encodeURIComponent(category.value) : ''));
const hotPath = computed(() => rankingPath.value + (category.value ? '&' : '?') + 'board=hot');
const text = ref(props.query?.slice(0, 120) ?? '');
const searchTerm = computed(() => text.value.trim());
const input = ref<HTMLInputElement>();
const searchOpen = ref(Boolean(text.value));
const catalogue = useTemplateRef('catalogue');

function jumpToCatalogue() {
	catalogue.value?.focus({ preventScroll: true });
	catalogue.value?.scrollIntoView({ block: 'start' });
}

const pageSize = 20;
const works = shallowRef<entities.WorksSearchResponse>([]);
const picks = shallowRef<entities.WorksSearchResponse>([]);
const loading = ref(true);
const failed = ref(false);
const more = ref(false);
let request: AbortController | undefined;
let nextOffset = 0;

const discovery = shallowRef<entities.WorksDiscoverResponse>();
const isHot = computed(() => Boolean(discovery.value?.hot.length));
const highlights = computed(() => discovery.value?.hot.length ? discovery.value.hot : discovery.value?.daily ?? []);
// Keep the ranked positions on the tiles when the entire chart fits in a small catalogue.
const tileRanks = computed(() => {
	const ranks = new Map<string, number>();
	if (!category.value || !isHot.value || more.value || failed.value || works.value.length > 6) return ranks;
	const ids = new Set(works.value.map(item => item.id));
	if (highlights.value.every(item => ids.has(item.id))) {
		highlights.value.forEach((item, index) => ranks.set(item.id, index + 1));
	}
	return ranks;
});
const catalogueTiles = computed(() => {
	const ranks = tileRanks.value;
	if (!ranks.size) return works.value;
	const unranked = ranks.size + 1;
	return [...works.value].sort((a, b) => (ranks.get(a.id) ?? unranked) - (ranks.get(b.id) ?? unranked));
});
const fresh = computed(() => {
	const recent = !category.value && !props.featured && !searchTerm.value ? recentShelf.value : [];
	const shown = new Set([...recent, ...spotlight.value].map(item => item.id));
	return (discovery.value?.fresh ?? []).filter(work => !shown.has(work.id));
});
const season = computed(() => {
	const rows = discovery.value?.season ?? [];
	const recent = category.value ? [] : recentShelf.value;
	const shown = new Set([...recent, ...spotlight.value, ...fresh.value].map(work => work.id));
	return rows.filter(work => !shown.has(work.id));
});
const failedCovers = ref(new Set<string>());
const seasonCovers = computed(() => season.value.filter(work => work.cover && !failedCovers.value.has(work.cover)));
const shelfIds = computed(() => [...recentShelf.value, ...highlights.value, ...discovery.value?.season ?? [], ...discovery.value?.fresh ?? []].map(work => work.id));
const spotlight = computed(() => {
	if (tileRanks.value.size || (category.value && loading.value && !works.value.length)) return [];
	if (isHot.value || !highlights.value.length) return highlights.value;
	if (!category.value) {
		const recent = new Set(recentShelf.value.map(item => item.id));
		return highlights.value.filter(work => !recent.has(work.id));
	}
	if (failed.value) return highlights.value;
	const covered = new Set([...highlights.value, ...discovery.value?.season ?? [], ...discovery.value?.fresh ?? []].map(work => work.id));
	if (!more.value && covered.size === works.value.length && works.value.every(work => covered.has(work.id))) return [];
	return highlights.value;
});
const discoveryError = ref(false);
let discoveryRequest: AbortController | undefined;

async function discover() {
	discoveryRequest?.abort();
	discoveryError.value = false;
	if (props.featured || searchTerm.value) return;
	const current = discoveryRequest = new AbortController();
	const timeout = window.setTimeout(() => current.abort(), 15000);
	try {
		const data = await misskeyApi('works/discover', { category: category.value || undefined }, undefined, current.signal);
		if (!current.signal.aborted) {
			discovery.value = data;
			counts.value = new Map((data.categories ?? []).map(row => [row.id, row.count]));
		}
	} catch {
		// Keep the visible shelves on a failed return refresh. Changing
		// the search or category already clears them before loading.
		if (current === discoveryRequest) discoveryError.value = true;
	} finally {
		window.clearTimeout(timeout);
		if (current === discoveryRequest) discoveryRequest = undefined;
	}
}

useReadingPosition(useTemplateRef('rootEl'), () => {
	// The URL follows the debounced input. Never bind a new list to the
	// previous query's history entry during that interval.
	if (text.value !== (props.query ?? '') || category.value !== (props.initialCategory ?? '')) return;
	return JSON.stringify([text.value, category.value, props.featured]);
}, () => {
	return more.value && !loading.value && !failed.value ? load(true) : undefined;
});

watch(changedWorkScore, score => {
	if (!score) return;
	works.value = works.value.map(work => work.id === score.id ? { ...work, ...score } : work);
	if (discovery.value) {
		discovery.value = { ...discovery.value, reviews: discovery.value.reviews.filter(item => item.work.id !== score.id || item.user.id !== $i?.id) };
	}
});

let returning = false;
onDeactivated(() => returning = true);
onActivated(() => {
	if (!returning) return;
	returning = false;
	if (!discoveryRequest) void discover();
});

function finishSearch(event: KeyboardEvent) {
	if (mobile.value && !event.isComposing && event.keyCode !== 229) input.value?.blur();
}

function closeSearch(event: KeyboardEvent) {
	if (!event.isComposing && event.keyCode !== 229 && searchOpen.value) void toggleSearch();
}

async function toggleSearch() {
	searchOpen.value = !searchOpen.value;
	if (!searchOpen.value) text.value = '';
	await nextTick();
	input.value?.focus();
}

async function load(append = false) {
	if (append && loading.value) return;
	request?.abort();
	const current = new AbortController();
	request = current;
	const timeout = window.setTimeout(() => current.abort(), 15000);
	const signal = current.signal;
	loading.value = true;
	failed.value = false;
	try {
		const query = searchTerm.value;
		const offset = append ? nextOffset : 0;
		const rows = await misskeyApi('works/search', {
			query, category: category.value || undefined, featured: props.featured ? true : undefined,
			limit: pageSize + 1, offset,
		}, undefined, signal);
		if (current.signal.aborted) return;
		more.value = rows.length > pageSize;
		// New catalogue entries can shift an offset page. Consume the raw
		// rows even when a work was already shown, excluding the lookahead.
		const page = rows.slice(0, pageSize);
		nextOffset = offset + page.length;
		const merged = new Map((append ? works.value : []).map(work => [work.id, work]));
		for (const work of page) {
			if (!merged.has(work.id)) merged.set(work.id, work);
		}
		works.value = [...merged.values()];
		if (!append && !category.value && !query && !props.featured) {
			picks.value = rows.filter(work => work.featured).slice(0, 3);
			if (more.value && !picks.value.length) {
				const selected = await misskeyApi('works/search', { featured: true, limit: 1 }, undefined, signal).catch(() => null);
				if (selected && !current.signal.aborted) picks.value = selected;
			}
		}
	} catch {
		if (request === current) failed.value = true;
	} finally {
		window.clearTimeout(timeout);
		if (request === current) loading.value = false;
	}
}

watch(() => props.initialCategory, value => category.value = selectedCategory(value));
watch(() => props.query, q => {
	const next = q?.slice(0, 120) ?? '';
	// Clearing the input also updates the URL. Keep the field available for the next query.
	if (text.value === next) return;
	text.value = next;
	searchOpen.value = !!text.value;
});
watch([text, category, () => props.featured], (_, old, onCleanup) => {
	request?.abort();
	request = undefined;
	discoveryRequest?.abort();
	discoveryRequest = undefined;
	discoveryError.value = false;
	discovery.value = undefined;
	nextOffset = 0;
	more.value = false;
	failed.value = false;
	works.value = [];
	picks.value = [];
	loading.value = true;
	const timer = window.setTimeout(() => {
		if (router.currentRoute.value.path === '/works' &&
			(text.value !== (props.query ?? '') || category.value !== (props.initialCategory ?? ''))) {
			router.replace('/works', { query: {
				...(text.value ? { q: text.value } : {}),
				...(category.value ? { category: category.value } : {}),
				...(props.featured ? { featured: props.featured } : {}),
			} });
		}
		void discover();
		load();
	}, text.value && old.length ? 240 : 0);
	onCleanup(() => window.clearTimeout(timer));
}, { immediate: true });
onUnmounted(() => {
	discoveryRequest?.abort();
	discoveryRequest = undefined;
	request?.abort();
	request = undefined;
});

definePage(() => ({ title: kp.name, icon: 'ti ti-star' }));
</script>

<style lang="scss" module>
.resume {
	container: recentShelf / inline-size;
	padding: 6px 16px;
	> div, a { display: flex; align-items: center; gap: 5px; }
	> div { gap: 12px; @media (max-width: 480px) { gap: 6px; button { font-size: 12px; flex: none; } } }
	a { min-height: var(--MI-touchTarget); font-size: .93rem; color: var(--MI_THEME-accent); flex: none; }
	.shelfLink { display: flex; align-items: center; gap: 6px; min-height: 40px; color: var(--MI_THEME-fg); font-size: var(--MI-sectionTitle); }
	> div > a:first-child { display: block; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: var(--MI-touchTarget); color: var(--MI_THEME-fg); font-size: 1rem; }
	@container recentShelf (max-width: 16rem) {
		> div {
			flex-wrap: wrap;
			column-gap: 12px;
			row-gap: 0;
			> a:first-child { flex-basis: 100%; white-space: normal; line-height: 1.45; align-content: center; overflow-wrap: anywhere; }
		}
	}
}
.subtitleManager.subtitleManager { left: 0; right: auto; }
.links, .reviews {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 290px), 1fr));
	gap: 18px;
}
.catalogue { scroll-margin-top: calc(var(--MI-stickyTop, 0px) + 12px); }
.shelfFoot {
	summary { cursor: pointer; line-height: var(--MI-touchTarget); }
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	button { flex: none; font-size: .93rem; min-height: var(--MI-touchTarget); }
}
@media (min-width: 601px) {
	.grid.hot { grid-template-columns: repeat(var(--tiles), minmax(0, 1fr)); }
}

.peers {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 14px 18px;
	> i { color: var(--MI_THEME-accent); }
	> i:first-child { font-size: 21px; border-radius: 50%; background: var(--MI_THEME-accentedBg); padding: 10px; }
	> div { flex: 1; }
	small { display: block; margin-top: 4px; opacity: .8; }
}
.heading, .author {
	display: flex;
	align-items: center;
	gap: 8px;
	font-size: 14px;
	> :first-child { margin-right: auto; }
	small, b { flex: none; }
}
.rule, .author small { color: var(--MI_THEME-muted); font-size: var(--MI-captionSize); line-height: 1.5; }
.section b { color: color-mix(in srgb, var(--MI_THEME-fg) 42%, var(--MI_THEME-warn)); margin-right: 3px; }
.review {
	display: grid;
	grid-template-columns: 38px minmax(0, 1fr);
	min-width: 0;
	gap: 10px;
	overflow-wrap: anywhere;
	@media (max-width: 600px) { & + & { padding-top: 13px; border-top: 1px solid var(--MI_THEME-divider); } }
	span { font-size: 13px; }
	p {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-size: 14px;
		line-height: 1.55;
		margin: 4px 0 0;
	}
}
.reviewWork {
	display: grid;
	grid-template-columns: 32px minmax(0, 1fr) 18px;
	align-items: center;
	gap: 10px;
	margin-top: 10px;
	background: var(--MI_THEME-bg);
	padding: 8px 12px;
	border-radius: 10px;
	font-size: 14px;
	i { color: var(--MI_THEME-accent); }
}
.author { margin-bottom: 3px; }
.avatar { width: 38px; height: 38px; }
.categories.categories {
	min-height: 46px;
	button {
		flex: 1 0 auto;
		padding-inline: 6px;
		font-size: .94rem;
		&[aria-pressed=true] {
			background: var(--MI_THEME-accentedBg);
			border-radius: var(--MI-radius);
			&::after { display: none; }
		}
	}
}
.tools {
	display: flex;
	justify-content: flex-end;
	> * { display: grid; place-items: center; min-width: 0; width: 44px; height: 44px; font-size: 19px; }
}
.header.header {
	grid-template-columns: min(34%, 132px) minmax(0, 1fr) min(34%, 132px);
	> :first-child { width: 54px; }
	border-radius: 0;
	> i { justify-self: start; font-size: 20px; color: var(--MI_THEME-accent); }
}

.search {
	max-width: var(--home-width, 740px);
	margin-inline: auto;
	background: var(--MI_THEME-panel);
	border-radius: 0 0 var(--MI-radius) var(--MI-radius);
}

.search {
	padding: 4px 16px;
	box-sizing: border-box;
	border-radius: 0 0 var(--MI-radius) var(--MI-radius);
	input {
		width: 100%;
		box-sizing: border-box;
		height: 42px;
		background: var(--MI_THEME-bg);
		color: inherit;
		border: 1px solid var(--MI_THEME-divider);
		border-radius: 22px;
		padding-inline: 16px;
		font-size: 16px;
	}
}

.hero {
	position: relative;
	isolation: isolate;
	overflow: hidden;
	border-radius: var(--MI-radius);
	padding-left: 4.5%;
	min-height: 180px;
	padding-block: 12px;
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	justify-content: center;
	background: linear-gradient(125deg, var(--MI_THEME-panel), color-mix(in srgb, var(--MI_THEME-brand, var(--MI_THEME-accent)) 52%, var(--MI_THEME-panel)));
	&::before {
		content: '';
		position: absolute;
		z-index: -2;
		top: 14%;
		left: 48%;
		height: 25%;
		aspect-ratio: 1;
		border-radius: 50%;
		background: color-mix(in srgb, var(--MI_THEME-warn) 22%, var(--MI_THEME-panel));
	}
	&::after {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background: linear-gradient(90deg, var(--MI_THEME-panel), transparent 58%);
	}
	h2 { margin: 0; font-size: 1.21rem; }
	small { margin-block: 3px 6px; font-size: 12px; }
	h2, small { max-width: 50%; }
}

.hero:not(:has(.stack)) {
	h2, small, .seasonLink { width: 100%; max-width: 100%; }
}

.seasonLink {
	display: flex;
	align-items: center;
	justify-content: space-between;
	width: 48%;
	min-height: 40px;
	gap: 4px;
	font-size: .93rem;
	i { color: var(--MI_THEME-accent); }
	&:hover { color: var(--MI_THEME-accent); }
}
.editorial { align-self: end; padding: 8px 16px; font-size: 14px; }
.hero .editorial { align-self: start; padding: 9px 0; max-width: 51%; font-size: 13px; }
.stack > a { display: block; }
.stack > a:hover { z-index: 3; }
.rank {
	position: absolute;
	inset: 0 auto auto 0;
	background: var(--MI_THEME-accent);
	color: var(--MI_THEME-fgOnAccent);
	padding: 3px 8px;
	border-radius: 9px 0;
	font-weight: 700;
	font-size: 13px;
}
.release {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	align-items: center;
	gap: 8px;
	> button { max-width: 104px; }
}
.fresh {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
	gap: 14px 24px;
	p {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
		margin: 5px 0 0;
		font-size: 13px;
	}
	a {
		display: grid;
		grid-template-columns: 42px minmax(0, 1fr);
		gap: 12px;
		align-items: center;
		min-width: 0;
		&:hover strong { color: var(--MI_THEME-accent); }
	}
	strong { display: block; font-size: 15px; }
	small { display: block; margin-top: 5px; color: var(--home-muted, var(--MI_THEME-fg)); }
}
.pick {
	display: flex;
	flex-direction: column;
	min-width: 0;
	gap: 9px;
	> button { margin-top: auto; }
}
.tile:hover {
	text-decoration: none;
	strong { color: var(--MI_THEME-accent); }
}
.tile { position: relative; }
.pickTitle { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.heading > a {
	display: inline-flex;
	align-items: center;
	min-height: var(--MI-touchTarget);
	margin-block: -10px;
}
.heading:has(> small) { flex-wrap: wrap; }
.heading > small.rule { flex: 0 1 auto; white-space: normal; }

.land {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	color: var(--MI_THEME-brand, var(--MI_THEME-accent));
	z-index: -1;
}

.stack {
	position: absolute;
	right: 3%;
	top: 0;
	width: 41%;
	height: 100%;
	display: flex;
	justify-content: center;
	align-items: center;
	> * {
		position: absolute;
		width: 34%;
		max-height: 80%;
		overflow: hidden;
		border-radius: 10px;
		border: 2px solid var(--MI_THEME-panel);
		box-shadow: 0 5px 16px var(--MI_THEME-shadow);
		&:first-child:not(:only-child) { transform: translate(-80%, 2%) rotate(-13deg); }
		&:last-child:not(:only-child) { transform: translate(80%, 2%) rotate(14deg); }
		&:nth-child(2):not(:last-child) { z-index: 1; width: 39%; transform: rotate(3deg); }
	}
}

.section {
	padding: 18px;
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 14px;
	h2 { margin: 0; font-size: var(--MI-sectionTitle); }
	h2 i { color: var(--MI_THEME-accent); }
}

.selections {
	> a {
		display: grid;
		grid-template-columns: min(26%, 102px) minmax(0, 1fr);
		gap: 16px;
		align-items: center;
		overflow-wrap: anywhere;
		& + a { border-top: 1px solid var(--MI_THEME-divider); padding-top: 16px; margin-top: 16px; }
	}
	strong { font-size: 1.1rem; }
	small { display: block; margin: 5px 0 9px; }
	p { margin: 6px 0 12px; line-height: 1.7; }
}
.grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 20px 14px; }
.matchActions {
	display: flex;
	flex-direction: column;
	align-items: center;
	max-width: 7em;
	> a { display: flex; align-items: center; min-height: 44px; font-size: .92rem; }
}
.matches {
	.pick {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		column-gap: 8px;
		& + .pick { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--MI_THEME-divider); }
	}
	.tile {
		display: grid;
		grid-template-columns: clamp(52px, 18%, 76px) minmax(0, 1fr);
		align-content: center;
		gap: 2px 12px;
		align-items: center;
		strong { margin-top: 0; overflow-wrap: anywhere; }
	}
}
.tileText { display: flex; flex-direction: column; min-width: 0; gap: 4px; }
.grid .tileText strong {
	display: -webkit-box;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	overflow: hidden;
}
.tile {
	display: flex;
	flex-direction: column;
	gap: 4px;
	strong { margin-top: 5px; line-height: 1.5; overflow-wrap: anywhere; }
	small { color: var(--home-muted, var(--MI_THEME-fg)); font-size: .9rem; line-height: 1.4; overflow-wrap: anywhere; }
}

@media (max-width: 600px) {
	.hero { min-height: 136px; }
	.seasonLink { min-height: 44px; font-size: 14px; }
	.section { padding: 14px; gap: 10px; }
	.grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px 10px; }
	.grid.hot {
		grid-template-columns: none;
		grid-auto-flow: column;
		grid-auto-columns: calc((100% - 20px) / 3);
		&:has(> :nth-child(4)) {
			grid-auto-columns: calc((100% - 30px) / 3.4);
			@media (max-width: 359px) {
				grid-auto-columns: calc((100% - 20px) / 2.25);
			}
		}
		overflow-x: auto;
		scroll-snap-type: x proximity;
		scrollbar-width: thin;
		> .pick { scroll-snap-align: start; }
	}
	.hot .tile small {
		word-break: keep-all;
		b { display: inline-block; white-space: nowrap; }
	}
	.tile strong { font-size: 1rem; }
}

.hot:not(.shortShelf) .tile strong {
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	white-space: normal;
	overflow-wrap: anywhere;
	line-height: 1.35;
	min-height: 2.7em;
}

.grid.shortShelf {
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 290px), 1fr));
	grid-auto-flow: row;
	gap: 12px;
	.tile {
		display: grid;
		grid-template-columns: 80px minmax(0, 1fr);
		grid-template-rows: repeat(4, auto);
		align-content: center;
		gap: 4px 14px;
		> :first-child { grid-row: 1 / 5; align-self: center; }
		> :not(:first-child) { grid-column: 2; align-self: center; }
		.rank { inset: 0 auto auto 0; grid-column: auto; align-self: start; }
		strong { margin: 0; font-size: 16px; align-self: end; }
		p {
			margin: 0;
			display: -webkit-box;
			-webkit-line-clamp: 2;
			-webkit-box-orient: vertical;
			overflow: hidden;
			font-size: 13px;
			line-height: 1.5;
			overflow-wrap: anywhere;
		}
	}
}
</style>
