<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.linked" :data-scroll-anchor="'topic-' + tag">
	<MkA :to="topicPath(target)" class="_link" :aria-label="compact ? labels.topicTitle + ' #' + target : undefined">
		<i class="ti ti-hash" aria-hidden="true"></i>
		<span v-if="!compact" class="_nowrap" :title="target">{{ target }}</span>
		{{ i18n.ts._community.topicTitle }} <i class="ti ti-chevron-right" aria-hidden="true"></i>
	</MkA>
	<button v-if="$i && canonical" type="button" class="_button" :class="feed.pill" :aria-pressed="following" :disabled="saving || loading || failed" :aria-label="(following ? labels.stopFollowingTopic : labels.followTopic) + ' #' + target" @click="toggle(target)">
		<i class="ti" :class="following ? 'ti-check' : 'ti-plus'" aria-hidden="true"></i>
		{{ following ? labels.followingTopic : compact || discussion ? labels.subscriptions : labels.followTopic }}
	</button>
</div>
<div v-if="failed" role="alert">
	{{ labels.topicSyncError }} <button type="button" class="_textButton" @click="refresh">{{ i18n.ts.retry }}</button>
</div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import feed from './community-feed.module.scss';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { topicName, topicPath } from '@/utility/community-topics.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';

const props = defineProps<{ tag: string; compact?: boolean; discussion?: boolean; subscriptions?: ReturnType<typeof useTopicSubscriptions> }>();
const { topics, failed, saving, loading, refresh, toggle } = props.subscriptions ?? useTopicSubscriptions();
// Search results already use the canonical tag. Work records can retain a
// merged alias. Never write a second subscription while that lookup is pending.
const canonical = ref<string | null>(null);
const target = computed(() => canonical.value ?? props.tag);
const following = computed(() => topics.value.includes(target.value));
watch(() => props.tag, async (tag, _, cleanup) => {
	canonical.value = null;
	if (!props.discussion || !$i) {
		canonical.value = tag;
		return;
	}
	const controller = new AbortController();
	const timer = window.setTimeout(() => controller.abort(), 8000);
	cleanup(() => {
		window.clearTimeout(timer);
		controller.abort();
	});
	try {
		const result = await misskeyApi('hashtags/overview', { tag }, undefined, controller.signal);
		if (!controller.signal.aborted && result.canonical && topicName(result.canonical) === result.canonical) {
			canonical.value = result.canonical;
		}
	} catch {
		// The topic itself remains accessible even when the lookup fails.
	} finally {
		window.clearTimeout(timer);
	}
}, { immediate: true });
const labels = i18n.ts._community;
</script>

<style lang="scss" module>
.linked {
	display: flex;
	align-items: center;
	gap: 10px;

	a {
		display: flex;
		align-items: center;
		gap: 5px;
		white-space: nowrap;
		min-width: 0;
		min-height: 44px;
		font-size: .95rem;
	}
	button { margin-inline-start: auto; min-height: 40px; }
}
</style>
