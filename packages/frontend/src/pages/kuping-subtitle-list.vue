<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<section v-if="compact && rows.length" :class="$style.preview" :aria-label="l.title">
	<div :class="$style.heading">
		<strong><i class="ti ti-badge-cc" aria-hidden="true"></i> {{ i18n.ts._kuping.subtitleVersions }}</strong>
		<button v-if="rows.length > 2" type="button" class="_textButton" @click="emit('showAll')">{{ i18n.ts.showMore }} <i class="ti ti-chevron-right" aria-hidden="true"></i></button>
	</div>
	<div :class="$style.editions">
		<MkA v-for="row in rows.slice(0, 2)" :key="row.id" :to="editionPath(row, false)" :class="$style.edition">
			<strong class="_nowrap"><MkUserName :user="row.user" :interactiveBadge="false"/></strong>
			<span>{{ row.latest ? i18n.tsx._watchlist.episode({ n: row.latest }) : l.batch }}</span>
			<small>{{ row.language }} · {{ subtitleFormatLabel(row.format) }} · {{ row.source }}</small>
			<i class="ti ti-chevron-right" aria-hidden="true"></i>
		</MkA>
	</div>
</section>
<section v-else-if="!compact" class="_panel" :class="$style.panel">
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
				<strong><MkUserName v-if="workId" :user="row.user"/><template v-else>{{ row.work.title }}</template></strong>
				<span>{{ row.language }} · {{ subtitleFormatLabel(row.format) }} · {{ row.source }}</span>
				<small><span>{{ row.latest ? i18n.tsx._watchlist.episode({ n: row.latest }) : l.batch }}</span> <MkTime :time="row.updatedAt"/></small>
			</div>
			<i class="ti ti-chevron-right" aria-hidden="true"></i>
		</MkA>
		<div v-if="!workId && row.state === 'public'" :class="$style.tools">
			<MkA :to="editionPath(row, true)"><i class="ti ti-edit" aria-hidden="true"></i> {{ l.edit }}</MkA>
			<button class="_button" :disabled="busy" @click="hide(row)"><i class="ti ti-eye-off" aria-hidden="true"></i> {{ l.hide }}</button>
		</div>
	</article>
	<MkError v-if="failed" @retry="load"/>
	<MkLoading v-else-if="busy"/>
	<div v-else-if="!rows.length" :class="$style.empty">{{ l.empty }}</div>
	<button v-else-if="more" class="_textButton" @click="load">{{ i18n.ts.loadMore }}</button>
</section>
</template>

<script lang="ts" setup>
import { defineAsyncComponent, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import { subtitleFormatLabel } from '@/utility/subtitle-format.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import { useRouter } from '@/router.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import XCover from './kuping-cover.vue';
import feed from './community-feed.module.scss';

const props = defineProps<{ workId?: string; drafts?: boolean; compact?: boolean }>();
const emit = defineEmits<{ showAll: [] }>();
const router = useRouter();
const base = '/works/subtitles/';
const l = i18n.ts._subtitles;
const states = ['public', 'draft', 'hidden'] as const;
const state = ref<typeof states[number]>(props.drafts ? 'draft' : 'public');
const rows = shallowRef<entities.WorksSubtitlesResponse>([]);
const busy = ref(false);
const failed = ref(false);
const more = ref(false);
let request: AbortController | undefined;

function editionPath(row: entities.WorksSubtitlesResponse[number], editing: boolean) {
	return base + (editing ? 'edit/' : '') + row.id + '?episode=' + row.latest;
}

async function load() {
	if (busy.value || (props.compact && (!props.workId || !$i))) return;
	const current = request = new AbortController();
	const timeout = window.setTimeout(() => current.abort(), props.compact ? 3500 : 15000);
	busy.value = true;
	failed.value = false;
	try {
		const result = await misskeyApi('works/subtitles', {
			workId: props.workId, mine: !props.workId, state: state.value, offset: rows.value.length,
		}, undefined, current.signal);
		if (current.signal.aborted) return;
		more.value = result.length === 20;
		const matches = props.workId ? result.filter(item => item.state === 'public' && item.work.id === props.workId) : result;
		rows.value = [...rows.value, ...matches.filter(item => !rows.value.some(row => row.id === item.id))];
	} catch {
		if (request === current) failed.value = true;
	} finally {
		window.clearTimeout(timeout);
		if (request === current) busy.value = false;
	}
}

function reload() {
	request?.abort();
	busy.value = false;
	rows.value = [];
	void load();
}

async function hide(row: entities.WorksSubtitlesResponse[number]) {
	if ((await os.confirm({ type: 'warning', text: l.confirmHide })).canceled) return;
	try {
		await os.apiWithDialog('works/save-subtitle', { workId: row.work.id, id: row.id, revision: row.revision, state: 'hidden' });
		reload();
	} catch { /* shown by apiWithDialog */ }
}

function start() {
	if (props.workId) return router.push('/works/subtitles/new/:workId', { params: { workId: props.workId } });
	const { dispose } = os.popup(defineAsyncComponent(() => import('@/components/MkPostWorkPicker.vue')), { title: l.choose, forSubtitles: true }, {
		selected: work => router.push('/works/subtitles/new/:workId', { params: { workId: work.id } }),
		closed: () => dispose(),
	});
}

watch([state, () => props.workId], reload, { immediate: true });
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
onBeforeUnmount(() => request?.abort());
</script>

<style lang="scss" module>
.preview {
	margin: 8px 0 12px;
	font-size: 14px;
}
.heading {
	display: flex;
	align-items: center;
	justify-content: space-between;
	min-height: 36px;
	i { color: var(--MI_THEME-accent); }
	button { min-height: 40px; font-size: 13px; }
}
.editions {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
	gap: 8px;
}
.edition {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto auto;
	align-items: center;
	gap: 4px 8px;
	background: var(--MI_THEME-bg);
	border-radius: 12px;
	padding: 10px 12px;
	line-height: 1.45;
	> span { font-size: 13px; color: var(--MI_THEME-accent); }
	small { grid-column: 1 / 3; font-size: 13px; overflow-wrap: anywhere; color: var(--home-muted, var(--MI_THEME-fg)); }
	> i { grid-column: 3; grid-row: 1 / 3; color: var(--MI_THEME-accent); }
	&:focus-visible { outline: 2px solid var(--MI_THEME-accent); outline-offset: 2px; }
	@media (hover: hover) { &:hover { background: var(--MI_THEME-accentedBg); text-decoration: none; } }
}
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
	gap: 22px;
	> button { color: var(--MI_THEME-fg); }
}
.row { border-top: 1px solid var(--MI_THEME-divider); }
.row:first-child { border: 0; }
.row:has(.tools) .info { padding-bottom: 0; }
.info {
	display: flex;
	align-items: center;
	gap: 14px;
	padding: 18px 0;
	overflow-wrap: anywhere;
	> i { margin-left: auto; }
	&:hover { text-decoration: none; }
	&:hover strong { color: var(--MI_THEME-accent); }
}
.metadata {
	min-width: 0;
	display: grid;
	gap: 4px;
	line-height: 1.5;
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
.empty { padding: 40px 0; text-align: center; color: var(--MI_THEME-muted); }
</style>
