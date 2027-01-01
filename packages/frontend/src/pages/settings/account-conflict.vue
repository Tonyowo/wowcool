<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.conflict">
	<div role="status"><strong>{{ fields.join(' · ') }}</strong> · {{ labels.privacyConflict }}</div>
	<button type="button" class="_textButton" @click="emit('latest')">{{ labels.useLatest }}</button>
	<button type="button" class="_textButton" @click="emit('keep')">{{ labels.keepDraft }}</button>
</div>
</template>

<script lang="ts" setup>
import { i18n } from '@/i18n.js';

defineProps<{ fields: string[] }>();
const emit = defineEmits<{ latest: []; keep: [] }>();
const labels = i18n.ts._communityAccount;
</script>

<style lang="scss" module>
.conflict {
	display: flex;
	flex-wrap: wrap;
	column-gap: 24px;
	padding: 12px 16px 0;
	border-radius: var(--MI-radius);
	background: var(--MI_THEME-accentedBg);
	line-height: 1.6;

	> div { flex-basis: 100%; }
	> button { min-height: 44px; }
}
</style>
