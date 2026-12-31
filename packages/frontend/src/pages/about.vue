<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader v-model:tab="tab" :tabs="headerTabs">
	<div v-if="tab === 'overview'" class="_spacer" style="--MI_SPACER-w: 600px; --MI_SPACER-min: 20px;">
		<XOverview :showRules="initialTab === 'rules'"/>
	</div>
	<div v-else-if="instance.federation !== 'none' && tab === 'federation'" class="_spacer" style="--MI_SPACER-w: 1000px; --MI_SPACER-min: 20px;">
		<XFederation/>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { instance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';

const XOverview = defineAsyncComponent(() => import('@/pages/about.overview.vue'));
const XFederation = defineAsyncComponent(() => import('@/pages/about.federation.vue'));

const props = withDefaults(defineProps<{
	initialTab?: string;
}>(), {
	initialTab: 'overview',
});

const tab = ref('overview');

const headerTabs = computed(() => instance.federation === 'none' ? [] : [{
	key: 'overview',
	title: i18n.ts.overview,
}, {
	key: 'federation',
	title: i18n.ts.federation,
	icon: 'ti ti-whirl',
}]);

// Old #emojis and #charts bookmarks should still show a usable About page.
watch([() => props.initialTab, headerTabs], ([key, tabs]) => {
	tab.value = tabs.some(item => item.key === key) ? key : 'overview';
}, { immediate: true });

definePage(() => ({
	title: i18n.ts._communityLayout.about,
	icon: 'ti ti-info-circle',
}));
</script>
