<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<component
	:is="self ? 'MkA' : 'a'" ref="el" :class="$style.root" class="_link" :[attr]="maybeRelativeUrl" :rel="rel ?? 'nofollow noopener'" :target="target"
	:behavior="props.navigationBehavior"
	@contextmenu.stop="() => {}"
>
	<template v-if="!self">
		<span>{{ urlForDisplay.schema }}//</span>
		<span :class="$style.hostname">{{ urlForDisplay.hostname }}</span>
		<span v-if="urlForDisplay.port != ''">:{{ urlForDisplay.port }}</span>
	</template>
	<template v-if="urlForDisplay.pathname === '/' && self">
		<span :class="$style.self">{{ urlForDisplay.hostname }}</span>
	</template>
	<span v-if="urlForDisplay.pathname != ''">{{ self ? urlForDisplay.pathname.substring(1) : urlForDisplay.pathname }}</span>
	<span>{{ urlForDisplay.query }}</span>
	<span :class="$style.hash">{{ urlForDisplay.hash }}</span>
	<i v-if="target === '_blank'" :class="$style.icon" class="ti ti-external-link"></i>
</component>
</template>

<script lang="ts" setup>
import { defineAsyncComponent, computed, inject, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { url as local } from '@@/js/config.js';
import { maybeMakeRelative, parseUrlForDisplay } from '@@/js/url.js';
import type { MkABehavior } from '@/components/global/MkA.vue';
import * as os from '@/os.js';
import { useTooltip } from '@/composables/use-tooltip.js';
import { hasInlinePreview } from '@/utility/extract-url-from-mfm.js';
import { isEnabledUrlPreview } from '@/utility/url-preview.js';
import { DI } from '@/di.js';

const props = withDefaults(defineProps<{
	url: string;
	rel?: string;
	showUrlPreview?: boolean;
	navigationBehavior?: MkABehavior;
}>(), {
	showUrlPreview: true,
});

const maybeRelativeUrl = computed(() => maybeMakeRelative(props.url, local));
const self = computed(() => maybeRelativeUrl.value !== props.url);
const urlForDisplay = computed(() => parseUrlForDisplay(props.url));
const attr = computed(() => self.value ? 'to' : 'href');
const target = computed(() => self.value ? null : '_blank');

const el = ref();

if (props.showUrlPreview && isEnabledUrlPreview.value && !inject(DI.disableUrlPreview, false)) {
	// URL が変わったら古い URL のプレビューを閉じる
	let previewShowing: Ref<boolean> | null = null;
	watch(() => props.url, () => {
		if (previewShowing != null) previewShowing.value = false;
		previewShowing = null;
	});

	useTooltip(el, (showing) => {
		const anchorElement = el.value instanceof HTMLElement ? el.value : el.value?.$el;
		if (!anchorElement || hasInlinePreview(anchorElement, props.url)) return;
		previewShowing = showing;
		const { dispose } = os.popup(defineAsyncComponent(() => import('@/components/MkUrlPreviewPopup.vue')), {
			showing,
			url: props.url,
			anchorElement,
		}, {
			closed: () => dispose(),
		});
	});
}

</script>

<style lang="scss" module>
.root {
	word-break: break-all;
}

.icon {
	padding-left: 2px;
	font-size: .9em;
}

.self {
	font-weight: bold;
}

.hostname {
	font-weight: bold;
}

.hash {
	font-style: italic;
}
</style>
