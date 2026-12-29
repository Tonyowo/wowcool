<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div>
	<div :class="$style.label" @click="focus"><slot name="label"></slot></div>
	<div>
		<slot></slot>
	</div>
	<div :class="$style.caption"><slot name="caption"></slot></div>
</div>
</template>

<script lang="ts" setup>
import { } from 'vue';

function focus() {
	// TODO
}
</script>

<style lang="scss" module>
@use "./field.scss" as field;

.label { @include field.label; }

.caption { @include field.caption; }
</style>
