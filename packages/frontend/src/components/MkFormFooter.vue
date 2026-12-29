<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-if="form.modified.value" :class="$style.root">
	<div v-if="offline" role="status" :class="$style.text"><i class="ti ti-wifi-off" aria-hidden="true"></i> {{ i18n.ts._communityRecovery.offline }}</div>
	<div v-else :class="$style.text">{{ i18n.tsx.thereAreNChanges({ n: form.modifiedCount.value }) }}</div>
	<div style="margin-left: auto;" class="_buttons">
		<MkButton danger rounded :disabled="form.saving.value" @click="form.discard"><i class="ti ti-x"></i> {{ i18n.ts.discard }}</MkButton>
		<MkButton primary rounded :disabled="offline || !canSaving || form.saving.value" @click="save"><i class="ti ti-check"></i> {{ i18n.ts.save }}</MkButton>
	</div>
</div>
</template>

<script lang="ts" setup>
import MkButton from './MkButton.vue';
import type { useForm } from '@/composables/use-form.js';
import { useComposerOffline } from '@/composables/use-composer-offline.js';
import { i18n } from '@/i18n.js';

const props = withDefaults(defineProps<{
	form: ReturnType<typeof useForm>;
	canSaving?: boolean;
}>(), {
	canSaving: true,
});

const offline = useComposerOffline();

async function save() {
	if (offline.value || !props.canSaving) return;
	try {
		await props.form.save();
	} catch {
		// The form reports the failure. Keep unsaved edits available for retry.
	}
}
</script>

<style lang="scss" module>
.root {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
}

.text {
	color: var(--MI_THEME-warn);
	font-size: 90%;
}
</style>
