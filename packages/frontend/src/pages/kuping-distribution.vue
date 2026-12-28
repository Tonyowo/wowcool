<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.chart" role="group" :aria-label="kp.histogram">
	<div :class="[$style.row, $style.legend]">
		<span>{{ kp.ratingBand }}</span><span></span><span>{{ kp.ratingVotes }}</span><span>{{ kp.ratingShare }}</span>
	</div>
	<div v-for="row in rows" :key="row.label" :class="$style.row">
		<span>{{ row.label }}</span>
		<progress :value="row.votes" :max="ratings.count" :aria-label="row.label" :title="i18n.tsx._kuping.voters({ n: row.votes })"></progress>
		<span>{{ row.votes }}</span>
		<span>{{ row.percent }}%</span>
	</div>
</div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { entities } from 'misskey-js';
import { i18n } from '@/i18n.js';

const props = defineProps<{ ratings: Pick<entities.WorksRatingsResponse, 'count' | 'distribution' | 'distribution10'> }>();
const kp = i18n.ts._kuping;
const rows = computed(() => {
	const { distribution10, distribution, count } = props.ratings;
	// During a rolling deployment an older server only knows five star buckets.
	return (distribution10 ?? distribution).map((votes, i) => ({
		label: distribution10 ? (i + 0.5) + '–' + (i + 1) : (i + 1) + ' ★',
		votes,
		percent: count ? Math.round(votes * 1000 / count) / 10 : 0,
	})).reverse();
});
</script>

<style module lang="scss">
.chart {
	padding-block: 8px;
	font-variant-numeric: tabular-nums;
}
.legend {
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	margin-bottom: 3px;
}
.row {
	display: grid;
	grid-template-columns: 4em minmax(20px, 1fr) 3em 4em;
	align-items: center;
	gap: 8px;
	min-height: 23px;
	font-size: 12px;
	span:nth-last-child(-n+2) { text-align: end; min-width: 2em; }
	span:last-child { color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
	progress {
		width: 100%;
		height: 6px;
		border: 0;
		appearance: none;
		background: var(--MI_THEME-divider);
		border-radius: 6px;
		overflow: hidden;
		&::-webkit-progress-bar { background: transparent; }
		&::-webkit-progress-value { background: var(--MI_THEME-warn); border-radius: 6px; }
		&::-moz-progress-bar { background: var(--MI_THEME-warn); border-radius: 6px; }
	}
}
</style>
