<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div
	ref="control" :class="$style.stars" role="slider" :tabindex="disabled ? -1 : 0" dir="ltr"
	:aria-label="i18n.ts._kuping.myScore" :aria-disabled="disabled" :aria-valuemin="score ? 0.5 : 0" :aria-valuemax="10"
	:aria-valuenow="score" :aria-valuetext="score ? score.toFixed(1) + ' / 10' : i18n.ts._kuping.noScore"
	@keydown="key" @pointerleave="preview = null" @pointercancel="preview = null"
>
	<span
		v-for="star in 5" :key="star" :class="$style.star" aria-hidden="true" :data-score="star * 2"
		@pointermove="!disabled && $event.pointerType === 'mouse' && (preview = valueAt(star, $event))"
		@click="choose(valueAt(star, $event))"
	>
		<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" fill="none">
			<path :d="path"/>
			<path :d="path" fill="currentColor" :style="{ clipPath: 'inset(0 ' + Math.min(100, Math.max(0, (star * 2 - (preview ?? score)) * 50)) + '% 0 0)' }"/>
		</svg>
	</span>
</div>
</template>

<script setup lang="ts">
import { ref, useTemplateRef } from 'vue';
import { i18n } from '@/i18n.js';

const props = defineProps<{ score: number; disabled: boolean }>();
const emit = defineEmits<{ (ev: 'select', score: number): void }>();
const control = useTemplateRef('control');
const preview = ref<number | null>(null);
const path = 'M12 2 15.1 8.5 22 9.5 17 14.5 18.2 21.5 12 18.2 5.8 21.5 7 14.5 2 9.5 8.9 8.5Z';

// Large half-star targets for touch. The stepper and arrow keys refine by 0.5.
function valueAt(star: number, ev: MouseEvent) {
	const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
	return star * 2 - (ev.clientX < rect.left + rect.width * 0.48 ? 1 : 0);
}

function choose(score: number) {
	preview.value = null;
	if (!props.disabled) emit('select', Math.max(0.5, Math.min(10, score)));
}

function key(ev: KeyboardEvent) {
	if (ev.altKey || ev.metaKey || ev.ctrlKey || props.disabled) return;
	const steps: Record<string, number> = {
		ArrowLeft: props.score - 0.5, ArrowDown: props.score - 0.5,
		ArrowRight: props.score + 0.5, ArrowUp: props.score + 0.5, Home: 0.5, End: 10,
	};
	if (!Object.hasOwn(steps, ev.key)) return;
	ev.preventDefault();
	ev.stopPropagation();
	if (props.score || steps[ev.key] > 0) choose(steps[ev.key]);
}

defineExpose({ focus: () => control.value?.focus({ preventScroll: true }) });
</script>

<style module lang="scss">
.stars {
	display: flex;
	width: min(100%, 210px);
	min-width: 0;
	color: var(--MI_THEME-warn);
	border-radius: 8px;
	&:focus-visible { outline: 2px solid var(--MI_THEME-accent); }
	&[aria-disabled=true] { opacity: .55; pointer-events: none; }
}
.star {
	display: grid;
	place-items: center;
	width: 20%;
	height: 44px;
	cursor: pointer;
	touch-action: manipulation;
	svg { display: block; width: 93%; max-width: 34px; pointer-events: none; }
}
</style>
