<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkModalWindow
	ref="dialogEl"
	:width="600"
	:height="650"
	:withOkButton="false"
	@click="cancel()"
	@close="cancel()"
	@closed="emit('closed')"
	@esc="cancel()"
>
	<template #header>
		{{ i18n.ts.draftsAndScheduledNotes }}<span v-if="currentDraftsCount != null"> ({{ currentDraftsCount }}/{{ $i?.policies.noteDraftLimit }})</span>
	</template>

	<MkStickyContainer>
		<template #header>
			<MkTabs
				v-model:tab="tab"
				centered
				:class="$style.tabs"
				:tabs="[
					{
						key: 'drafts',
						title: i18n.ts._community.cloudDrafts,
						icon: 'ti ti-pencil-question',
					},
					{
						key: 'scheduled',
						title: i18n.ts.scheduled,
						icon: 'ti ti-calendar-clock',
					},
				]"
			/>
		</template>

		<div class="_spacer">
			<MkNoteDraftsList :key="tab" :scheduled="tab === 'scheduled'" @restore="restoreDraft" @deleted="decrementCount"/>
		</div>
	</MkStickyContainer>
</MkModalWindow>
</template>

<script lang="ts" setup>
import { ref, shallowRef } from 'vue';
import type * as Misskey from 'misskey-js';
import MkModalWindow from '@/components/MkModalWindow.vue';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import MkTabs from '@/components/MkTabs.vue';
import MkNoteDraftsList from '@/components/MkNoteDraftsList.vue';

const props = defineProps<{
	scheduled?: boolean;
}>();

const emit = defineEmits<{
	(ev: 'restore', draft: Misskey.entities.NoteDraft): void;
	(ev: 'cancel'): void;
	(ev: 'closed'): void;
}>();

const tab = ref<'drafts' | 'scheduled'>(props.scheduled ? 'scheduled' : 'drafts');

const currentDraftsCount = ref<number | null>(null);
misskeyApi('notes/drafts/count').then(count => {
	currentDraftsCount.value = count;
}).catch(() => {
	// Drafts remain accessible even if the quota could not be loaded.
});

function decrementCount() {
	if (currentDraftsCount.value != null) currentDraftsCount.value = Math.max(0, currentDraftsCount.value - 1);
}

const dialogEl = shallowRef<InstanceType<typeof MkModalWindow>>();

function cancel() {
	emit('cancel');
	dialogEl.value?.close();
}

function restoreDraft(draft: Misskey.entities.NoteDraft) {
	emit('restore', draft);
	dialogEl.value?.close();
}
</script>

<style lang="scss" module>
.tabs {
	background: color(from var(--MI_THEME-bg) srgb r g b / 0.75);
	-webkit-backdrop-filter: var(--MI-blur, blur(15px));
	backdrop-filter: var(--MI-blur, blur(15px));
	border-bottom: solid 0.5px var(--MI_THEME-divider);
}
</style>
