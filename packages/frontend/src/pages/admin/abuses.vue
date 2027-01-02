<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions">
	<div v-if="iAmModerator" class="_spacer _gaps" style="--MI_SPACER-w: 860px;">
		<section class="_panel _gaps" :class="$style.overview" :aria-label="labels.panel">
			<div :class="$style.heading">
				<h2>{{ labels.panel }}</h2>
				<MkA v-if="iAmAdmin" to="/admin/abuse-report-notification-recipient" class="_link">{{ i18n.ts._communityPanel.recipients }}</MkA>
			</div>
			<div :class="$style.tasks">
				<button
					v-for="item in tasks" :key="item.key" type="button" class="_button"
					:aria-pressed="state === item.key" @click="selectQueue(item.key)"
				>
					<i :class="item.icon" aria-hidden="true"></i>
					<b>{{ item.count ?? '—' }}</b>
					<span>{{ item.title }}</span>
				</button>
			</div>
			<div v-if="failed" class="_buttons" role="alert">
				{{ labels.summaryError }}
				<MkButton small rounded @click="refresh">{{ i18n.ts.retry }}</MkButton>
			</div>
			<details v-if="summary" :class="$style.history">
				<summary>
					<strong>{{ labels.statistics }}</strong>
					<small>{{ i18n.tsx._communityModeration.reviewCount({ total: summary.reviewed, changed: summary.changed }) }}</small>
				</summary>
				<div :class="$style.stats">
					<div><b>{{ summary.resolved }}</b>{{ labels.resolved }}</div>
					<div><b>{{ durationLabel(summary.averageSeconds) }}</b>{{ labels.processingTime }}</div>
					<div><b>{{ changeRate(summary.changed, summary.reviewed) }}</b>{{ labels.changeRate }}</div>
				</div>
				<small :class="$style.hint">{{ labels.statsHint }}</small>
			</details>
		</section>

		<div class="_panel _gaps_s" :class="$style.controls">
			<div :class="$style.heading">
				<h2>{{ expanded ? i18n.ts.filter : stateDef.find(item => item.value === state)?.label }}</h2>
				<button type="button" class="_button" :class="$style.toggle" :aria-expanded="expanded" @click="expanded = !expanded">
					<i class="ti ti-filter" aria-hidden="true"></i>{{ expanded ? i18n.ts._communityPanel.collapseFilters : i18n.ts.filter }}
				</button>
			</div>
			<div v-if="selectedFilters.length" :class="$style.heading">
				<small v-if="!expanded" :class="$style.filters">{{ selectedFilters.join(' · ') }}</small>
				<button type="button" class="_textButton" @click="resetOrigins">{{ i18n.ts.reset }}</button>
			</div>
			<div v-if="expanded" :class="$style.inputs">
				<MkSelect v-model="state" :items="stateDef">
					<template #label>{{ i18n.ts.state }}</template>
				</MkSelect>
				<MkSelect v-model="targetUserOrigin" :items="targetUserOriginDef">
					<template #label>{{ labels.targetSource }}</template>
				</MkSelect>
				<MkSelect v-model="reporterOrigin" :items="reporterOriginDef">
					<template #label>{{ labels.reporterSource }}</template>
				</MkSelect>
			</div>
			<small v-if="expanded || paginator.items.value.length" :class="$style.hint">{{ labels.rules }}</small>
		</div>

		<MkPagination :paginator="paginator">
			<template #empty><MkResult type="empty" :text="labels.empty"/></template>
			<template #default="{items}">
				<div class="_gaps">
					<XAbuseReport v-for="report in items" :key="report.id + ':' + report.resolved + ':' + (report.reviewedAt ?? '')" :report="report" @resolved="resolved"/>
				</div>
			</template>
		</MkPagination>
	</div>
	<MkResult v-else type="error" :text="i18n.ts.permissionDeniedError"/>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, ref, markRaw, onActivated, onMounted, onDeactivated } from 'vue';
import type { entities } from 'misskey-js';
import MkSelect from '@/components/MkSelect.vue';
import MkPagination from '@/components/MkPagination.vue';
import XAbuseReport from '@/components/MkAbuseReport.vue';
import { i18n } from '@/i18n.js';
import { iAmAdmin, iAmModerator } from '@/i.js';
import { definePage } from '@/page.js';
import { useMkSelect } from '@/composables/use-mkselect.js';
import MkButton from '@/components/MkButton.vue';
import { Paginator } from '@/utility/paginator.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { durationLabel, changeRate } from '@/utility/abuse-report.js';
import { globalEvents } from '@/events.js';

const labels = i18n.ts._communityModeration;
const summary = ref<entities.AdminAbuseReportSummaryResponse | null>(null);
const failed = ref(false);
const tasks = computed(() => [
	{ key: 'unresolved', title: labels.pending, count: summary.value?.unresolved, icon: 'ti ti-inbox' },
	{ key: 'reviewable', title: labels.reviewable, count: summary.value?.reviewable, icon: 'ti ti-checks' },
] as const);

const { model: state, def: stateDef } = useMkSelect({
	items: [
		{ label: labels.pending, value: 'unresolved' },
		{ label: labels.reviewable, value: 'reviewable' },
		{ label: labels.resolved, value: 'resolved' },
		{ label: labels.reviewed, value: 'reviewed' },
		{ label: labels.changed, value: 'changed' },
		{ label: i18n.ts.all, value: 'all' },
	],
	initialValue: 'unresolved',
});
const origins = [
	{ label: i18n.ts.all, value: 'combined' },
	{ label: i18n.ts._communityPanel.localOrigin, value: 'local' },
	{ label: i18n.ts._communityPanel.remoteOrigin, value: 'remote' },
] as const;
const { model: reporterOrigin, def: reporterOriginDef } = useMkSelect({ items: [...origins], initialValue: 'combined' });
const { model: targetUserOrigin, def: targetUserOriginDef } = useMkSelect({ items: [...origins], initialValue: 'combined' });

const expanded = ref(false);
const selectedFilters = computed(() => [
	targetUserOrigin.value !== 'combined' && labels.targetSource + ' · ' + origins.find(item => item.value === targetUserOrigin.value)?.label,
	reporterOrigin.value !== 'combined' && labels.reporterSource + ' · ' + origins.find(item => item.value === reporterOrigin.value)?.label,
].filter(Boolean));

const paginator = markRaw(new Paginator('admin/abuse-user-reports', {
	limit: 10,
	computedParams: computed(() => ({
		state: state.value,
		reporterOrigin: reporterOrigin.value,
		targetUserOrigin: targetUserOrigin.value,
	})),
}));

let generation = 0;
let active = false;

async function refresh() {
	if (!iAmModerator) return;
	const current = ++generation;
	try {
		const result = await misskeyApi('admin/abuse-report/summary', {});
		if (current !== generation) return;
		summary.value = result;
		failed.value = false;
	} catch {
		if (current !== generation) return;
		failed.value = true;
		summary.value = null;
	}
	if (summary.value) globalEvents.emit('abuseReportCount', summary.value.unresolved);
}

function activate() {
	if (active) return;
	active = true;
	void refresh();
}

onMounted(activate);
onActivated(activate);
onDeactivated(() => { active = false; });

function selectQueue(key: 'unresolved' | 'reviewable') {
	expanded.value = false;
	resetOrigins();
	state.value = key;
}

function resetOrigins() {
	reporterOrigin.value = 'combined';
	targetUserOrigin.value = 'combined';
}

async function resolved(reportId: string) {
	void refresh();
	if (state.value === 'unresolved' || state.value === 'reviewable') {
		paginator.removeItem(reportId);
		if (paginator.items.value.length === 0) void paginator.reload();
		return;
	}

	// Keep other open forms mounted, including any unsaved reasons.
	const current = paginator.items.value.find(item => item.id === reportId);
	if (!current) return;
	const reports = await misskeyApi('admin/abuse-user-reports', { reportId }).catch(() => null);
	if (!reports || !paginator.items.value.includes(current)) return;
	const [updated] = reports;
	if (updated) {
		paginator.updateItem(reportId, () => updated);
	} else {
		paginator.removeItem(reportId);
	}
}

const headerActions = computed(() => iAmModerator ? [{
	icon: 'ti ti-refresh',
	text: i18n.ts.reload,
	handler: () => {
		void paginator.reload();
		void refresh();
	},
}] : []);

definePage(() => ({
	title: labels.queue,
	icon: 'ti ti-exclamation-circle',
}));
</script>

<style module lang="scss">
@use "./filter-toggle.module.scss" as *;

.filters {
	color: var(--MI_THEME-accent);
}

.overview, .controls {
	padding: var(--MI-adminCardPadding);
	border: 1px solid var(--MI_THEME-divider);

	small { font-size: var(--MI-captionSize); }

	h2 {
		font-size: var(--MI-sectionTitle);
		margin: 0;
	}
}

.history {
	summary { cursor: pointer; line-height: 2; }
	small { margin-inline-start: 6px; }
	.stats { margin-block: 10px; }
}

.heading {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
}

.hint, .heading small {
	color: var(--MI_THEME-muted);
	line-height: 1.55;
}

.tasks, .stats {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(28%, 120px), 1fr));
	gap: 8px;
}

.tasks {
	grid-template-columns: repeat(2, minmax(0, 1fr));

	button {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-wrap: wrap;
		min-height: 52px;
		padding: 8px 4px;
		border-radius: 14px;
		background: var(--MI_THEME-bg);
		gap: 6px;
		font-size: .9em;
		overflow-wrap: anywhere;
		text-align: center;

		i {
			font-size: 1.3em;
		}

		b {
			order: 1;
			font-size: 1.25em;
		}

		&[aria-pressed=true] {
			background: var(--MI_THEME-accentedBg);
			box-shadow: inset 0 0 0 1px var(--MI_THEME-accent);
		}

		&:hover:not([aria-pressed=true]) {
			background: var(--MI_THEME-panelHighlight);
			text-decoration: none;
		}
	}
}

.stats {
	text-align: center;
	font-size: .89em;

	b {
		display: block;
		font-size: 1.3em;
		margin-bottom: 4px;
	}

	> div + div {
		border-left: 1px solid var(--MI_THEME-divider);
	}
}

.inputs {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 10px;
}

@media (max-width: 520px) {
	.inputs {
		grid-template-columns: repeat(2, minmax(0, 1fr));

		> :first-child {
			grid-column: 1 / -1;
		}
	}
}
</style>
