<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-show="!paused">
	<Transition
		:enterActiveClass="prefer.s.animation ? $style.transition_toast_enterActive : ''"
		:leaveActiveClass="prefer.s.animation ? $style.transition_toast_leaveActive : ''"
		:enterFromClass="prefer.s.animation ? $style.transition_toast_enterFrom : ''"
		:leaveToClass="prefer.s.animation ? $style.transition_toast_leaveTo : ''"
		appear @afterLeave="emit('closed', toastId)"
	>
		<div v-if="showing" :class="[$style.root, { [$style.compact]: compact }]" :style="{ zIndex, ...position }">
			<div role="status" aria-atomic="true" :class="$style.message">{{ message }}</div>
			<button v-if="action" ref="actionButton" type="button" class="_textButton" :class="$style.action" @mouseenter="pause" @mouseleave="start" @focus="pause" @blur="start" @click="run">{{ action.label }}</button>
		</div>
	</Transition>
</div>
</template>

<script lang="ts" setup>
import { onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import * as os from '@/os.js';
import { prefer } from '@/preferences.js';

const props = defineProps<{
	toastId: number;
	paused: boolean;
	compact?: boolean;
	message: string;
	action?: { label: string; run: () => void };
}>();

const emit = defineEmits<{
	(ev: 'closed', id: number): void;
}>();

const zIndex = os.claimZIndex('high');
const showing = ref(true);
const actionButton = useTemplateRef('actionButton');
const position = ref<{ top?: string; bottom?: string }>({});
const viewport = window.visualViewport;

function place() {
	if (props.compact) {
		// Keep the timeline tabs free and clear the mobile navigation or keyboard.
		const inset = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
		position.value = { bottom: 'calc(12px + max(var(--MI-minBottomSpacing, 0px), env(safe-area-inset-bottom, 0px), ' + inset + 'px))' };
	} else {
		position.value = { top: 'calc(' + (viewport?.offsetTop ?? 0) + 'px + max(8px, env(safe-area-inset-top)))' };
	}
}

let timer: number | undefined;

function pause() {
	window.clearTimeout(timer);
}

function start() {
	pause();
	if (props.paused || !showing.value || window.document.hidden || (actionButton.value && actionButton.value === window.document.activeElement)) return;
	timer = window.setTimeout(() => {
		showing.value = false;
	}, props.action ? 6500 : 2400);
}

function run() {
	if (!showing.value || props.paused) return;
	pause();
	showing.value = false;
	props.action?.run();
}

watch(() => props.paused, start);
onMounted(() => {
	place();
	window.document.addEventListener('visibilitychange', start);
	viewport?.addEventListener('resize', place);
	viewport?.addEventListener('scroll', place);
	start();
});
onUnmounted(() => {
	pause();
	window.document.removeEventListener('visibilitychange', start);
	viewport?.removeEventListener('resize', place);
	viewport?.removeEventListener('scroll', place);
});
</script>

<style lang="scss" module>
.transition_toast_enterActive,
.transition_toast_leaveActive {
	transition: opacity 160ms !important;

	@media (prefers-reduced-motion: reduce) {
		transition: none !important;
	}
}
.transition_toast_enterFrom,
.transition_toast_leaveTo {
	opacity: 0;
}

.root {
	position: fixed;
	left: 0;
	right: 0;
	top: 8px;
	margin: 0 auto;
	min-width: min(148px, calc(100% - 32px));
	max-width: min(440px, calc(100% - 32px));
	width: max-content;
	background: var(--MI_THEME-panel);
	color: var(--MI_THEME-fg);
	box-sizing: border-box;
	border: 1px solid var(--MI_THEME-divider);
	box-shadow: 0 4px 18px var(--MI_THEME-shadow);
	border-radius: var(--MI-radius);
	overflow: clip;
	text-align: center;
	pointer-events: none;
}

.message {
	padding: 10px 16px;
	line-height: 1.5;
	overflow-wrap: anywhere;
}

.message:has(+ .action) {
	padding-bottom: 0;
}

.action {
	pointer-events: auto;
	min-height: var(--MI-touchTarget);
	max-width: 100%;
	overflow-wrap: anywhere;
	padding: 0 16px;

	&:focus-visible {
		outline-offset: -4px;
	}
}

.compact {
	top: auto;
	display: flex;
	align-items: center;
	justify-content: center;
	pointer-events: auto;

	.message {
		padding: 8px 0 8px 16px;
		min-width: 0;
	}

	.action {
		padding-inline: 12px 16px;
		min-width: 44px;
		font-weight: 600;
	}
}
</style>
