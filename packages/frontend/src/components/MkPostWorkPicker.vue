<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkModalWindow ref="dialog" :width="460" :height="510" @close="dialog?.close()" @esc="dialog?.close()" @closed="emit('closed')">
	<template #header>{{ title ?? i18n.ts._communityLayout.matchWork }}</template>
	<div :class="$style.search">
		<MkInput v-model="query" type="search" autofocus :ariaLabel="i18n.ts._kuping.search" :maxLength="120" :placeholder="i18n.ts._kuping.search">
			<template #prefix><i class="ti ti-search" aria-hidden="true"></i></template>
		</MkInput>
	</div>
	<MkLoading v-if="loading"/>
	<MkError v-else-if="failed" @retry="retry++"/>
	<MkResult v-else-if="!rows.length" type="empty" :text="i18n.ts.notFound"/>
	<button v-for="work in rows" :key="work.id" class="_button" :class="$style.work" :disabled="linkedIds?.includes(work.id)" @click="select(work)">
		<XCover :work="work" :class="$style.cover"/>
		<span>
			<strong>{{ editionTitle(work) }}</strong>
			<small>{{ workDetails(work) }}</small>
		</span>
		<strong v-if="linkedIds?.includes(work.id)" :class="$style.linked"><i class="ti ti-check" aria-hidden="true"></i> {{ i18n.ts._kuping.linked }}</strong>
		<i v-else class="ti ti-plus" aria-hidden="true"></i>
	</button>
</MkModalWindow>
</template>

<script lang="ts" setup>
import { ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import MkModalWindow from '@/components/MkModalWindow.vue';
import MkInput from '@/components/MkInput.vue';
import { editionTitle, mediaProfile } from '@/pages/kuping-media.js';
import XCover from '@/pages/kuping-cover.vue';
import { i18n } from '@/i18n.js';
import { catalogueCategory } from '@/utility/interest-directory.js';
import { misskeyApi } from '@/utility/misskey-api.js';

type Work = entities.WorksSearchResponse[number];
const props = defineProps<{ title?: string; forSubtitles?: boolean; linkedIds?: string[] }>();
const emit = defineEmits<{
	(ev: 'closed'): void;
	(ev: 'selected', work: Work): void;
}>();
const dialog = useTemplateRef('dialog');
const query = ref('');
const rows = shallowRef<Work[]>([]);
const loading = ref(false);
const failed = ref(false);
const retry = ref(0);
let selected = false;

function workDetails(work: Work) {
	const platforms = catalogueCategory(work.category, work.parent) === 'game' ? mediaProfile(work.mediaInfo ?? '', work.title).platforms.slice(0, 2) : [];
	const tag = work.tag && work.tag !== work.title && '#' + work.tag;
	return [work.categoryName, work.year, platforms.join(' / ') || tag].filter(Boolean).join(' · ');
}

function select(work: Work) {
	if (selected || props.linkedIds?.includes(work.id)) return;
	selected = true;
	emit('selected', work);
	dialog.value?.close();
}

watch([query, retry], ([input], _, cleanup) => {
	const controller = new AbortController();
	const signal = controller.signal;
	rows.value = [];
	loading.value = true;
	failed.value = false;
	const timer = window.setTimeout(async () => {
		try {
			const results = await misskeyApi('works/search', { query: input.trim(), limit: props.forSubtitles ? 36 : 12 }, undefined, signal);
			if (!signal.aborted) rows.value = props.forSubtitles
				? results.filter(work => catalogueCategory(work.category, work.parent) !== 'game').slice(0, 12)
				: results;
		} catch {
			if (!signal.aborted) failed.value = true;
		} finally {
			if (!signal.aborted) loading.value = false;
		}
	}, input ? 240 : 0);
	cleanup(() => {
		window.clearTimeout(timer);
		controller.abort();
	});
}, { immediate: true });
</script>

<style lang="scss" module>
.search {
	position: sticky;
	top: 0;
	z-index: 1;
	background: var(--MI_THEME-panel);
	padding: 14px 18px;
}
.work {
	display: flex;
	align-items: center;
	width: 100%;
	gap: 14px;
	padding: 10px 20px;
	text-align: start;
	&:enabled:hover, &:focus-visible { background: var(--MI_THEME-accentedBg); }
	span { flex: 1; overflow-wrap: anywhere; }
	small { display: block; margin-top: 5px; color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
	> i { color: var(--MI_THEME-accent); }
}
.linked { font-size: 13px; color: var(--MI_THEME-accent); max-width: 32%; }
.cover { width: 44px; flex: none; }
</style>
