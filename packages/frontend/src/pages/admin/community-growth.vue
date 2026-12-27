<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<section :class="$style.root">
	<div :class="$style.head">
		<div :class="$style.modes">
			<button v-for="item in modes" :key="item.key" type="button" class="_button" :aria-pressed="mode === item.key" @click="mode = item.key">{{ item.label }}</button>
		</div>
		<div :class="$style.switch">
			<button v-for="n in spans" :key="n" type="button" class="_button" :aria-pressed="span === n" @click="span = n">{{ n === 7 ? labels.lastWeek : labels.lastMonth }}</button>
		</div>
	</div>
	<dl :class="$style.figures">
		<div v-for="item in figures" :key="item.label">
			<dt>{{ item.label }}</dt>
			<dd>{{ fmt(item.value) }}</dd>
		</div>
	</dl>
	<div :class="$style.row">
		<small>{{ date(days[0].day) }} – {{ date(yesterday.day) }} · {{ labels.timeZone }}</small>
		<small v-if="mode === 'visitors' && summary.coverageDays < span">{{ labels.coverage }} {{ summary.coverageDays }} / {{ span }}</small>
	</div>
	<div :class="$style.plot">
		<div v-for="level in [1, 0.5, 0]" :key="level" :class="$style.gridLine" :style="{ bottom: level * 100 + '%' }" aria-hidden="true"><span>{{ fmt(max * level) }}</span></div>
		<div
			role="slider" tabindex="0" :class="[$style.columns, { [$style.week]: span === 7 }]" :aria-label="mode === 'signups' ? labels.newDaily : labels.activeDaily"
			:aria-valuemin="1" :aria-valuemax="span" :aria-valuenow="index + 1" :aria-valuetext="description"
			@keydown.left.prevent="select(index - 1)" @keydown.down.prevent="select(index - 1)"
			@keydown.right.prevent="select(index + 1)" @keydown.up.prevent="select(index + 1)"
			@keydown.home.prevent="select(0)" @keydown.end.prevent="select(span - 1)"
		>
			<div
				v-for="(day, i) in days" :key="day.day" :class="[$style.column, { [$style.chosen]: i === index, [$style.noRecord]: day[mode] == null }]"
				aria-hidden="true" @pointerenter="select(i)" @pointerdown="select(i)"
			>
				<div :class="$style.bar" :style="{ height: (day[mode] ?? 0) / max * 100 + '%' }">
					<span v-if="span === 7 || i === index">{{ fmt(day[mode]) }}</span>
				</div>
				<small v-if="span === 7 || [1, 8, 15, 22, 28].includes(i)">{{ date(day.day) }}</small>
			</div>
		</div>
	</div>
	<div :class="$style.row">
		<small :class="$style.selection">{{ description }}</small>
		<MkA v-if="compact" class="_link" to="/admin/community-pulse">{{ labels.title }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
		<button v-else type="button" class="_textButton" :aria-expanded="expanded" @click="expanded = !expanded">
			{{ labels.dailyTable }} <i :class="expanded ? 'ti ti-chevron-up' : 'ti ti-chevron-down'" aria-hidden="true"></i>
		</button>
	</div>
	<table v-if="expanded && !compact" :class="$style.table">
		<thead><tr><th scope="col">{{ labels.dateLabel }}</th><th scope="col">{{ labels.localSignups }}</th><th scope="col">{{ labels.distinct }}</th></tr></thead>
		<tbody>
			<tr v-for="day in reversed" :key="day.day">
				<th scope="row">{{ day.day }}</th><td>{{ fmt(day.signups) }}</td><td>{{ fmt(day.visitors) }}</td>
			</tr>
		</tbody>
	</table>
	<template v-if="!compact">
		<div :class="[$style.row, $style.divide]">
			<h3><i class="ti ti-activity" aria-hidden="true"></i> {{ labels.activity }}</h3>
			<small>{{ labels.coverage }} {{ summary.coverageDays }} / {{ span }}</small>
		</div>
		<dl :class="$style.figures">
			<div><dt>{{ labels.distinct }}</dt><dd>{{ fmt(summary.visitors) }}</dd></div>
			<div><dt>{{ labels.readers }}</dt><dd>{{ fmt(summary.readers) }}</dd></div>
			<div><dt>{{ labels.repeats }}</dt><dd>{{ fmt(summary.repeatVisitors) }}</dd></div>
		</dl>
		<div :class="[$style.row, $style.divide]">
			<h3><i class="ti ti-calendar-repeat" aria-hidden="true"></i> {{ labels.newcomers }}</h3>
		</div>
		<dl :class="[$style.figures, $style.rates]">
			<div v-for="r in retention" :key="r.label">
				<dt>{{ r.label }}</dt>
				<dd>{{ r.data.value }}</dd>
				<small>{{ r.data.fraction }}</small>
				<small v-if="r.missing">{{ labels.missing }} {{ r.missing }}</small>
			</div>
		</dl>
		<small>{{ labels.returnHint }}</small>
		<small>{{ labels.observed }}</small>
		<details :class="$style.rules">
			<summary>{{ labels.rules }}</summary>
			<p>{{ labels.scope }}</p>
			<p>{{ labels.visitsHint }}</p>
		</details>
	</template>
</section>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import { i18n } from '@/i18n.js';
import { metric } from '@/utility/community-comparison.js';
import type { Period } from '@/utility/community-comparison.js';

const props = defineProps<{ growth: NonNullable<Period['growth']>; compact?: boolean }>();
const labels = i18n.ts._communityPulse;
const modes = [{ key: 'signups', label: labels.newDaily }, { key: 'visitors', label: labels.activeDaily }] as const;
const spans = [7, 30] as const;
const mode = ref<typeof modes[number]['key']>('signups');
const span = ref<typeof spans[number]>(7);
const selectedDay = ref('');
const expanded = ref(false);
const summary = computed(() => span.value === 7 ? props.growth.week : props.growth.month);
const days = computed(() => props.growth.daily.slice(-span.value - 1, -1));
const reversed = computed(() => days.value.slice().reverse());
const today = computed(() => props.growth.daily[props.growth.daily.length - 1]);
const yesterday = computed(() => days.value[days.value.length - 1]);
const max = computed(() => Math.ceil(Math.max(2, ...days.value.map(d => d[mode.value] ?? 0)) / 2) * 2);
const index = computed(() => {
	const i = days.value.findIndex(d => d.day === selectedDay.value);
	return i < 0 ? days.value.length - 1 : i;
});
const figures = computed(() => {
	const newUsers = mode.value === 'signups';
	const total = newUsers ? (span.value === 7 ? labels.weekNew : labels.monthNew) : (span.value === 7 ? labels.weekActive : labels.monthActive);
	return [
		{ label: newUsers ? labels.todayNew : labels.todayActive, value: today.value[mode.value] },
		{ label: newUsers ? labels.yesterdayNew : labels.yesterdayActive, value: yesterday.value[mode.value] },
		{ label: total, value: summary.value[mode.value] },
	];
});
const retention = computed(() => summary.value.retention.map(r => ({
	label: r.offset === 1 ? labels.dayOne : r.offset === 3 ? labels.dayThree : labels.daySeven,
	data: metric(r.opened, r.eligible), missing: r.missing,
})));
const description = computed(() => {
	const d = days.value[index.value];
	return [date(d.day), labels.localSignups + ' ' + fmt(d.signups), labels.distinct + ' ' + fmt(d.visitors)].join(' · ');
});

function fmt(value: number | null) {
	return value?.toLocaleString() ?? '—';
}

function select(i: number) {
	if (days.value[i]) selectedDay.value = days.value[i].day;
}

function date(iso: string) {
	return iso.slice(5).replace('-', '/');
}
</script>

<style module lang="scss">
.root {
	min-width: 0;
	container-type: inline-size;
	font-variant-numeric: tabular-nums;
	--subtle: var(--home-muted, var(--MI_THEME-fg));
	small { display: block; font-size: .88rem; color: var(--subtle); line-height: 1.6; }
	button:focus-visible, [role=slider]:focus-visible { outline: 2px solid var(--MI_THEME-accent); outline-offset: 3px; }
}

.head, .row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 4px 10px;
	button, a { min-height: 40px; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 4px; font-size: .93rem; }
}

.head { margin-bottom: 6px; }
.modes, .switch {
	display: flex;
	align-items: center;
	button { min-height: 42px; font-weight: 600; }
	button[aria-pressed=true] { color: var(--MI_THEME-accent); }
}

.modes {
	gap: 16px;
	button { font-size: 1.06rem; color: var(--subtle); white-space: normal; }
	button[aria-pressed=true] { box-shadow: inset 0 -3px var(--MI_THEME-accent); }
}

.switch {
	background: var(--MI_THEME-bg);
	border-radius: 24px;
	button { padding: 0 14px; border-radius: inherit; }
	button[aria-pressed=true] { background: var(--MI_THEME-accentedBg); }
}

.figures {
	margin: 12px 0;
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 8px;
	> div { border-radius: 12px; background: var(--MI_THEME-bg); padding: 12px 16px; overflow-wrap: anywhere; }
	dt { font-size: .93rem; color: var(--subtle); }
	dd { margin: 4px 0 0; font-size: 1.5rem; font-weight: 700; }
}

.plot {
	position: relative;
	white-space: nowrap;
	margin: 32px 10px 30px 36px;
	height: 136px;
}

.gridLine {
	position: absolute;
	width: 100%;
	border-top: 1px dashed var(--MI_THEME-divider);
	span { position: absolute; right: calc(100% + 8px); transform: translateY(-50%); font-size: .82rem; color: var(--subtle); }
}

.columns {
	position: absolute;
	inset: 0;
	display: flex;
	align-items: stretch;
}

.column {
	position: relative;
	flex: 1;
	display: flex;
	justify-content: center;
	align-items: end;
	cursor: pointer;
	> small { position: absolute; top: calc(100% + 6px); white-space: nowrap; font-size: .82rem; }
}

.bar {
	position: relative;
	background: color-mix(in srgb, var(--MI_THEME-accent) 48%, transparent);
	border-radius: 6px 6px 0 0;
	width: min(58%, 44px);
	span { position: absolute; left: 50%; bottom: calc(100% + 5px); transform: translateX(-50%); font-size: .9rem; }
}

.noRecord {
	background: repeating-linear-gradient(135deg, transparent 0 5px, var(--MI_THEME-divider) 5px 6px);
}

.chosen {
	.bar { background: var(--MI_THEME-accent); }
	span, small { color: var(--MI_THEME-accent); font-weight: 700; }
}

.selection::before {
	content: '';
	display: inline-block;
	width: 8px;
	height: 8px;
	margin-inline-end: 6px;
	border-radius: 50%;
	background: var(--MI_THEME-accent);
}

.divide { border-top: 1px solid var(--MI_THEME-divider); padding-top: 16px; margin-top: 8px; }
.rates dd { color: var(--MI_THEME-accent); }
.rules {
	margin-top: 10px;
	summary { display: flex; align-items: center; min-height: 40px; color: var(--MI_THEME-accent); }
	summary::before { content: '▸'; margin-right: 6px; }
	&[open] summary::before { transform: rotate(90deg); }
}

.table {
	width: 100%;
	border-collapse: collapse;
	td, th { padding: 8px 4px; border-bottom: 1px solid var(--MI_THEME-divider); text-align: end; }
	th:first-child { text-align: start; font-weight: 500; }
}

@container (max-width: 520px) {
	.figures {
		gap: 6px;
		> div { padding: 10px 8px; }
		dd { font-size: 1.32rem; }
	}
	.plot { height: 105px; margin-left: 26px; }
	.modes { gap: 12px; button { font-size: 1rem; } }
	.switch button { padding: 0 10px; }
	.column > small { font-size: .75rem; }
}

@container (max-width: 310px) {
	.columns.week .column:nth-child(even) > small { display: none; }
	.head { justify-content: center; }
	.figures dt { font-size: .86rem; }
}
</style>
