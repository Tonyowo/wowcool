<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<button v-if="$i && catalogueCategory(work.category, work.parent)" type="button" class="_button" :class="[$style.action, { [$style.saved]: status }]"
	data-note-click-ignore :aria-haspopup="status ? 'menu' : undefined" :disabled="savingWorks.has(work.id)" :aria-busy="savingWorks.has(work.id)"
	:aria-label="work.title + ' · ' + label + (status ? ' · ' + i18n.ts.edit : '')" :title="status ? i18n.ts.edit : kp.privateShelf"
	@click.stop.prevent="add" @keydown.stop>
	<i v-if="!status" class="ti ti-plus" aria-hidden="true"></i>
	<span>{{ label }}</span>
	<i v-if="status" class="ti ti-chevron-down" aria-hidden="true"></i>
</button>
</template>

<script setup lang="ts">
import * as os from '@/os.js';
import { computed } from 'vue';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { useRouter } from '@/router.js';
import { toast } from '@/utility/feedback.js';
import { journalLabels } from '@/utility/work-journal.js';
import { catalogueCategory } from '@/utility/interest-directory.js';
import { addToInterests, useRecentInterests, savingWorks, workStatuses } from '@/composables/use-work-interest.js';

const props = defineProps<{ work: { id: string; title: string; category: string; parent?: string } }>();
const router = useRouter();
const kp = i18n.ts._kuping;
const status = computed(() => workStatuses.get(props.work.id));
const label = computed(() => journalLabels(props.work.category, props.work.parent)[status.value ?? 'want']);

useRecentInterests(() => !!$i && !!catalogueCategory(props.work.category, props.work.parent), () => props.work.id);

function add(event: MouseEvent) {
	const { id, category, parent, title } = props.work;
	const previous = status.value;
	if (!previous) {
		void save(id, 'want');
		return;
	}
	const labels = journalLabels(category, parent);
	const options = ['want', 'doing', 'done'] as const;
	os.popupMenu([...options.map((state, index) => ({
		text: labels[state],
		icon: previous === state ? 'ti ti-check' : ['ti ti-playlist-add', 'ti ti-player-play', 'ti ti-progress-check'][index],
		active: previous === state,
		action: () => { if (state !== previous) void save(id, state, previous); },
	})), null, {
		text: kp.detailTitle, icon: 'ti ti-info-circle', action: () => router.push('/works/:workId', { params: { workId: id } }),
	}], event.currentTarget, { menuTitle: title });
}

async function save(id: string, next: 'want' | 'doing' | 'done', previous?: NonNullable<typeof status.value>) {
	try {
		const result = await addToInterests(id, next, previous);
		if (result === 'changed') return toast(i18n.ts.tryAgain);
		if (!result) return;
		toast(result === 'added' ? i18n.ts.saved : label.value, { label: kp.library, run: () => router.push('/works/library') }, 'work-status');
	} catch {
		toast(i18n.ts.tryAgain);
	}
}
</script>

<style lang="scss" module>
.action {
	display: inline-flex;
	justify-content: center;
	align-items: center;
	gap: 4px;
	max-width: 100%;
	min-height: 36px;
	padding: 5px 10px;
	box-sizing: border-box;
	border-radius: 20px;
	background: var(--MI_THEME-accentedBg);
	color: var(--MI_THEME-accent);
	font-size: 13px;
	line-height: 1.25;
	font-weight: 600;
	overflow-wrap: anywhere;
	&:disabled { opacity: .6; }
	&:hover { background: color-mix(in srgb, var(--MI_THEME-accent) 18%, var(--MI_THEME-panel)); }
	&.saved { background: var(--MI_THEME-buttonBg); color: var(--MI_THEME-fg); }
	i { color: inherit; }
	@media (pointer: coarse) { min-height: var(--MI-touchTarget); padding-inline: 6px; }
}
</style>
