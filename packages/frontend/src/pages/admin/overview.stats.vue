<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<section :class="$style.summary">
	<header>
		<div>
			<strong>{{ i18n.ts._communityGuide.stats }}</strong>
			<small>{{ i18n.ts._communityPanel.localTotals }}</small>
		</div>
		<button type="button" class="_button" :aria-label="i18n.ts.reload" :title="i18n.ts.reload" :aria-disabled="loading || loadingTotals" @click="refresh()">
			<MkLoading v-if="loading || loadingTotals" inline em aria-hidden="true"/>
			<i v-else class="ti ti-refresh" aria-hidden="true"></i>
		</button>
		<span :class="$style.status" role="status">{{ refreshStatus }}</span>
	</header>
	<small v-if="(totalsInterrupted && totals) || (interrupted && week)" role="alert">{{ i18n.ts._viewFeedback.staleSnapshot }}</small>
	<dl :class="$style.totals" :aria-busy="loadingTotals">
		<div>
			<dt><i class="ti ti-users" aria-hidden="true"></i>{{ i18n.ts._charts.usersTotal }}</dt>
			<dd>{{ totals?.users.toLocaleString() ?? '—' }}</dd>
		</div>
		<div>
			<dt><i class="ti ti-notes" aria-hidden="true"></i>{{ i18n.ts._charts.notesTotal }}</dt>
			<dd>{{ totals?.notes.toLocaleString() ?? '—' }}</dd>
			<small>{{ i18n.ts._communityPanel.postsIncluded }}</small>
		</div>
	</dl>
	<button v-if="!loadingTotals && !totals" type="button" class="_textButton" @click="loadTotals">{{ i18n.ts._viewFeedback.failed }} · {{ i18n.ts.retry }}</button>
	<div :class="$style.period">
		<div>
			<strong>{{ labels.live }}</strong>
			<small v-if="week">{{ week.start }} – {{ week.end }}</small>
		</div>
		<MkA class="_link" to="/admin/community-pulse">{{ labels.title }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
	</div>
	<MkError v-if="failed && !week" @retry="load(true)"/>
	<MkLoading v-else-if="week === undefined || (loading && !week)"/>
	<small v-else-if="!week" role="status">{{ i18n.ts.nothing }}</small>
	<template v-else>
		<div :class="$style.grid">
			<div v-for="item in cards" :key="item.title" :class="$style.card">
				<span><i :class="item.icon" aria-hidden="true"></i>{{ item.title }}</span>
				<div><b>{{ item.data.value }}</b> <small>{{ item.data.fraction }}</small></div>
			</div>
		</div>
		<small v-if="cards.some(item => item.data.value === '—')">{{ labels.privacy }}</small>
	</template>
</section>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref, shallowRef } from 'vue';
import { loadPulse } from './load-pulse.js';
import { isInterruptedRead, useRetryRead } from './retry-read.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { metric } from '@/utility/community-comparison.js';
import type { Period } from '@/utility/community-comparison.js';
import { i18n } from '@/i18n.js';

const labels = i18n.ts._communityPulse;
const week = shallowRef<Period | null>();
const failed = ref(false);
const interrupted = ref(false);
const totalsInterrupted = ref(false);
const loading = ref(false);
const cards = computed(() => {
	const row = week.value;
	if (!row) return [];
	return [
		{ title: row.localSignups == null ? labels.signups : labels.localSignups, icon: 'ti ti-address-book', data: metric(row.localSignups ?? row.signups) },
		{ title: labels.activation, icon: 'ti ti-user-bolt', data: metric(row.activated, row.mature) },
		{ title: labels.answer, icon: 'ti ti-message-check', data: metric(row.answered, row.first) },
		{ title: labels.reading, icon: 'ti ti-calendar-check', data: metric(row.read, row.eligible) },
	];
});

async function load(fresh = false) {
	if (loading.value) return;
	loading.value = true;
	interrupted.value = false;
	failed.value = false;
	try {
		// Two completed comparison periods precede the current Shanghai week.
		const rows = await loadPulse(fresh);
		week.value = rows[2] ?? null;
		failed.value = rows.length > 0 && !week.value;
	} catch (error) {
		interrupted.value = isInterruptedRead(error);
		if (!interrupted.value) week.value = null;
		failed.value = true;
	} finally {
		loading.value = false;
	}
}

const totals = shallowRef<{ users: number; notes: number } | null>(null);
const loadingTotals = ref(false);
const refreshed = ref(false);
const refreshStatus = computed(() => {
	if (!refreshed.value) return '';
	if (loading.value || loadingTotals.value) return i18n.ts.refreshing;
	return failed.value || totalsInterrupted.value || !totals.value ? i18n.ts._viewFeedback.failed : i18n.ts._viewFeedback.ok;
});

async function loadTotals() {
	if (loadingTotals.value) return;
	loadingTotals.value = true;
	totalsInterrupted.value = false;
	try {
		// usersCount and notesCount also include remote accounts and posts.
		const { originalUsersCount: users, originalNotesCount: notes } = await misskeyApi('stats', {}, undefined, AbortSignal.timeout?.(30000));
		// A signed-in administrator implies at least one local user. Charts
		// can return an all-zero sample before the first aggregation.
		totals.value = Number.isSafeInteger(users) && users > 0 && Number.isSafeInteger(notes) && notes >= 0 ? { users, notes } : null;
	} catch (error) {
		totalsInterrupted.value = isInterruptedRead(error);
		if (!totalsInterrupted.value) totals.value = null;
	} finally {
		loadingTotals.value = false;
	}
}

function refresh(retryOnly = false) {
	if (!retryOnly && (loading.value || loadingTotals.value)) return;
	refreshed.value = true;
	if (!retryOnly || totalsInterrupted.value) void loadTotals();
	if (!retryOnly || interrupted.value) void load(true);
}

useRetryRead(() => interrupted.value || totalsInterrupted.value, () => void refresh(true));
onMounted(loadTotals);
onMounted(load);
</script>

<style lang="scss" module>
.status {
	position: absolute;
	width: 1px;
	height: 1px;
	overflow: hidden;
	clip-path: inset(50%);
}

.summary {
	header, header > div, .period, .period > div {
		display: flex;
		align-items: center;
		gap: 6px 12px;
		flex-wrap: wrap;
	}

	header { flex-wrap: nowrap; }
	header strong, .period strong { font-size: var(--MI-sectionTitle); color: var(--home-ink, var(--MI_THEME-fg)); }
	header button {
		margin-inline-start: auto;
		flex: 0 0 44px;
		height: 44px;
		border-radius: 50%;
		color: var(--MI_THEME-accent);
		&[aria-disabled=true] { cursor: wait; }
		&[aria-disabled=false]:hover, &:focus-visible { background: var(--MI_THEME-accentedBg); }
	}

	.period {
		justify-content: space-between;
		@container adminForm (max-width: 26rem) {
			flex-wrap: nowrap;
			> div { flex-direction: column; align-items: start; gap: 2px; }
			a { flex: none; }
		}
		a { font-size: .94rem; display: inline-flex; align-items: center; gap: 4px; min-height: 44px; margin-inline-start: auto; }
	}
	small { color: var(--home-muted, var(--MI_THEME-fg)); font-size: var(--MI-captionSize); line-height: 1.5; }
}

.totals {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 10px;
	margin: 4px 0 12px;

	> div {
		padding: 14px;
		border-radius: 12px;
		background: var(--MI_THEME-accentedBg);
		overflow-wrap: anywhere;
	}

	dt { display: flex; gap: 6px; align-items: center; }
	i { font-size: 1.2rem; color: var(--MI_THEME-accent); }
	dd { margin: 6px 8px 0 0; display: inline-block; font-weight: 700; font-size: 1.65rem; font-variant-numeric: tabular-nums; }
	small { display: inline-block; }
	@container adminForm (max-width: 440px) {
		> div { padding: 11px 10px; }
		dd { display: block; font-size: 1.45rem; }
	}
}

.period { border-top: 1px solid var(--MI_THEME-divider); padding-top: 4px; margin-top: 6px; }

.grid {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	margin: 8px 0;
	gap: 10px;
	@container adminForm (min-width: 690px) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}

.card {
	display: flex;
	flex-direction: column;
	justify-content: space-between;
	padding: 12px;
	border-radius: 12px;
	background: var(--MI_THEME-bg);
	overflow-wrap: anywhere;
	span { display: flex; align-items: center; gap: 6px; font-size: .92rem; text-wrap: balance; }
	i { color: var(--MI_THEME-accent); font-size: 1.15rem; }
	div { margin-top: 5px; font-variant-numeric: tabular-nums; }
	b { font-size: 1.38rem; }
	small { display: inline-block; }
	@container adminForm (max-width: 380px) { padding: 10px 8px; }
}

@container adminForm (width < 25rem) {
	.grid { grid-template-columns: minmax(0, 1fr); gap: 6px; }
	.card { flex-direction: row; align-items: center; flex-wrap: wrap; gap: 4px 8px; padding: 8px 12px; }
	.card div { margin: 0 0 0 auto; }
}

@container adminForm (width < 22rem) {
	.totals { grid-template-columns: minmax(0, 1fr); }
	.totals > div {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px 8px;
	}
	.totals dd { margin: 0 0 0 auto; }
	.totals small { flex-basis: 100%; }
}
</style>
