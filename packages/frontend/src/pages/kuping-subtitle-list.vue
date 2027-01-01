<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<section class="_panel" :class="$style.panel">
	<div v-if="$i?.canPublishSubtitles" :class="$style.toolbar">
		<MkA v-if="workId" to="/works/subtitles/manage"><i class="ti ti-badge-cc" aria-hidden="true"></i> {{ l.manage }}</MkA>
		<div v-else :class="[feed.tabs, $style.tabs]">
			<button v-for="key in states" :key="key" class="_button" :aria-pressed="state === key" @click="state = key">{{ l[key] }}</button>
		</div>
		<button class="_button" :class="feed.pill" @click="start"><i class="ti ti-plus" aria-hidden="true"></i> {{ l.publish }}</button>
	</div>
	<article v-for="row in rows" :key="row.id" :class="$style.row">
		<MkA :class="$style.info" :to="editionPath(row, !workId && row.state !== 'public')">
			<MkAvatar v-if="workId" :user="row.user" :class="$style.avatar" :link="false"/>
			<XCover v-else :work="row.work" :class="$style.cover"/>
			<div :class="$style.metadata">
				<strong><MkUserName v-if="workId" :user="row.user"/><template v-else>{{ editionTitle(row.work) }}</template></strong>
				<span :class="$style.format">
					<span>{{ row.language }}</span>
					<span>{{ subtitleFormatLabel(row.format) }}</span>
					<span v-if="row.source">{{ row.source }}</span>
				</span>
				<small v-if="!workId && row.reportedEpisode != null" :class="$style.issue"><i class="ti ti-link-off" aria-hidden="true"></i> {{ l.linkIssue }} {{ isStandaloneSubtitle(row.work) ? '' : row.reportedEpisode ? i18n.tsx._watchlist.episode({ n: row.reportedEpisode }) : l.batch }}</small>
				<small v-if="selectedEpisode && !row.selectedEpisode && row.latest && row.latest !== selectedEpisode">{{ i18n.tsx._kuping.otherSubtitle({ n: selectedEpisode }) }}</small>
				<small><span v-if="!isStandaloneSubtitle(row.work) || row.latest > 1">{{ episodeLabel(row) }}</span> <MkTime :time="row.updatedAt"/></small>
			</div>
			<i class="ti ti-chevron-right" aria-hidden="true"></i>
		</MkA>
		<div v-if="row.state === 'public' && row.user.id === $i?.id && $i?.canPublishSubtitles" :class="$style.tools">
			<MkA v-if="row.nextEpisode != null && !isStandaloneSubtitle(row.work)" :to="base + 'edit/' + row.id + '?mode=add&episode=' + row.nextEpisode"><i class="ti ti-plus" aria-hidden="true"></i> {{ l.add }}</MkA>
			<MkA :to="editionPath(row, true)"><i class="ti ti-edit" aria-hidden="true"></i> {{ l.edit }}</MkA>
			<button v-if="!workId" class="_button" :disabled="busy || (failed && retryRefresh) || hiding.has(row.id)" @click="hide(row)"><i class="ti ti-eye-off" aria-hidden="true"></i> {{ l.hide }}</button>
		</div>
	</article>
	<MkError v-if="failed" @retry="load(retryRefresh)"/>
	<MkLoading v-else-if="busy"/>
	<MkResult v-else-if="!rows.length && !more" type="empty" emptyIcon="ti-badge-cc" :text="l.empty"/>
	<button v-else-if="more" class="_textButton" @click="load()">{{ i18n.ts.loadMore }}</button>
</section>
</template>

<script lang="ts" setup>
import { editionTitle } from './kuping-media.js';
import { defineAsyncComponent, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import { isStandaloneSubtitle, subtitleFormatLabel } from '@/utility/subtitle-format.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import { settingsSession } from '@/pages/settings/session.js';
import { useRouter } from '@/router.js';
import * as os from '@/os.js';
import { onAppResume } from '@/utility/app-resume.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import XCover from './kuping-cover.vue';
import feed from './community-feed.module.scss';

const props = defineProps<{ workId?: string; selectedEpisode?: number; drafts?: boolean }>();
const router = useRouter();
const checkSession = $i && settingsSession($i);
const emit = defineEmits<{ ready: [] }>();
const base = '/works/subtitles/';
const l = i18n.ts._subtitles;
const states = ['public', 'draft', 'hidden'] as const;
const state = ref<typeof states[number]>(props.drafts ? 'draft' : 'public');
const rows = shallowRef<entities.WorksSubtitlesResponse>([]);
const busy = ref(false);
const failed = ref(false);
let retryRefresh = false;
const more = ref(false);
// Pagination counts source rows even if an edition moved between requests.
let offset = 0;
const hiding = ref(new Set<string>());
let request: AbortController | undefined;

function episodeLabel(row: entities.WorksSubtitlesResponse[number]) {
	const n = row.selectedEpisode ?? row.latest;
	return n ? i18n.tsx._watchlist.episode({ n }) : l.batch;
}

function editionPath(row: entities.WorksSubtitlesResponse[number], editing: boolean) {
	return base + (editing ? 'edit/' : '') + row.id + '?episode=' + ((!props.workId ? row.reportedEpisode : undefined) ?? row.selectedEpisode ?? row.latest);
}

async function load(replace = false) {
	if (busy.value) return;
	const current = request = new AbortController();
	const timeout = window.setTimeout(() => current.abort(), 15000);
	busy.value = true;
	failed.value = false;
	try {
		const result = await misskeyApi('works/subtitles', {
			workId: props.workId, episode: props.selectedEpisode, mine: !props.workId, state: state.value, offset: replace ? 0 : offset,
		}, undefined, current.signal);
		if (current.signal.aborted || request !== current) return;
		if (replace) {
			offset = 0;
			rows.value = [];
		}
		offset += result.length;
		more.value = result.length === 20;
		const seen = new Set(rows.value.map(row => row.id));
		const matches = result.filter(item => {
			if (!props.workId && (!$i?.canPublishSubtitles || item.user.id !== $i.id)) return false;
			if (seen.has(item.id) || item.state !== state.value || (props.workId && item.work.id !== props.workId)) return false;
			seen.add(item.id);
			return true;
		});
		rows.value = [...rows.value, ...matches];
	} catch {
		if (request === current) {
			retryRefresh = replace;
			failed.value = true;
		}
	} finally {
		window.clearTimeout(timeout);
		if (request === current) {
			busy.value = false;
			if (!current.signal.aborted) emit('ready');
		}
	}
}

function reload() {
	request?.abort();
	busy.value = false;
	offset = 0;
	more.value = false;
	rows.value = [];
	void load();
}

async function hide(row: entities.WorksSubtitlesResponse[number]) {
	if (props.workId || !$i?.canPublishSubtitles || row.user.id !== $i.id || row.state !== 'public' || hiding.value.has(row.id) || !checkSession?.()) return;
	hiding.value.add(row.id);
	try {
		if ((await os.confirm({ type: 'warning', text: l.confirmHide })).canceled) return;
		if (returning || !$i.canPublishSubtitles || row.user.id !== $i.id || !rows.value.includes(row) || !checkSession?.()) return;
		const result = await os.apiWithDialog('works/save-subtitle', {
			workId: row.work.id, id: row.id, revision: row.revision, state: 'hidden',
		}, undefined, {
			SUBTITLE_CONFLICT: { text: l.conflict }, SUBTITLE_DENIED: { text: l.denied },
		}).catch(() => null);
		if (returning || props.workId || state.value === 'draft' || !$i.canPublishSubtitles || !checkSession?.()) return;
		if (result?.id === row.id && !busy.value && rows.value.includes(row)) {
			// Keep the other loaded pages and account for the removed item on the next page.
			rows.value = rows.value.filter(item => item !== row);
			offset--;
		} else {
			// A newer revision or lost response makes the old action unsafe to retry.
			request?.abort();
			busy.value = false;
			await load(true);
		}
	} finally {
		hiding.value.delete(row.id);
	}
}

function start() {
	if (props.workId) return router.push('/works/subtitles/new/:workId', {
		params: { workId: props.workId },
		query: props.selectedEpisode == null ? {} : { episode: String(props.selectedEpisode) },
	});
	const { dispose } = os.popup(defineAsyncComponent(() => import('@/components/MkPostWorkPicker.vue')), { title: l.choose, forSubtitles: true }, {
		selected: work => router.push('/works/subtitles/new/:workId', { params: { workId: work.id } }),
		closed: () => dispose(),
	});
}

watch([state, () => props.workId, () => props.selectedEpisode], reload, { immediate: true });
let returning = false;
onDeactivated(() => {
	returning = true;
	request?.abort();
	if (props.workId) rows.value = [];
});
onActivated(() => {
	if (returning) reload();
	returning = false;
});
const stopResume = onAppResume(() => {
	// Refresh the first page in place without discarding a reader's paginated history.
	if (!returning && !hiding.value.size && (offset <= 20 || (failed.value && retryRefresh))) void load(true);
});
onBeforeUnmount(() => {
	stopResume();
	returning = true;
	request?.abort();
});
</script>

<style lang="scss" module>
.metadata .issue { color: var(--MI_THEME-error); }
.panel { padding: 0 clamp(12px, 4vw, 20px); }
.tools, .toolbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-height: var(--community-header-height, 58px);
	color: var(--MI_THEME-accent);
	font-size: .93em;
	> a, > button { display: inline-flex; align-items: center; gap: 5px; min-height: 44px; }
}
.tabs.tabs {
	min-width: 0;
	justify-content: flex-start;
	border-radius: 0;
	button { padding-inline: clamp(6px, 2vw, 16px); font-size: .95rem; }
}
.tools {
	min-height: 44px;
	justify-content: flex-end;
	flex-wrap: wrap;
	gap: 4px 18px;
	> button { color: var(--MI_THEME-fg); }
}
.row { border-top: 1px solid var(--MI_THEME-divider); }
.row:first-child { border: 0; }
.row:has(.tools) .info { padding-bottom: 0; }
.format {
	display: flex;
	flex-wrap: wrap;
	gap: 2px 8px;
	> span { min-width: 0; }
	> span + span { color: var(--MI_THEME-muted); }
}

.info {
	display: flex;
	align-items: center;
	gap: clamp(10px, 3vw, 14px);
	padding: 16px 0;
	overflow-wrap: anywhere;
	> i { flex: none; margin-left: auto; color: var(--MI_THEME-muted); }
	&:hover { text-decoration: none; }
	&:hover strong { color: var(--MI_THEME-accent); }
}
.metadata {
	min-width: 0;
	display: grid;
	gap: 5px;
	line-height: 1.5;
	> strong { font-size: var(--MI-sectionTitle); }
	> span { font-size: .95rem; }
	small {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px 10px;
		color: var(--MI_THEME-muted);
		font-size: var(--MI-captionSize);
		> span { padding: 2px 7px; border-radius: 6px; background: var(--MI_THEME-accentedBg); color: var(--MI_THEME-accent); font-weight: 600; }
	}
}
.avatar.avatar { width: 44px; height: 44px; flex: none; }
.cover { width: 54px; flex: none; }
</style>
