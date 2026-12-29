<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-adaptive-bg :class="[$style.root]">
	<MkAvatar :class="$style.avatar" :user="user" indicator/>
	<div :class="$style.body">
		<span :class="$style.name"><MkUserName :user="user" :interactiveBadge="false"/></span>
		<span :class="[$style.sub, $slots.trailing && $style.wrapAccount]"><slot name="sub"><span class="_monospace">@{{ acct(user) }}</span></slot></span>
	</div>
	<slot name="trailing"/>
	<MkMiniChart v-if="chartValues" :class="$style.chart" :src="chartValues"/>
</div>
</template>

<script lang="ts" setup>
import * as Misskey from 'misskey-js';
import { onMounted, ref } from 'vue';
import MkMiniChart from '@/components/MkMiniChart.vue';
import { misskeyApiGet } from '@/utility/misskey-api.js';
import { acct } from '@@/js/user.js';

const props = withDefaults(defineProps<{
	user: Misskey.entities.User;
	withChart?: boolean;
}>(), {
	withChart: true,
});

const chartValues = ref<number[] | null>(null);

onMounted(() => {
	if (props.withChart) {
		misskeyApiGet('charts/user/notes', { userId: props.user.id, limit: 16 + 1, span: 'day' }).then(res => {
			// 今日のぶんの値はまだ途中の値であり、それも含めると大抵の場合前日よりも下降しているようなグラフになってしまうため今日は弾く
			res.inc.splice(0, 1);
			chartValues.value = res.inc;
		});
	}
});
</script>

<style lang="scss" module>
.root {
	display: flex;
	align-items: center;
	padding: 16px;
	background: var(--MI_THEME-panel);
	border-radius: var(--MI-controlRadius);
}

.avatar {
	display: block;
	width: 34px;
	height: 34px;
	margin-right: 12px;
}

.body {
	flex: 1;
	overflow: hidden;
	font-size: 1rem;
	color: var(--MI_THEME-fg);
	padding-right: 8px;
}

.name {
	font-weight: 600;
	display: block;
	width: 100%;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
	line-height: max(18px, 1.4em);
}

.sub {
	display: block;
	width: 100%;
	font-size: var(--MI-captionSize);
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	line-height: max(16px, 1.35em);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.wrapAccount {
	white-space: normal;
	overflow-wrap: anywhere;
}

.chart {
	height: 30px;
}
</style>
