<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-if="instance">
	<XSetup v-if="instance.requireSetup"/>
	<XEntranceClassic v-else-if="(instance.clientOptions.entrancePageStyle ?? 'classic') === 'classic'"/>
	<XEntranceSimple v-else/>
</div>
<div v-else :class="$style.status">
	<MkGuestBackground/>
	<div v-if="failed" :class="$style.error" role="alert">
		<MkError @retry="load"/>
	</div>
	<MkLoading v-else/>
</div>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, ref } from 'vue';
import * as Misskey from 'misskey-js';
import { instanceName } from '@@/js/config.js';
import XSetup from './welcome.setup.vue';
import XEntranceClassic from './welcome.entrance.classic.vue';
import XEntranceSimple from './welcome.entrance.simple.vue';
import MkGuestBackground from '@/components/MkGuestBackground.vue';
import { definePage } from '@/page.js';
import { fetchInstance, freshEntranceMeta } from '@/instance.js';

const instance = ref<Misskey.entities.MetaDetailed | null>(freshEntranceMeta());

const failed = ref(false);
let pending: AbortController | undefined;

async function load() {
	if (pending) return;
	failed.value = false;
	const controller = new AbortController();
	pending = controller;
	const timeout = window.setTimeout(() => controller.abort(), 15000);
	try {
		instance.value = await fetchInstance(true, controller.signal);
	} catch {
		failed.value = true;
	} finally {
		window.clearTimeout(timeout);
		pending = undefined;
	}
}

if (!instance.value) void load();
onBeforeUnmount(() => pending?.abort());

definePage(() => ({
	title: instanceName,
	icon: null,
}));
</script>

<style lang="scss" module>
.status {
	position: relative;
	isolation: isolate;
	min-height: 100cqh;
	display: grid;
	place-items: center;
}

.error {
	width: min(90%, 400px);
	border-radius: var(--MI-radius);
	background: var(--MI_THEME-panel);
}
</style>
