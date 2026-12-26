<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div ref="rootEl">
	<div ref="headerEl" :class="$style.header">
		<slot name="header"></slot>
	</div>
	<div
		:class="$style.body"
		:data-sticky-container-header-height="headerHeight"
		:data-sticky-container-footer-height="footerHeight"
	>
		<slot></slot>
	</div>
	<div ref="footerEl" :class="$style.footer">
		<slot name="footer"></slot>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed, onMounted, onUnmounted, provide, inject, ref, useTemplateRef } from 'vue';
import { DI } from '@/di.js';

const rootEl = useTemplateRef('rootEl');
const headerEl = useTemplateRef('headerEl');
const footerEl = useTemplateRef('footerEl');

const headerHeight = ref(0);
const parentStickyTop = inject(DI.currentStickyTop, ref(0));
const childStickyTop = computed(() => parentStickyTop.value + headerHeight.value);
provide(DI.currentStickyTop, childStickyTop);

const footerHeight = ref(0);
const parentStickyBottom = inject(DI.currentStickyBottom, ref(0));
const childStickyBottom = computed(() => parentStickyBottom.value + footerHeight.value);
provide(DI.currentStickyBottom, childStickyBottom);

// Only the sibling body consumes these offsets. Update before paint so a
// removed header never leaves its old gap above the next sticky section.
function measure() {
	if (!rootEl.value?.isConnected) return;
	headerHeight.value = headerEl.value?.offsetHeight ?? 0;
	footerHeight.value = footerEl.value?.offsetHeight ?? 0;
}

const observer = new ResizeObserver(measure);

onMounted(() => {
	measure();

	if (headerEl.value != null) {
		observer.observe(headerEl.value);
	}

	if (footerEl.value != null) {
		observer.observe(footerEl.value);
	}
});

onUnmounted(() => {
	observer.disconnect();
});

defineExpose({
	rootEl,
});
</script>

<style lang='scss' module>
.body {
	position: relative;
	z-index: 0;
	--MI-stickyTop: v-bind("childStickyTop + 'px'");
	--MI-stickyBottom: v-bind("childStickyBottom + 'px'");
}

.header {
	position: sticky;
	top: var(--MI-stickyTop, 0);
	z-index: 1;
}

.footer {
	position: sticky;
	bottom: var(--MI-stickyBottom, 0);
	z-index: 1;
}
</style>
