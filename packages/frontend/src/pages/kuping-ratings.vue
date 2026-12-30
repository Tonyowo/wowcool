<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<section data-scroll-anchor="work-summary" class="_panel" :class="$style.panel">
	<div :class="$style.intro">
		<XCover :work="work"/>
		<div>
			<slot name="intro"/>
			<div :class="$style.scores">
				<component :is="inlineScore ? 'button' : 'div'" v-if="score.count >= minimumRatings" :class="[$style.mean, { _button: inlineScore }]" :aria-expanded="inlineScore ? expanded : undefined" :aria-label="kp.histogram + ' · ' + caption + ' · ' + score.average.toFixed(1) + ' · ' + i18n.tsx._kuping.voters({ n: score.count })" @click="inlineScore && (expanded = !expanded)">
					<strong>{{ score.average.toFixed(1) }}</strong>
					<span :class="$style.stars" aria-hidden="true"><span :style="{ width: score.average * 10 + '%' }">★★★★★</span>★★★★★</span>
					<span :class="[$style.caption, { [$style.verdict]: score.count >= verdictMinimum }]">{{ caption }}</span>
					<small>{{ i18n.tsx._kuping.voters({ n: score.count }) }} <i v-if="inlineScore" class="ti" :class="expanded ? 'ti-chevron-up' : 'ti-chevron-right'" aria-hidden="true"></i></small>
				</component>
				<div v-else :class="$style.unrated">
					<XStars v-if="$i && !entry.score && !editing" :class="$style.quickScore" :score="0" :disabled="locked" @select="pickScore"/>
					<small>{{ caption }}<template v-if="score.count"> · {{ i18n.tsx._kuping.voters({ n: score.count }) }}</template></small>
				</div>
			</div>
		</div>
	</div>
	<template v-if="summary && !failed">
		<XDistribution v-if="inlineScore && expanded && summary.count >= minimumRatings" :ratings="summary"/>
		<button v-if="$i && summary.followingReviews" class="_button" :class="$style.friends" :disabled="busy || loading" @click="showFriends">
			<i class="ti ti-friends" aria-hidden="true"></i>
			<span>{{ i18n.tsx._kuping.friendsTotal({ n: summary.followingReviews }) }}</span>
			<span v-if="summary.followingVotes >= minimumRatings">{{ i18n.tsx._kuping.friendsMean({ n: summary.followingVotes }) }} <b>★ {{ summary.followingAverage.toFixed(1) }}</b></span>
			<i class="ti ti-chevron-right" aria-hidden="true"></i>
		</button>
	</template>
	<details :class="$style.scoreRules">
		<summary>{{ kp.ratingRules }}</summary>
		<p>{{ kp.ratingMethod }}</p>
		<p>{{ kp.ratingBands }}</p>
		<p>{{ kp.auditPublic }}</p>
		<p>{{ kp.ratingRank }} <MkA class="_link" to="/works/ranking">{{ kp.ranking }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA></p>
	</details>
	<MkLoading v-if="libraryLoading && !editing"/>
	<p v-else-if="libraryFailed" role="alert" :class="$style.hint">
		{{ kp.library }} · {{ i18n.ts.cannotLoad }}
		<button class="_textButton" :disabled="busy || libraryLoading" @click="reloadLibrary">{{ i18n.ts.retry }}</button>
	</p>
	<template v-if="editing || (!libraryLoading && !libraryFailed)">
		<div :class="$style.actions">
			<button v-for="state in quickStates" :key="state" class="_button" :disabled="locked" :aria-pressed="entry.status === state" @click="mark(state)">
				<i class="ti" :class="entry.status === state ? 'ti-check' : statusIcons[state]" aria-hidden="true"></i>{{ labels[states.indexOf(state)] }}
			</button>
			<button class="_button" :aria-label="!editing && entry.score ? kp.editScore + ' ' + entry.score.toFixed(1) : undefined" :disabled="locked" :aria-expanded="editing" @click="edit">
				<i class="ti" :class="editing ? 'ti-chevron-up' : 'ti-star'" aria-hidden="true"></i>{{ editing ? i18n.ts.close : entry.score ? entry.score.toFixed(1) : entry.review ? i18n.ts.edit : kp.rate }}
			</button>
		</div>
		<form v-if="editing" ref="editor" :class="$style.editor" @submit.prevent="submit">
			<div :class="$style.line">
				<strong>{{ entry.score ? kp.editScore : kp.myScore }}</strong>
				<small v-if="!draft.score && !entry.score">{{ kp.ratingStep }}</small>
				<button v-if="entry.score && entry.score !== draft.score" type="button" class="_button _link" :disabled="busy" @click="draft.score = entry.score"><i class="ti ti-arrow-back-up" aria-hidden="true"></i> {{ i18n.ts.restore }} {{ entry.score.toFixed(1) }}</button>
				<button v-if="draft.score" class="_button _link" type="button" :disabled="busy" @click="draft.score = 0">{{ kp.clearScore }}</button>
			</div>
			<blockquote v-if="draft.version !== entry.version && (entry.review || entry.score) && (entry.review !== draft.review || entry.score !== draft.score)">
				<template v-if="entry.score">★ {{ entry.score.toFixed(1) }}</template>
				<template v-if="entry.score && entry.review"> · </template>{{ entry.review }}
			</blockquote>
			<div :class="$style.stepper">
				<button type="button" class="_button" :disabled="busy || draft.score <= 0.5" :aria-label="kp.myScore + ' −0.5'" @click="draft.score -= 0.5"><i class="ti ti-minus" aria-hidden="true"></i></button>
				<XStars ref="scorePicker" :score="draft.score" :disabled="busy" @select="draft.score = $event"/>
				<strong aria-live="polite">{{ draft.score ? draft.score.toFixed(1) : '—' }}</strong>
				<button type="button" class="_button" :disabled="busy || draft.score >= 10" :aria-label="kp.myScore + ' +0.5'" @click="draft.score += 0.5"><i class="ti ti-plus" aria-hidden="true"></i></button>
			</div>
			<textarea ref="reviewInput" v-model="draft.review" :disabled="busy" :aria-label="kp.reviewHint" :placeholder="kp.reviewHint" rows="2"></textarea>
			<div :class="$style.line">
				<label v-if="draft.review.trim()"><input v-model="draft.spoiler" type="checkbox" :disabled="busy"/> {{ kp.spoiler }}</label>
				<button class="_button _link" type="button" :disabled="busy || !summary || failed" @click="writeEssay"><i class="ti ti-file-description" aria-hidden="true"></i> {{ kp.writeEssay }}</button>
				<small v-if="draft.review" :class="[$style.counter, { [$style.over]: length > 500 }]">{{ length }} / 500</small>
			</div>
			<small :class="$style.privacy">{{ kp.publicHint }}</small>
			<label v-if="draft.review.trim()"><input v-model="draft.showcase" type="checkbox" :disabled="busy"/> {{ kp.showcase }}</label>
			<label v-if="share || draft.score || draft.review.trim()"><input v-model="share" type="checkbox" :disabled="busy"/> {{ kp.shareNote }}</label>
			<small v-if="share">{{ kp.shareHint }}</small>
			<details v-if="entry.version" :class="$style.history" @toggle="toggleHistory">
				<summary>{{ kp.scoreHistory }}</summary>
				<small>{{ kp.historyHint }}</small>
				<MkLoading v-if="historyLoading"/>
				<MkError v-else-if="historyError" @retry="loadHistory"/>
				<small v-else-if="!history.length">{{ kp.emptyScores }}</small>
				<div v-for="event in historyError || historyLoading ? [] : history" :key="event.createdAt" :class="$style.line">
					<small v-if="event.baseline">{{ kp.scoreBaseline }}</small>
					<small v-else><MkTime :time="event.createdAt" mode="absolute"/></small>
					<b>{{ event.score ? '★ ' + event.score.toFixed(1) : kp.withdrawnScore }}</b>
				</div>
			</details>
			<div class="_buttons" :class="$style.submit">
				<MkButton v-if="entry.score || entry.review" rounded danger :disabled="locked" @click="remove">{{ kp.deleteReview }}</MkButton>
				<MkButton v-if="dirty || share" rounded :disabled="busy" @click="closeEditor">{{ i18n.ts.cancel }}</MkButton>
				<MkButton rounded primary type="submit" :disabled="!canSubmit">{{ draft.review.trim() && !entry.review ? kp.publishReview : i18n.ts.save }}</MkButton>
			</div>
		</form>
		<p v-if="stale && !libraryFailed" role="alert">
			{{ stale === 'changed' ? kp.ratingStale : i18n.ts._communityLayout.networkFailure }}
			<button class="_textButton" :disabled="busy || libraryLoading" @click="reloadLibrary">{{ i18n.ts.reload }}</button>
		</p>
	</template>
	<div v-if="$i" :class="$style.tools">
		<button v-if="!libraryLoading && !libraryFailed && entry.version && !editing" class="_textButton" :class="$style.record" :disabled="locked" @click="openJournal(workId, load)">
			<i class="ti ti-notebook" aria-hidden="true"></i> {{ kp.journal }}<template v-if="entry.status === 'paused' || entry.status === 'dropped'"> · {{ kp[entry.status] }}</template>
		</button>
		<slot name="alerts"/>
	</div>
	<slot name="description"/>
</section>
<slot/>
<div ref="thread" data-scroll-anchor="work-thread" :class="[feed.tabs, $style.thread]" role="group" :aria-label="kp.name">
	<button v-for="(label, key) in visibleSections" :key="key" class="_button" :aria-pressed="section === key" @click="selectSection(key)">{{ label }}</button>
</div>
<XSubtitles v-if="allowSubtitles && section === 'subtitles'" :key="work.id" :selectedEpisode="selectedEpisode" :workId="work.id" @ready="revealThread"/>
<XEssays v-else-if="section === 'discussion'" :work="work" discussion @ready="revealThread"/>
<div v-if="reviewsOpened" v-show="section === 'reviews'" :class="$style.reviews">
	<MkLoading v-if="loading && !summary"/>
	<MkError v-else-if="failed && !summary" @retry="loadReviews()"/>
	<XEssays v-else-if="summary" ref="essays" :work="work" :order="sort">
		<template #default="{ notes, busy: fetching, failed: error, more: hasMore, load: loadMore, footer }">
			<section v-if="summary && (!editing || summary.reviews.length || notes.length || summary.more || hasMore || failed || error || sort !== 'latest' || focus)" class="_panel" :class="$style.panel">
				<MkError v-if="failed" @retry="loadReviews(true)"/>
				<div :class="[$style.line, $style.reviewActions]">
					<button v-if="!editing" class="_button" :class="feed.pill" :disabled="locked" @click="writeReview"><i class="ti ti-edit" aria-hidden="true"></i> {{ entry.review ? kp.editReview : kp.writeShortReview }}</button>
					<button v-for="key in (summary.reviews.length || notes.length || summary.more || hasMore || sort !== 'latest' ? visibleSorts : [])" :key="key" class="_button" :class="$style.sort" :aria-pressed="sort === key" :disabled="busy || loading" @click="changeSort(key)">{{ sortLabels[key] }}</button>
				</div>
				<div v-if="sort === 'following'" :class="$style.hint">
					<small>{{ reviewsPendingOrPresent || notes.length || fetching || hasMore || error ? kp.friendsHint : kp.friendsEmpty }}</small>
					<MkA class="_link" to="/works/peers" @click.capture.exact="returnToFriends = true">{{ kp.peersTitle }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
				</div>
				<p v-else-if="!editing && !focus && !reviewsPendingOrPresent && !notes.length && !fetching && !hasMore && !error" :class="$style.noReviews" role="status">{{ kp.noReviews }}</p>
				<small v-if="sort !== 'following' && focus && !failed && !loading && !summary.reviews.some(matches)">{{ kp.reviewGone }}</small>
			</section>
			<template v-for="row in merged(notes, hasMore && !(error && !notes.length)).items" :key="row.key">
				<MkNote v-if="row.note" class="_panel" :data-scroll-anchor="row.note.id" :note="row.note" :workEssayFooter="footer" homeCard withHardMute/>
				<article v-for="item in row.review ? [row.review] : []" :ref="el => { if (matches(item)) target = el as HTMLElement | null; }" :key="item.reviewId" class="_panel" :class="[$style.panel, $style.row, { [$style.focus]: matches(item) }]">
					<MkAvatar :user="item.user" :class="$style.avatar"/>
					<div>
						<div :class="$style.line">
							<MkUserName :user="item.user" class="_nowrap"/>
							<b v-if="item.score">★ {{ item.score.toFixed(1) }}</b>
							<small><MkTime :key="item.updatedAt" :time="item.updatedAt" mode="post"/></small>
							<button v-if="$i && $i.id !== item.user.id" class="_button" :aria-label="i18n.ts.reportAbuse" @click="report(item.user, item.reviewId)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 22V4Q9 1 13 4T21 4V15Q17 18 13 15T5 15"/></svg></button>
						</div>
						<XSpoiler v-if="item.spoiler" :body="item.review"/>
						<p v-else>{{ item.review }}</p>
						<XInteractions :drafts="replies" :item="item" :workId="workId" :focused="matches(item)" :replyId="matches(item) ? replyId : undefined" @reload="loadReviews()" @report="(user, id) => report(user, item.reviewId, id)"/>
					</div>
				</article>
			</template>
			<MkButton v-if="(!error || !notes.length) && (summary.more || (hasMore && !error))" rounded :disabled="busy || fetching || loading" @click="loadNext(notes, hasMore && !error, loadMore)">{{ i18n.ts.showMore }}</MkButton>
		</template>
	</XEssays>
</div>
</template>

<script lang="ts" setup>
import { editionTitle } from './kuping-media.js';
import { computed, inject, nextTick, onMounted, onActivated, onDeactivated, onUnmounted, ref, shallowReactive, shallowRef, watch, watchEffect } from 'vue';
import type { entities } from 'misskey-js';
import { catalogueCategory } from '@/utility/interest-directory.js';
import { journalLabels } from '@/utility/work-journal.js';
import { url } from '@@/js/config.js';
import { $i } from '@/i.js';
import { minimumRatings, ratingCaption, verdictMinimum } from '@/utility/work-rating-display.js';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { mainRouter, useRouter } from '@/router.js';
import { changedWorkScore, sidebarScoreKey } from '@/composables/work-score.js';
import { rememberWorkStatus } from '@/composables/use-work-interest.js';
import { pleaseLogin } from '@/utility/please-login.js';
import * as os from '@/os.js';
import XSpoiler from './kuping-spoiler.vue';
import MkButton from '@/components/MkButton.vue';

import { openJournal } from './kuping-journal.js';
import MkNote from '@/components/MkNote.vue';
import { appendUnique, reviewFeed } from '@/utility/work-essay.js';
import XSubtitles from './kuping-subtitle-list.vue';
import XEssays from './kuping-essays.vue';
import feed from './community-feed.module.scss';
import XCover from './kuping-cover.vue';
import XStars from './kuping-stars.vue';
import XDistribution from './kuping-distribution.vue';
import XInteractions from './kuping-interactions.vue';

const kp = i18n.ts._kuping;
const router = useRouter();
const allowSubtitles = computed(() => catalogueCategory(props.work.category, props.work.parent) !== 'game');
const sections = { reviews: kp.threadTitle, discussion: kp.discussion, subtitles: i18n.ts._subtitles.title };
const visibleSections = computed(() => allowSubtitles.value ? sections : { reviews: sections.reviews, discussion: sections.discussion });
const section = ref<keyof typeof sections>('reviews');
defineExpose({ section });
const essays = ref<InstanceType<typeof XEssays>>();
const reviewInput = ref<HTMLTextAreaElement>();
const expanded = ref(false);
const share = ref(false);
const sorts = ['latest', 'hot', 'following'] as const;
const visibleSorts = $i ? sorts : sorts.slice(0, 2);
const thread = shallowRef<HTMLElement | null>(null);

// The loading placeholder can be shorter than the first post. Finish positioning
// once the list renders, unless the user has already moved on.
let alignment: AbortController | undefined;
const threadReady = ref(false);

function alignThread() {
	alignment?.abort();
	thread.value?.scrollIntoView({ block: 'start' });
	if (section.value === 'reviews') return;
	threadReady.value = false;
	const controller = alignment = new AbortController();
	const stop = () => controller.abort();
	for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
		window.addEventListener(event, stop, { passive: true, capture: true, signal: controller.signal });
	}
}

function revealThread() {
	threadReady.value = true;
}

async function finishAlignment() {
	const current = alignment;
	if (!current || current.signal.aborted || !threadReady.value || loading.value || libraryLoading.value) return;
	// WebKit settles the scroll range a frame after the summary changes height.
	await new Promise<void>(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));
	if (!current.signal.aborted && active.value && thread.value && thread.value.getBoundingClientRect().top > window.innerHeight / 2) {
		thread.value.scrollIntoView({ block: 'start' });
	}
	current.abort();
}

onUnmounted(() => alignment?.abort());

async function selectSection(key: keyof typeof sections) {
	if (section.value === key) return;
	if (key === 'subtitles' && (!allowSubtitles.value || !await pleaseLogin())) return;
	section.value = key;
	await nextTick();
	alignThread();
}

const sort = ref<typeof sorts[number]>('latest');
const scorePicker = ref<InstanceType<typeof XStars>>();
const props = defineProps<{ work: entities.WorksShowResponse; selectedEpisode?: number; initialSection?: string; review?: string; reply?: string }>();
const sortLabels = { latest: kp.recentReviews, hot: kp.popularReviews, following: kp.friendsTab };
const states = ['want', 'doing', 'done'] as const;
const labels = computed(() => {
	switch (props.work.category) {
		case 'music': return [kp.listenWant, kp.listening, kp.listened];
		case 'book':
		case 'novel':
		case 'manga': return [kp.readWant, kp.reading, kp.finished];
		default: {
			const labels = journalLabels(props.work.category, props.work.parent);
			return states.map(state => labels[state]);
		}
	}
});
const workId = props.work.id;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const reviewId = props.review && uuid.test(props.review) ? props.review : undefined;
const replyId = props.reply && uuid.test(props.reply) ? props.reply : undefined;
const focus = reviewId ?? (props.review && /^[a-zA-Z0-9]{1,32}$/.test(props.review) ? props.review : undefined);
const location = reviewId ? { reviewId } : { reviewUserId: focus };

function matches(item: entities.WorksRatingsResponse['reviews'][number]) {
	return focus === item.reviewId || focus === item.user.id;
}

let located = false;
const empty: entities.WorksRateRequest = { workId, version: null, status: 'none', score: 0, review: '', spoiler: false };
const entry = shallowRef(empty);
const statusIcons = { want: 'ti-playlist-add', doing: 'ti-player-play', done: 'ti-progress-check' };
const quickStates = computed(() => catalogueCategory(props.work.category, props.work.parent) === 'film' && entry.value.status !== 'doing'
	? states.filter(state => state !== 'doing')
	: states);
const hasMemo = ref(false);
const draft = ref({ ...empty });
const length = computed(() => Array.from(draft.value.review.trim()).length);
const editor = ref<HTMLFormElement>();
const dirty = computed(() => {
	const current = entry.value;
	const next = draft.value;
	return current.score !== next.score || current.review !== next.review.trim() ||
		(!!next.review.trim() && (current.spoiler !== next.spoiler || !!current.showcase !== !!next.showcase));
});
let offset = 0;
let paged = false;
// Keep unsent replies scoped to this work when a review moves off the current page.
const replies = shallowReactive(new Map<string, { text: string; spoiler: boolean; pending?: entities.WorksInteractRequest }>());
const summary = shallowRef<entities.WorksRatingsResponse>();
// works/show already includes the public score. Distribution and personal
// actions still require the separate reviews and library requests.
const score = computed(() => !failed.value && summary.value ? summary.value : props.work);
const caption = computed(() => ratingCaption(score.value.count, score.value.average, kp));
const loading = ref(false);
let request: AbortController | undefined;
const libraryLoading = ref(false);
watch([threadReady, loading, libraryLoading], finishAlignment, { flush: 'post' });
const libraryFailed = ref(false);
let libraryRequest: AbortController | undefined;
let scoreChanged = false;
const busy = ref(false);
const failed = ref(false);
// Short reviews and long essays load separately. Both must be settled before showing an empty state.
const reviewsPendingOrPresent = computed(() => loading.value || failed.value || summary.value?.more || !!summary.value?.reviews.length);
const stale = ref<'changed' | 'unknown' | null>(null);
const editing = ref(false);
const locked = computed(() => busy.value || !!stale.value || libraryLoading.value || libraryFailed.value);
const canSubmit = computed(() => !locked.value && (dirty.value || share.value) && length.value <= 500 && (draft.value.score > 0 || length.value > 0));

const target = shallowRef<HTMLElement | null>(null);
const history = shallowRef<entities.WorksScoreHistoryResponse>([]);
const historyLoading = ref(false);
const historyError = ref(false);

function toggleHistory(event: Event) {
	if ((event.target as HTMLDetailsElement).open) void loadHistory();
}

async function loadHistory() {
	historyLoading.value = true;
	historyError.value = false;
	try {
		history.value = await misskeyApi('works/score-history', { workId });
	} catch {
		historyError.value = true;
	} finally {
		historyLoading.value = false;
	}
}

async function load() {
	await Promise.all([loadLibrary(), loadReviews()]);
}

// Personal edits depend on a known version, never on a public review request.
async function loadLibrary() {
	if (!$i) return;
	libraryRequest?.abort();
	const current = new AbortController();
	libraryRequest = current;
	const timeout = window.setTimeout(() => current.abort(), 15000);
	libraryLoading.value = true;
	try {
		const library = await misskeyApi('works/library', { workId }, undefined, current.signal);
		if (current !== libraryRequest) return;
		const mine = library.items[0];
		if (mine && (mine.work.id !== workId || !mine.version)) throw new Error('Unexpected work entry');
		const changed = (mine?.version ?? null) !== entry.value.version;
		if (changed) history.value = [];
		hasMemo.value = !!mine?.memo;
		entry.value = mine ? { workId, status: mine.status, version: mine.version, score: mine.score, review: mine.review, spoiler: mine.spoiler, showcase: mine.showcase } : empty;
		rememberWorkStatus(workId, entry.value.status);
		libraryFailed.value = false;
		stale.value = null;
		return changed;
	} catch {
		if (current === libraryRequest) libraryFailed.value = true;
		return;
	} finally {
		window.clearTimeout(timeout);
		if (current === libraryRequest) {
			libraryRequest = undefined;
			libraryLoading.value = false;
		}
	}
}

function reloadLibrary() {
	if (stale.value) void load();
	else void loadLibrary();
}

async function loadReviews(returning = false) {
	request?.abort();
	const current = new AbortController();
	request = current;
	const timeout = window.setTimeout(() => current.abort(), 15000);
	loading.value = true;
	failed.value = false;
	try {
		const [ratings, changed] = await Promise.all([
			misskeyApi('works/ratings', { workId, sort: sort.value, ...location }, undefined, current.signal),
			returning && (!busy.value || libraryLoading.value) ? loadLibrary() : undefined,
		]);
		if (current !== request) return;
		if (returning) essays.value?.refreshFollowing();
		if (returning && paged && !changed && !scoreChanged && summary.value && sort.value !== 'following') {
			summary.value = { ...ratings, reviews: summary.value.reviews, more: summary.value.more };
		} else {
			paged = false;
			offset = ratings.reviews.length;
			summary.value = ratings;
		}
		if (scoreChanged) {
			changedWorkScore.value = { id: workId, count: ratings.count, average: ratings.average };
			scoreChanged = false;
		}
		if (focus && !located) {
			await nextTick();
			target.value?.scrollIntoView({ block: 'center' });
			located = true;
		}
	} catch {
		current.abort();
		if (request === current) {
			// A background refresh must not unmount paged reviews and their unsent replies.
			if (!returning) summary.value = undefined;
			failed.value = true;
		}
	} finally {
		window.clearTimeout(timeout);
		if (request === current) {
			request = undefined;
			loading.value = false;
		}
	}
}

async function save(data: entities.WorksRateRequest, refresh: boolean, publish = false) {
	if (locked.value || data.version !== entry.value.version) return;
	busy.value = true;
	try {
		const { version, reviewId: savedReview } = await misskeyApi('works/rate', data, undefined, AbortSignal.timeout(15000));
		if (!version && (version !== null || data.status !== 'none' || data.score || data.review || hasMemo.value)) throw new TypeError('Missing work version');
		entry.value = { ...data, version };
		rememberWorkStatus(workId, version ? data.status : 'none');
		if (!refresh) {
			if (editing.value && draft.value.version === data.version) draft.value.version = version;
			os.toast(i18n.ts.saved, data.status !== 'none' ? { label: kp.library, run: () => router.push('/works/library') } : undefined, 'work-status');
		}
		if (refresh) {
			if (data.review) {
				section.value = 'reviews';
				sort.value = 'latest';
			}
			os.toast(i18n.ts.saved);
			editing.value = false;
			history.value = [];
			if (publish && $i) {
				const link = url + '/works/' + workId + (savedReview ? '?review=' + savedReview : '');
				const initialText = ['《' + editionTitle(props.work) + '》' + (data.score ? ' ★ ' + data.score.toFixed(1) : ''), data.review, '[' + (savedReview ? kp.readReview : kp.name) + '](' + link + ')'].filter(Boolean).join('\n');
				void os.post({ localDraftKey: `kuping:${workId}:${version}:${$i.id}`, initialText, initialCw: data.review && data.spoiler ? kp.spoiler : undefined });
			}
			scoreChanged = true;
			void loadReviews();
		}
	} catch (err) {
		if (err && typeof err === 'object' && 'code' in err && err.code === 'RATING_CHANGED') stale.value = 'changed';
		else if (err instanceof TypeError || (err instanceof DOMException && ['TimeoutError', 'AbortError'].includes(err.name))) stale.value = 'unknown';
		else os.alert({ type: 'error', text: i18n.ts.error });
	} finally {
		busy.value = false;
	}
}

async function mark(state: typeof states[number]) {
	if (locked.value || !await pleaseLogin()) return;
	const current = entry.value;
	const next = current.status === state ? 'none' : state;
	if (next === 'none' && !current.score && !current.review && !hasMemo.value &&
		(await os.confirm({ type: 'warning', text: kp.journalRemove })).canceled) return;
	await save({ ...current, status: next }, false);
}

async function closeEditor() {
	if (busy.value || (dirty.value && (await os.confirm({ type: 'warning', text: kp.discardReview })).canceled)) return;
	editing.value = false;
}

// The five summary stars set an editable draft on the ten-point scale.
// Only submitting the editor can publish it, even when a review already exists.
async function pickScore(value: number) {
	if (locked.value || entry.value.score) return;
	if (!editing.value) await edit();
	if (editing.value && !locked.value) {
		draft.value.score = value;
		scorePicker.value?.focus();
	}
}

async function edit() {
	if (editing.value) return closeEditor();
	if (!await pleaseLogin()) return;
	share.value = false;
	draft.value = { ...entry.value };
	editing.value = true;
	await nextTick();
	editor.value?.scrollIntoView({ block: 'nearest' });
}

async function writeEssay() {
	section.value = 'reviews';
	await nextTick();
	const text = draft.value.review !== entry.value.review ? draft.value.review : '';
	const published = await essays.value?.write(text, !!text && draft.value.spoiler);
	if (!published) return;
	// Publishing a post must never submit or remove a rating.
	if (text && text === draft.value.review && published.includes(text)) {
		draft.value.review = entry.value.review;
		draft.value.spoiler = entry.value.spoiler;
		draft.value.showcase = entry.value.showcase;
	}
	if (!dirty.value) editing.value = false;
	if (sort.value !== 'latest') await changeSort('latest');
	if (!editing.value) thread.value?.scrollIntoView({ block: 'start' });
}

async function writeReview() {
	if (!editing.value) await edit();
	await nextTick();
	reviewInput.value?.focus({ preventScroll: true });
	reviewInput.value?.scrollIntoView({ block: 'center' });
}

async function submit() {
	if (!canSubmit.value) return;
	const current = entry.value;
	const review = draft.value.review.trim();
	// Reloading another device's record must not silently rebase an unsaved review.
	if (current.version !== draft.value.version && dirty.value && (await os.confirm({ type: 'warning', text: i18n.ts.overwriteContentConfirm })).canceled) return;
	if (current.review && !review && (await os.confirm({ type: 'warning', text: kp.removeHint })).canceled) return;
	await save({ ...current, score: draft.value.score, review, spoiler: !!review && draft.value.spoiler, showcase: !!review && !!draft.value.showcase }, true, share.value);
}

async function remove() {
	const current = entry.value;
	if (!(await os.confirm({ type: 'warning', text: kp.removeAll })).canceled) {
		await save({ ...current, score: 0, review: '', spoiler: false }, true);
	}
}

async function showFriends() {
	section.value = 'reviews';
	await changeSort('following');
	await nextTick();
	if (sort.value === 'following') thread.value?.scrollIntoView({ block: 'start' });
}

const returnToFriends = ref(false);
const sidebar = inject(sidebarScoreKey, null);
const rail = inject('kupingRail', ref(false));
const inlineScore = computed(() => !!summary.value && !failed.value && !(rail.value && sidebar?.value?.id === workId));
const active = ref(true);
if (sidebar && router === mainRouter) {
	watchEffect(onCleanup => {
		const route = mainRouter.currentRef.value;
		if (!active.value || !summary.value || route.route.path !== '/works/:workId' || route.props.get('workId') !== workId) return;
		const { average, count, distribution, distribution10 } = summary.value;
		const score = { id: workId, average, count, distribution, distribution10 };
		sidebar.value = score;
		onCleanup(() => {
			if (sidebar.value === score) sidebar.value = undefined;
		});
	});
}

function cancelLoad() {
	request?.abort();
	request = undefined;
	libraryRequest?.abort();
	libraryRequest = undefined;
}

onUnmounted(cancelLoad);
let returning = false;
onDeactivated(() => {
	active.value = false;
	alignment?.abort();
	cancelLoad();
	returning = true;
});
onActivated(() => {
	active.value = true;
	if (returning && (loading.value || libraryLoading.value || ($i && !busy.value))) {
		const scroll = returnToFriends.value && sort.value === 'following';
		void loadReviews(true).then(() => {
			if (scroll && active.value) thread.value?.scrollIntoView({ block: 'start' });
		});
	}
	returnToFriends.value = false;
	returning = false;
});

async function changeSort(key: typeof sort.value) {
	if ((sort.value === key && key !== 'following') || busy.value || loading.value) return;
	busy.value = true;
	try {
		const result = await misskeyApi('works/ratings', { workId, sort: key, ...location });
		paged = false;
		offset = result.reviews.length;
		summary.value = result;
		if (sort.value === key) essays.value?.refreshFollowing();
		sort.value = key;
	} catch {
		os.alert({ type: 'error', text: i18n.ts.error });
	} finally {
		busy.value = false;
	}
}

function merged(notes: entities.Note[], hasMore: boolean) {
	const reviews = summary.value?.reviews ?? [];
	return reviewFeed(reviews, notes, sort.value === 'hot', reviews.find(matches), summary.value?.more, hasMore);
}

function loadNext(notes: entities.Note[], hasMore: boolean, loadEssays: () => Promise<void>) {
	if (loading.value || busy.value) return;
	const { needReviews, needEssays } = merged(notes, hasMore);
	if (needReviews) void more();
	if (needEssays) void loadEssays();
}

async function more() {
	if (!summary.value || busy.value) return;
	busy.value = true;
	try {
		const previous = summary.value;
		// Overlap the boundary to tolerate a deletion. Advance by raw slots, not unique rows.
		const start = Math.max(0, offset - 1);
		const next = await misskeyApi('works/ratings', { workId, sort: sort.value, ...location, offset: start });
		if (summary.value !== previous) return;
		paged = true;
		offset = start + next.reviews.length;
		summary.value = { ...next, reviews: appendUnique(previous.reviews, next.reviews, row => row.reviewId) };
	} catch {
		os.alert({ type: 'error', text: i18n.ts.error });
	} finally {
		busy.value = false;
	}
}

async function report(user: entities.UserLite, owner: string, replyId?: string) {
	const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkAbuseReportWindow.vue').then(x => x.default), {
		user, evidence: { kind: 'content', url: url + '/works/' + workId + '?review=' + owner + (replyId ? '&reply=' + replyId : '') },
	}, { closed: () => dispose() });
}

if (!focus && (props.initialSection === 'discussion' || (props.initialSection === 'subtitles' && allowSubtitles.value && $i))) {
	section.value = props.initialSection;
	onMounted(alignThread);
}
// Keep replies mounted once opened. Deep links to subtitles don't need the review list.
const reviewsOpened = ref(section.value === 'reviews');
watch(() => props.initialSection, value => {
	if (focus) return;
	const next = value === 'discussion' || (value === 'subtitles' && allowSubtitles.value && $i) ? value : 'reviews';
	if (section.value === next) return;
	section.value = next;
	if (next !== 'reviews') void nextTick(() => {
		if (active.value && section.value === next) alignThread();
	});
});
watch(section, value => {
	if (value === 'reviews') reviewsOpened.value = true;
	if (focus || !active.value || router !== mainRouter || value === (props.initialSection ?? 'reviews')) return;
	const route = mainRouter.currentRef.value;
	if (route.route.path !== '/works/:workId' || route.props.get('workId') !== workId) return;
	router.replace('/works/:workId', { params: { workId }, query: value === 'reviews' ? {} : { section: value } });
});
void load();
</script>

<style lang="scss" module>
.reviews { display: contents; }
.panel {
	padding: clamp(15px, 3vw, 21px);
	overflow-wrap: anywhere;
	small { font-size: var(--MI-captionSize); color: var(--home-muted, var(--MI_THEME-muted)); }
	summary { cursor: pointer; }
}
.intro {
	display: grid;
	grid-template-columns: min(31%, 143px) minmax(0, 1fr);
	gap: clamp(14px, 3vw, 24px);
	align-items: center;
	> :first-child { align-self: start; width: 100%; }
}
@media (min-width: 961px) and (max-height: 720px) {
	.panel { padding: 16px 18px; }
	.intro { grid-template-columns: min(31%, 116px) minmax(0, 1fr); gap: 18px; }
}
.actions button, .scores button.mean {
	&:focus-visible { outline: 2px solid var(--MI_THEME-accent); outline-offset: 2px; }
	@media (hover: hover) {
		&:enabled:hover { box-shadow: inset 0 0 0 1px var(--MI_THEME-accent); }
	}
}
.scores {
	margin-top: 8px;
	.mean, .unrated { display: flex; flex-wrap: wrap; align-items: center; gap: 0 7px; min-height: 36px; line-height: 1.5; }
	.mean { width: fit-content; max-width: 100%; border-radius: 8px; }
	strong { font-size: 24px; color: color-mix(in srgb, var(--MI_THEME-fg) 35%, var(--MI_THEME-warn)); }
	small { font-size: 13px; }
}
.caption {
	font-size: 12px;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}
.verdict {
	color: var(--MI_THEME-accent);
	background: var(--MI_THEME-accentedBg);
	padding: 2px 8px;
	border-radius: 12px;
	font-weight: 600;
}
.scoreRules {
	font-size: 13px;
	line-height: 1.65;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	summary {
		width: fit-content;
		padding: 9px 0;
		cursor: pointer;
		color: var(--MI_THEME-accent);
	}
	p { margin: 0 0 6px; }
}
.quickScore.quickScore {
	max-width: 180px;
	color: var(--MI_THEME-fgTransparentWeak);
	&:hover, &:focus-visible { color: var(--MI_THEME-warn); }
}
.stars {
	white-space: nowrap;
	display: inline-block;
	line-height: 1;
	position: relative;
	font-size: 18px;
	color: var(--MI_THEME-divider);
	span { position: absolute; inset: 0 auto 0 0; overflow: hidden; color: var(--MI_THEME-warn); }
}
@media (max-width: 600px) {
	.scores {
		margin-top: 3px;
		.mean { gap: 0 4px; }
		strong { font-size: 20px; }
		small { font-size: 12px; }
	}
	.stars { font-size: 14px; }
	.intro { gap: 14px; }
}
.tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 12px; }
.record { min-height: 40px; font-size: 14px; }
.actions {
	display: grid;
	grid-auto-flow: column;
	grid-auto-columns: minmax(0, 1fr);
	gap: 6px;
	margin: 14px 0 10px;
	button {
		background: var(--MI_THEME-bg);
		border-radius: 22px;
		font-size: 14px;
		font-weight: 600;
		@media (max-width: 600px) { font-size: 13px; }
		min-height: 40px;
		i { margin-right: 4px; }
		&:last-child { background: var(--MI_THEME-accentedBg); color: var(--MI_THEME-accent); }
		&[aria-pressed=true] { background: var(--MI_THEME-accent); color: var(--MI_THEME-fgOnAccent); }
	}
}
.submit {
	justify-content: flex-end;
	@media (max-width: 480px) {
		gap: 6px;
		> button { min-width: 0; padding-inline: 10px; font-size: 13px; min-height: 40px; }
		> button:first-child:nth-last-child(3) { margin-inline-end: auto; }
	}
}
.editor {
	scroll-margin-block: 72px 88px;
	border-block: 1px solid var(--MI_THEME-divider);
	padding-block: 14px;
	display: grid;
	gap: 10px;
	font-size: 14px;
	> label, .line label { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; cursor: pointer; }
	.privacy { line-height: 1.55; color: var(--home-muted, var(--MI_THEME-fg)); }
	.line { flex-wrap: wrap; }
	textarea {
		scroll-margin-block: 80px 150px;
		resize: vertical;
		width: 100%;
		box-sizing: border-box;
		padding: 12px;
		border: 1px solid var(--MI_THEME-divider);
		border-radius: 12px;
		min-height: 80px; field-sizing: content; max-height: 42vh;
		&:focus { outline: 2px solid var(--MI_THEME-accent); }
		background: var(--MI_THEME-bg);
		color: inherit;
		font: inherit;
		font-size: 16px;
		line-height: 1.6;
	}
}
.history {
	font-size: 14px;
	summary { color: var(--MI_THEME-accent); padding-block: 9px; }
	small { display: block; margin-bottom: 7px; }
	> div { padding-block: 5px; }
}
.thread.thread {
	scroll-margin-top: 68px;
	min-height: 48px;
	button { padding-inline: clamp(8px, 3vw, 22px); font-size: 15px; }
}
.noReviews {
	margin: 0;
	padding: 16px 0;
	text-align: center;
	text-wrap: balance;
	line-height: var(--MI-replyLine);
	color: var(--MI_THEME-muted);
}
.reviewActions {
	flex-wrap: wrap;
	justify-content: end;
	button { min-height: var(--MI-touchTarget); }
	@media (max-width: 420px) {
		gap: 3px;
		button { font-size: 13px; padding-inline: 7px; }
	}
}
.friends {
	margin: 10px 0;
	display: grid;
	grid-template-columns: auto 1fr auto;
	align-items: center;
	column-gap: 10px;
	row-gap: 3px;
	width: 100%;
	min-height: 44px;
	padding: 10px 14px;
	border-radius: 12px;
	font-size: 14px;
	text-align: start;
	background: var(--MI_THEME-accentedBg);
	i { color: var(--MI_THEME-accent); grid-row: 1 / 3; font-size: 18px; }
	i:last-child { grid-column: 3; }
	span { grid-column: 2; }
	b { white-space: nowrap; }
}
.hint {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 10px;
	a { font-size: 14px; padding-block: 8px; }
}
.sort {
	font-size: 14px;
	padding: 0 8px;
	border-radius: 18px;
	&[aria-pressed=true] { background: var(--MI_THEME-accentedBg); color: var(--MI_THEME-accent); }
}
.editor label input { accent-color: var(--MI_THEME-accent); }
.line > .counter:last-child { margin-inline: auto 0; }
.over { color: var(--MI_THEME-error) !important; }
.line {
	display: flex;
	align-items: center;
	gap: 8px;
	> :first-child { margin-right: auto; }
	b, small { flex: none; font-size: 13px; }
	b { color: color-mix(in srgb, var(--MI_THEME-fg) 42%, var(--MI_THEME-warn)); }
	input { accent-color: var(--MI_THEME-accent); }
	button { min-height: 34px; min-width: 32px; }
}
.stepper {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: clamp(3px, 1vw, 12px);
	padding: 4px;
	border-radius: 14px;
	background: var(--MI_THEME-bg);
	> button {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		flex: none;
		border-radius: 50%;
		background: var(--MI_THEME-panel);
		color: var(--MI_THEME-accent);
		&:disabled { opacity: .45; }
	}
	strong { font-size: 17px; min-width: 2.4em; text-align: center; color: color-mix(in srgb, var(--MI_THEME-fg) 42%, var(--MI_THEME-warn)); }
}
.focus {
	scroll-margin-block: 70px;
	background: var(--MI_THEME-accentedBg);
	border-radius: 12px;
	padding: 10px;
}
.row {
	display: grid;
	grid-template-columns: 38px minmax(0, 1fr);
	gap: 10px;
	padding-block: 16px;
	> div { container-type: inline-size; }
	@container (max-width: 280px) {
		.line {
			flex-wrap: wrap;
			row-gap: 2px;
			> :first-child { flex-basis: 100%; }
			> small { margin-inline-end: auto; }
		}
	}
	p { white-space: pre-wrap; line-height: var(--MI-readingLine); margin: 8px 0; overflow-wrap: anywhere; }
}
.avatar { width: 38px; height: 38px; }
</style>
