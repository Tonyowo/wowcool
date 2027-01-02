<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div class="_spacer" style="--MI_SPACER-w: 600px; --MI_SPACER-min: 20px;">
		<XOverview :showRules="initialTab === 'rules'"/>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { defineAsyncComponent } from 'vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';

const XOverview = defineAsyncComponent(() => import('@/pages/about.overview.vue'));

defineProps<{ initialTab?: string }>();

definePage(() => ({
	title: i18n.ts._communityLayout.about,
	icon: 'ti ti-info-circle',
}));
</script>
