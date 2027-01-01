<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.cover, { [$style.album]: work.category === 'music' }]">
	<i v-if="src && !failed && !loaded" class="ti ti-photo" aria-hidden="true"></i>
	<img v-if="src && !failed" :src="src" alt="" loading="lazy" referrerpolicy="no-referrer" @load="loaded = true" @error="failed = true; emit('unavailable')"/>
	<i v-else :class="fallback" aria-hidden="true"></i>
</div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { directoryIcon } from '@/utility/interest-directory.js';
import { getProxiedImageUrl } from '@/utility/media-proxy.js';

const props = defineProps<{ work: { cover: string; category?: string } }>();
const emit = defineEmits<{ unavailable: [] }>();
const failed = ref(false);
const loaded = ref(false);
const fallback = computed(() => props.work.category ? directoryIcon({ id: props.work.category, icon: 'category' }, []) : 'ti ti-photo-off');
const src = computed(() => props.work.cover && getProxiedImageUrl(props.work.cover, 'preview'));
watch(src, () => {
	failed.value = false;
	loaded.value = false;
});
</script>

<style lang="scss" module>
.cover {
	display: grid;
	place-items: center;
	aspect-ratio: 0.704;
	&.album { aspect-ratio: 1; }
	border-radius: 9px;
	overflow: hidden;
	background: var(--MI_THEME-accentedBg);
	color: var(--MI_THEME-accent);
	font-size: 24px;
	img, i { grid-area: 1 / 1; }
	img { display: block; width: 100%; height: 100%; object-fit: cover; }
}
</style>
