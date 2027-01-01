<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.row, compact && $style.compact]">
	<MkA class="_link" :title="topic" :to="topicPath(topic)">
		<span class="_nowrap">#{{ topic }}</span>
		<span v-if="!compact">{{ i18n.ts._communityContent.discussion }} <i class="ti ti-chevron-right" aria-hidden="true"></i></span>
	</MkA>
	<button v-if="failed || lookupFailed" type="button" class="_button" :disabled="loading" @click="retry">
		<i class="ti ti-refresh" aria-hidden="true"></i>{{ i18n.ts.retry }}
	</button>
	<button
		v-else type="button" class="_button" :aria-pressed="followed"
		:aria-label="(followed ? labels.stopFollowingTopic : labels.followTopic) + ' #' + topic"
		:disabled="loading || saving || checking" @click="subscribe"
	>
		<i class="ti" :class="followed ? 'ti-check' : 'ti-plus'" aria-hidden="true"></i>
		{{ followed ? labels.followingTopic : labels.subscriptions }}
	</button>
</div>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onDeactivated, ref } from 'vue';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { i18n } from '@/i18n.js';
import { topicName, topicPath } from '@/utility/community-topics.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const props = defineProps<{ tag: string; compact?: boolean }>();
const labels = i18n.ts._community;
const { topics, loading, failed, saving, toggle, refresh } = useTopicSubscriptions();
const topic = ref(props.tag);
const followed = computed(() => topics.value.includes(topic.value));
const checking = ref(false);
const lookupFailed = ref(false);
let request: AbortController | undefined;
onBeforeUnmount(() => request?.abort());
onDeactivated(() => request?.abort());

function retry() {
	lookupFailed.value = false;
	void refresh();
}

async function subscribe() {
	if (checking.value || loading.value || saving.value || failed.value) return;
	const current = request = new AbortController();
	checking.value = true;
	const wasFollowing = followed.value;
	const timer = window.setTimeout(() => {
		lookupFailed.value = true;
		current.abort();
	}, 5000);
	try {
		// Resolve merged tags on demand. Never toggle a different subscription
		// or undo a change received while this lookup was in flight.
		const { canonical } = await misskeyApi('hashtags/overview', { tag: topic.value }, undefined, current.signal);
		if (current.signal.aborted || followed.value !== wasFollowing) return;
		const resolved = topicName(canonical);
		if (!resolved || resolved !== canonical) {
			lookupFailed.value = true;
			return;
		}
		if (resolved !== topic.value) {
			topic.value = resolved;
			if (wasFollowing || followed.value) return;
		}
		void toggle(resolved);
	} catch {
		if (!current.signal.aborted) lookupFailed.value = true;
	} finally {
		window.clearTimeout(timer);
		checking.value = false;
		request = undefined;
	}
}
</script>

<style module lang="scss">
.row {
	display: flex;
	align-items: center;
	gap: 12px;
	max-width: 100%;
	min-width: 0;
	font-size: .94em;

	a, button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 40px;
	}
	a {
		min-width: 0;
		> :nth-child(2) { flex: none; font-size: .92em; }
	}
	button {
		flex: none;
		border-radius: 22px;
		padding-inline: 12px;
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
		&[aria-pressed=true] { color: var(--MI_THEME-fg); background: var(--MI_THEME-buttonBg); }
	}
	@media (pointer: coarse) {
		a, button { min-height: 44px; }
	}
}
.row.compact {
	font-size: inherit;
	gap: 8px;
	a[href^="/tags/"] {
		display: inline-flex;
		margin-inline-end: 0;
		span { min-width: 0; }
	}
}
</style>
