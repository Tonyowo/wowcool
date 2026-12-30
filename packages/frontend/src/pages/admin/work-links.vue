<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div class="_spacer _gaps" :class="$style.page">
		<div class="_panel" :class="$style.tabs" role="group" :aria-label="kp.links">
			<button v-for="key in states" :key="key" class="_button" :disabled="busy || !!editing" :aria-pressed="state === key" @click="state = key">{{ kp[key] }}</button>
		</div>
		<form :class="$style.search" @submit.prevent="load()">
			<MkInput v-model="query" type="search" :disabled="busy || !!editing" :maxLength="120"><template #label>{{ kp.search }}</template></MkInput>
			<MkButton rounded primary type="submit" :disabled="busy || !!editing">{{ i18n.ts.search }}</MkButton>
		</form>
		<small v-if="state === 'pending'" :class="$style.help">{{ kp.linkHelp }}</small>
		<MkLoading v-if="loading"/>
		<p v-else-if="!rows.length && !failed" role="status">{{ kp.reviewEmpty }}</p>
		<template v-else>
			<article v-for="row in rows" :key="row.work.id" class="_panel _gaps" :class="$style.card">
				<strong v-if="row.target"><i class="ti ti-link" aria-hidden="true"></i> {{ row.explicit ? kp.sameId : row.state === 'pending' ? kp.sameTag : kp.manualMatch }}</strong>
				<div :class="$style.pair">
					<div v-for="work in row.target ? [row.work, row.target] : [row.work]" :key="work.id" :class="$style.item">
						<XCover :work="work"/>
						<div>
							<small v-if="row.target">{{ work.id === row.work.id ? kp.incoming : kp.primary }}</small>
							<strong>{{ work.title }}</strong>
							<small>{{ [work.categoryName, work.year || '', work.total ? i18n.tsx._kuping.episodes({ n: work.total }) : '', reviewInfo(work).summary].filter(Boolean).join(' · ') }}</small>
							<a v-if="work.sourceUrl" :href="work.sourceUrl" class="_link" target="_blank" rel="noopener noreferrer">{{ work.sourceUrl.startsWith('https://bgm.tv/') ? 'Bangumi' : 'NeoDB' }} <i class="ti ti-external-link" aria-hidden="true"></i></a>
							<MkA v-if="!row.hidden" style="margin-inline-start: 6px;" :to="'/works/' + work.id" class="_link">{{ i18n.ts._communityWorks.work }}</MkA>
						</div>
						<details v-if="reviewInfo(work).details" :class="$style.metadata">
							<summary>{{ i18n.ts.details }}</summary>
							<small>{{ reviewInfo(work).details }}</small>
						</details>
					</div>
				</div>
				<XEdit v-if="editing === row.work.id" :row="row" @cancel="editing = ''" @saved="refresh"/>
				<div v-else class="_buttons">
					<MkButton rounded :disabled="busy || !!editing" @click="editing = row.work.id"><i class="ti ti-edit" aria-hidden="true"></i> {{ kp.editWork }}</MkButton>
					<MkButton rounded :disabled="busy || !!editing" @click="visibility(row)">{{ row.hidden ? kp.restoreWork : kp.withdraw }}</MkButton>
				</div>
				<div v-if="row.target && !row.hidden && !editing" class="_buttons">
					<MkButton v-if="state !== 'linked'" primary rounded :disabled="busy || !!editing || row.target.category !== row.work.category" @click="review(row, row.target, 'linked')">{{ kp.link }}</MkButton>
					<MkButton v-if="state !== 'separate'" rounded :disabled="busy || !!editing" @click="review(row, row.target, 'separate')">{{ state === 'linked' ? kp.undoLink : kp.split }}</MkButton>
				</div>
				<template v-if="!editing && !row.hidden && (!row.target || state === 'separate')">
					<div class="_buttons">
						<MkButton rounded :disabled="busy || !!editing" @click="choose(row)">{{ active === row.work.id ? i18n.ts.cancel : kp.chooseTarget }}</MkButton>
					</div>
					<template v-if="active === row.work.id">
						<form :class="$style.search" @submit.prevent="find(row)">
							<MkInput v-model="term" :maxLength="120" :disabled="busy || !!editing"><template #label>{{ kp.primary }}</template></MkInput>
							<MkButton rounded :disabled="busy || !!editing || !term.trim()" @click="find(row)">{{ i18n.ts.search }}</MkButton>
						</form>
						<p v-if="results && !results.length">{{ kp.noMatch }}</p>
						<div v-for="work in results" :key="work.id" class="_buttons">
							<MkA class="_link" :to="'/works/' + work.id">{{ [work.title, work.year || '', work.categoryName, work.mediaInfo].filter(Boolean).join(' · ') }}</MkA>
							<MkButton small rounded :disabled="busy || !!editing" @click="review(row, work, 'linked')">{{ kp.link }}</MkButton>
						</div>
					</template>
				</template>
			</article>
		</template>
		<MkError v-if="failed" @retry="load(retryMode)"/>
		<MkButton v-else-if="more" full rounded :disabled="busy || !!editing" @click="load('more')">{{ i18n.ts.more }}</MkButton>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { ref, shallowRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import { definePage } from '@/page.js';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import * as os from '@/os.js';
import MkButton from '@/components/MkButton.vue';
import MkInput from '@/components/MkInput.vue';
import XEdit from './work-edit.vue';
import XCover from '../kuping-cover.vue';

type Row = entities.AdminWorkLinksResponse[number];
const kp = i18n.ts._kuping;
const states = ['pending', 'linked', 'separate', 'single', 'offline'] as const;
const editing = ref('');
const state = ref<typeof states[number]>('pending');
const query = ref('');
const active = ref('');
const term = ref('');
const results = shallowRef<entities.WorksSearchResponse>();
const rows = shallowRef<Row[]>([]);
const busy = ref(false);
const failed = ref(false);
const loading = ref(false);
const more = ref(false);
let filter = '';

type LoadMode = 'search' | 'more' | 'refresh';
let retryMode: LoadMode = 'search';
let offset = 0;

async function load(mode: LoadMode = 'search') {
	if (busy.value || editing.value) return;
	busy.value = true;
	failed.value = false;
	more.value = false;
	if (mode !== 'more') {
		active.value = '';
		if (mode === 'search') {
			rows.value = [];
			filter = query.value.trim();
			offset = 0;
		}
		loading.value = !rows.value.length;
	}
	try {
		// A review can move a work between queues. Refresh the loaded range without collapsing the list.
		const end = mode === 'refresh' ? Math.max(offset, 20) : offset + 20;
		let start = mode === 'more' ? offset : 0;
		const items = new Map((mode === 'more' ? rows.value : []).map(row => [row.work.id, row]));
		while (start < end) {
			const size = Math.min(end - start, 49);
			const data = await misskeyApi('admin/work-links', { state: state.value === 'offline' ? 'single' : state.value, hidden: state.value === 'offline', query: filter, limit: size + 1, offset: start });
			for (const row of data.slice(0, size)) items.set(row.work.id, row);
			start += Math.min(data.length, size);
			more.value = data.length > size;
			if (!more.value) break;
		}
		offset = start;
		rows.value = [...items.values()];
	} catch {
		if (mode === 'refresh') rows.value = [];
		retryMode = mode;
		failed.value = true;
	} finally {
		loading.value = busy.value = false;
	}
}

function refresh() {
	editing.value = '';
	void load('refresh');
}

async function visibility(row: Row) {
	if (busy.value || editing.value) return;
	busy.value = true;
	try {
		const title = label(row.work);
		const { canceled } = await os.confirm({
			type: 'warning', plainText: true, danger: !row.hidden, okText: row.hidden ? kp.restoreWork : kp.withdraw,
			text: row.hidden ? i18n.tsx._kuping.restoreConfirm({ title }) : i18n.tsx._kuping.withdrawConfirm({ title }),
		});
		if (canceled) return;
		await misskeyApi('admin/update-work', { workId: row.work.id, revision: row.revision, hidden: !row.hidden });
		os.success();
	} catch (error) {
		const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
		await os.alert({ type: 'error', text: code === 'WORK_RESTRICTED' ? kp.restricted : code === 'WORK_SOURCE_UNAVAILABLE' ? kp.sourceCheckFailed : code === 'WORK_CHANGED' ? kp.stale : i18n.ts.tryAgain });
	} finally {
		busy.value = false;
	}
	await load('refresh');
}

function choose(row: Row) {
	active.value = active.value === row.work.id ? '' : row.work.id;
	results.value = undefined;
	term.value = row.work.title.trim();
}

watch(term, () => results.value = undefined);

// Keep season, edition, platform and unknown fields visible when comparing candidates.
function reviewInfo(work: Row['work']) {
	const summary: string[] = [];
	const credits: string[] = [];
	for (const field of (work.mediaInfo ?? '').split(' · ')) {
		if (/^(主演|编剧|导演)[：:]/.test(field)) credits.push(field);
		else if (field) summary.push(field);
	}
	return { summary: summary.join(' · '), details: [...credits, work.aliases].filter(Boolean).join(' · ') };
}

function label(work: Row['work']) {
	return [work.title, work.categoryName, reviewInfo(work).summary, work.year || '', work.total ? i18n.tsx._kuping.episodes({ n: work.total }) : '', work.sourceUrl ? (work.sourceUrl.startsWith('https://bgm.tv/') ? 'Bangumi' : 'NeoDB') : ''].filter(Boolean).join(' · ');
}

async function find(row: Row) {
	if (busy.value || !term.value.trim()) return;
	busy.value = true;
	try {
		results.value = undefined;
		const data = await misskeyApi('works/search', { query: term.value.trim(), category: row.work.category });
		results.value = data.filter(work => work.id !== row.work.id && work.category === row.work.category);
	} catch {
		await os.alert({ type: 'error', text: i18n.ts.tryAgain });
	} finally {
		busy.value = false;
	}
}

async function review(row: Row, target: Row['work'], action: 'linked' | 'separate') {
	if (busy.value || editing.value) return;
	busy.value = true;
	try {
		const { canceled } = await os.confirm({
			type: 'warning', plainText: true, okText: action === 'linked' ? kp.link : kp.split,
			text: action === 'linked' ? i18n.tsx._kuping.linkConfirm({ from: label(row.work), to: label(target) }) : i18n.tsx._kuping.splitConfirm({ title: label(row.work) }),
		});
		if (canceled) return;
		await misskeyApi('admin/review-work-link', { workId: row.work.id, targetId: target.id, previousId: row.target?.id, expected: row.state, action });
		os.success();
	} catch {
		await os.alert({ type: 'error', text: kp.conflict });
	} finally {
		busy.value = false;
	}
	await load('refresh');
}

watch(state, () => load(), { immediate: true });
definePage(() => ({ title: kp.links, icon: 'ti ti-file-settings' }));
</script>

<style lang="scss" module>
@use "./search.module.scss" as *;

.page { --MI_SPACER-w: 920px; --MI_SPACER-min: 12px; }
.card {
	padding: var(--MI-adminCardPadding);
	overflow-wrap: anywhere;
	border: 1px solid var(--MI_THEME-divider);
	border-radius: var(--MI-radius);
}
.help { font-size: var(--MI-captionSize); color: var(--MI_THEME-muted); line-height: 1.6; }
.tabs {
	padding: 6px;
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	> button {
		flex: 1 1 0;
		min-width: 3em;
		font-size: .94em;
		overflow-wrap: anywhere;
		min-height: 44px;
		border-radius: 20px;
		&[aria-pressed=true] {
			background: var(--MI_THEME-accentedBg);
			color: var(--MI_THEME-accent);
			font-weight: 700;
		}
	}
}
.metadata {
	grid-column: 1 / -1;
	summary { color: var(--MI_THEME-accent); cursor: pointer; padding-block: 6px; }
}
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 14px; }
.item {
	display: grid;
	grid-template-columns: 72px minmax(0, 1fr);
	gap: 4px 14px;
	align-content: start;
	align-items: center;
	line-height: 1.65;
	small, strong { display: block; }
	small { font-size: var(--MI-captionSize); line-height: 1.55; color: var(--MI_THEME-muted); }
}
</style>
