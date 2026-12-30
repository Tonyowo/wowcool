<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.root, { [$style.warn]: warn }]" class="_selectable">
	<i v-if="warn" aria-hidden="true" class="ti ti-alert-triangle" :class="$style.i"></i>
	<i v-else aria-hidden="true" class="ti ti-info-circle" :class="$style.i"></i>
	<div><slot></slot></div>
	<button v-if="closable" type="button" :aria-label="i18n.ts.close" :class="$style.button" class="_button" @click="close()"><i aria-hidden="true" class="ti ti-x"></i></button>
</div>
</template>

<script lang="ts" setup>
import { i18n } from '@/i18n.js';

const props = defineProps<{
	warn?: boolean;
	closable?: boolean;
}>();

const emit = defineEmits<{
	(ev: 'close'): void;
}>();

function close() {
	// こいつの中では非表示動作は行わない
	emit('close');
}
</script>

<style lang="scss" module>
.root {
	display: flex;
	align-items: flex-start;
	gap: 8px;
	padding: 12px 14px;
	font-size: var(--MI-captionSize);
	line-height: 1.55;
	background: var(--MI_THEME-infoBg);
	color: var(--MI_THEME-infoFg);
	border-radius: var(--MI-radius);

	> div {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	&.warn {
		background: var(--MI_THEME-infoWarnBg);
		color: var(--MI_THEME-infoWarnFg);
	}
}

.i {
	flex: none;
	font-size: 1.2em;
	line-height: 1.3;
}

.button {
	display: grid;
	place-items: center;
	flex: none;
	width: var(--MI-touchTarget);
	height: var(--MI-touchTarget);
	margin: -12px -12px -12px auto;
	font-size: 16px;
}
</style>
