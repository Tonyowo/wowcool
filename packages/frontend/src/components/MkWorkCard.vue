<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.card">
	<MkA :to="path" :class="$style.link" @click.stop>
		<template v-if="work">
			<XCover :work="work" :class="$style.cover"/>
			<div>
				<small>{{ kp.name }} · {{ work.categoryName }} {{ work.year || '' }}<template v-if="path.endsWith('?section=discussion')"> · {{ kp.discussion }}</template><template v-else-if="path.endsWith('?section=subtitles') && catalogueCategory(work.category, work.parent) !== 'game'"> · {{ i18n.ts._subtitles.title }}</template></small>
				<strong>{{ editionTitle(work) }}</strong>
				<b v-if="work.count >= minimumRatings">★ {{ work.average.toFixed(1) }}</b>
				<small>{{ work.count ? i18n.tsx._kuping.voters({ n: work.count }) : kp.noScore }}</small>
			</div>
		</template>
		<small v-else>{{ kp.name }} · {{ failed ? i18n.ts.notFound : i18n.ts.loading }}</small>
	</MkA>
	<div v-if="work" :class="$style.actions">
		<MkWorkInterest :work="work"/>
		<MkA v-if="!path.includes('?')" :to="'/works/' + work.id + '?section=discussion'" :aria-label="editionTitle(work) + ' · ' + kp.discussion" @click.stop>
			<i class="ti ti-messages" aria-hidden="true"></i> {{ kp.discussion }}
		</MkA>
	</div>
</div>
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, shallowRef, ref } from 'vue';
import type { entities } from 'misskey-js';
import MkWorkInterest from '@/components/MkWorkInterest.vue';
import { editionTitle } from '@/pages/kuping-media.js';
import XCover from '@/pages/kuping-cover.vue';
import { misskeyApi } from '@/utility/misskey-api.js';
import { catalogueCategory } from '@/utility/interest-directory.js';
import { minimumRatings } from '@/utility/work-rating-display.js';
import { i18n } from '@/i18n.js';

const props = defineProps<{ path: string; match?: entities.WorksSearchResponse[number] }>();
const emit = defineEmits<{ available: [value: boolean] }>();
let disposed = false;
onBeforeUnmount(() => {
	disposed = true;
	emit('available', false);
});
const kp = i18n.ts._kuping;
const work = shallowRef<entities.WorksSearchResponse[number] | entities.WorksShowResponse | undefined>(props.match);
const failed = ref(false);
onMounted(async () => {
	if (props.match) return;
	try {
		work.value = await misskeyApi('works/show', { workId: props.path.slice(7, 43) }, undefined, AbortSignal.timeout(12000));
		if (!disposed) emit('available', true);
	} catch {
		failed.value = true;
	}
});
</script>

<style module lang="scss">
.card {
	display: flex;
	align-items: center;
	min-height: 82px;
	padding: 10px;
	gap: 12px;
	margin-top: 8px;
	background: var(--MI_THEME-bg);
	border: 1px solid var(--MI_THEME-divider);
	border-radius: 12px;
	line-height: 1.45;
	&:has(.link:hover) { border-color: var(--MI_THEME-accent); }
	.actions {
		flex: none;
		max-width: 34%;
		display: grid;
		justify-items: center;
		a { display: flex; align-items: center; gap: 4px; min-height: 40px; color: var(--MI_THEME-accent); font-size: 13px; }
	}
}
.link {
	display: flex;
	flex: 1;
	min-width: 0;
	align-items: center;
	gap: 12px;
	&:hover { text-decoration: none; }
	> div { min-width: 0; }
	strong {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
		line-height: 1.4;
		margin: 4px 0;
	}
	small { color: var(--MI_THEME-muted); font-size: var(--MI-captionSize); overflow-wrap: anywhere; }
	b { color: color-mix(in srgb, var(--MI_THEME-fg) 42%, #f59e0b); margin-right: 8px; }
}
.cover { width: 58px; flex: none; }
</style>
