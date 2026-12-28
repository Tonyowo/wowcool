<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div
	ref="rootEl"
	:class="[$style.transitionRoot, { [$style.enableAnimation]: shouldAnimate }]"
	@touchstart.passive="touchStart"
	@touchmove.passive="touchMove"
	@touchend.passive="touchEnd"
	@touchcancel.passive="resetSwipe"
>
	<div
		:key="preserveTabContent ? undefined : tabModel"
		:class="[$style.transitionChildren, { [$style.swiping]: isSwipingForClass, _contentReady: entrance === 'fade', [$style.slide]: entrance === 'swipe' }]"
		:style="{ '--swipe': pullDistance + 'px', '--offset': offset + 'px' }"
		@animationend.self="entrance = null"
	>
		<slot></slot>
	</div>
</div>
</template>
<script lang="ts" setup>
import { ref, useTemplateRef, computed, onBeforeUnmount, onDeactivated, watch } from 'vue';
import type { Tab } from '@/components/global/MkPageHeader.tabs.vue';
import { isHorizontalSwipeSwiping as isSwiping } from '@/utility/touch.js';
import { prefer } from '@/preferences.js';

const rootEl = useTemplateRef('rootEl');

const tabModel = defineModel<string>('tab');

const props = defineProps<{
	tabs: Tab[];
	preserveTabContent?: boolean;
}>();

const emit = defineEmits<{
	(ev: 'swiped', newKey: string, direction: 'left' | 'right'): void;
}>();

const shouldAnimate = computed(() => prefer.r.animation.value);
const currentTabIndex = computed(() => props.tabs.findIndex(tab => tab.key === tabModel.value));
const pullDistance = ref(0);
const isSwipingForClass = ref(false);
const entrance = ref<'fade' | 'swipe' | null>(null);
const offset = ref(0);
let swipeTarget: string | undefined;
const EDGE = 24;
let start: Touch | undefined;

function resetSwipe() {
	start = undefined;
	if (isSwipingForClass.value) isSwiping.value = false;
	isSwipingForClass.value = false;
	pullDistance.value = 0;
}

onBeforeUnmount(resetSwipe);
onDeactivated(() => {
	resetSwipe();
	swipeTarget = undefined;
	entrance.value = null;
});

function touchStart(event: TouchEvent) {
	resetSwipe();
	if (!prefer.r.enableHorizontalSwipe.value || event.touches.length !== 1 || currentTabIndex.value < 0) return;
	const point = event.touches[0];
	// Let the browser own edge navigation and zoomed-page panning.
	if (point.clientX < EDGE || point.clientX > window.innerWidth - EDGE || (window.visualViewport?.scale ?? 1) > 1) return;
	if (event.target === rootEl.value || hasSomethingToDoWithXSwipe(event.target as HTMLElement)) return;
	start = point;
}

function neighbour(dx: number) {
	const tab = props.tabs[currentTabIndex.value + (dx > 0 ? -1 : 1)];
	return tab && !tab.onClick ? tab : null;
}

function touchMove(event: TouchEvent) {
	if (!start) return;
	if (event.touches.length !== 1) return resetSwipe();
	const dx = event.touches[0].clientX - start.clientX;
	const dy = event.touches[0].clientY - start.clientY;
	if (!isSwipingForClass.value) {
		if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return;
		if (Math.abs(dx) < Math.abs(dy) * 1.4 || !neighbour(dx)) return resetSwipe();
		isSwiping.value = true;
		isSwipingForClass.value = true;
	}
	pullDistance.value = neighbour(dx) ? Math.max(-120, Math.min(120, dx)) : 0;
}

function touchEnd(event: TouchEvent) {
	if (!start || !isSwipingForClass.value || event.touches.length || !prefer.r.enableHorizontalSwipe.value) return resetSwipe();
	const dx = event.changedTouches[0].clientX - start.clientX;
	const dy = event.changedTouches[0].clientY - start.clientY;
	const tab = neighbour(dx);
	resetSwipe();
	if (!tab || Math.abs(dx) < Math.min(70, window.innerWidth * 0.18) || Math.abs(dx) < Math.abs(dy) * 1.4) return;
	swipeTarget = tab.key;
	offset.value = dx > 0 ? -24 : 24;
	tabModel.value = tab.key;
	emit('swiped', tab.key, dx > 0 ? 'right' : 'left');
}

function hasSomethingToDoWithXSwipe(el: HTMLElement) {
	if (el.matches('input, textarea, select, video, audio, [role="slider"], [data-no-swipe]')) return true;
	if (el.isContentEditable) return true;

	const style = window.getComputedStyle(el);
	if (['absolute', 'fixed', 'sticky'].includes(style.position)) return true;
	if (['scroll', 'auto'].includes(style.overflowX) && el.scrollWidth > el.clientWidth) return true;
	if (style.touchAction === 'pan-x') return true;

	if (el.parentElement && el.parentElement !== rootEl.value) {
		return hasSomethingToDoWithXSwipe(el.parentElement);
	} else {
		return false;
	}
}

// A click only changes the content. A completed gesture carries its direction
// into the next pane, without retaining the outgoing pane's height.
watch(tabModel, newTab => {
	resetSwipe();
	entrance.value = shouldAnimate.value ? (newTab === swipeTarget && swipeTarget != null ? 'swipe' : 'fade') : null;
	swipeTarget = undefined;
});
</script>

<style lang="scss" module>
.transitionRoot {
	touch-action: pan-y pinch-zoom;
	display: grid;
	grid-template-columns: 100%;
	overflow: clip;
}

.transitionChildren {
	grid-area: 1 / 1 / 2 / 2;

	&.swiping {
		transform: translateX(var(--swipe));
	}
}

.enableAnimation .transitionChildren:not(.swiping) {
	transition: transform var(--MI-motionNormal) var(--MI-motionEase);
}

.slide:not(.swiping) {
	animation: slide var(--MI-motionNormal) var(--MI-motionEase);
}

@keyframes slide {
	from {
		transform: translateX(var(--offset));
		opacity: .45;
	}
	to {
		transform: translateX(0);
		opacity: 1;
	}
}
</style>
