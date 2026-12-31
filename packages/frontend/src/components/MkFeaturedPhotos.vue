<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-if="!instance.backgroundImageUrl || instance.backgroundImageUrl === originalCover" :class="[$style.root, $style.cover]" :style="{ '--wc-cover-small': `url(${small})`, '--wc-cover-large': `url(${large})` }"></div>
<div v-else :class="$style.root" :style="{ backgroundImage: `url(${ instance.backgroundImageUrl })` }"></div>
</template>

<script lang="ts" setup>
import { large, small } from 'virtual:wowcool-cover';
import { originalCover } from '@/utility/community-brand.js';
import { instance } from '@/instance.js';
</script>

<style lang="scss" module>
.root {
	background-position: center;
	background-size: cover;
}

.cover {
	background-image: var(--wc-cover-large);

	@media (max-width: 600px) {
		background-image: var(--wc-cover-small);
	}
}
</style>
