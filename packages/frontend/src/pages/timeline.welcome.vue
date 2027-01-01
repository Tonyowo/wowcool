<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.welcome">
	<section class="_panel" :class="$style.panel">
		<header>
			<i class="_peopleSuggestionIcon" aria-hidden="true"></i>
			<strong>{{ labels.followNobody }}</strong>
			<MkA to="/explore#users">{{ labels.findPeers }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
		</header>
		<p>{{ i18n.ts._community.emptyFollowing }}</p>
		<div v-if="interests.length || showFallback" :class="$style.tags">
			<MkA v-for="tag in interests.slice(0, 3)" :key="tag" class="_nowrap" :to="topicPath(tag)">#{{ discussionLabel(tag) }}</MkA>
			<MkA v-if="interests.length" to="/explore#subscriptions">{{ i18n.ts._community.myTopics }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
			<MkA v-else to="/explore#topics">{{ i18n.ts._community.findTopics }}</MkA>
			<MkA v-if="!interests.length" to="/explore">{{ i18n.ts._community.recommended }}</MkA>
		</div>
		<template v-if="!sidebar">
			<MkLoading v-if="busy"/>
			<button v-else-if="error" type="button" class="_textButton" @click="recommend">{{ i18n.ts.retry }}</button>
			<MkCreatorRow v-for="item in people.slice(0, 2)" :key="item.user.id" :item="item"/>
		</template>
	</section>
</div>
</template>

<script lang="ts" setup>
import { computed, inject, onActivated, ref, shallowRef } from 'vue';
import MkCreatorRow from '@/components/MkCreatorRow.vue';
import { useTopicSubscriptions } from '@/composables/use-topic-subscriptions.js';
import { useCreatorSuggestions } from '@/composables/use-creator-suggestions.js';
import { useGlobalEvent } from '@/events.js';
import { i18n } from '@/i18n.js';
import { matchesTopic } from '@/utility/discussion-picks.js';
import { discussionPreferences } from '@/utility/discussion-selection.js';
import { discussionLabel } from '@/utility/discussion-post.js';
import { topicPath } from '@/utility/community-topics.js';

const labels = i18n.ts._communityLayout;
const sidebar = inject('communitySidebarSearch', ref(false));
const prefs = shallowRef(discussionPreferences());
const { topics, loading } = useTopicSubscriptions();
const interests = computed(() => {
	if (!prefs.value.personalize) return [];
	const hidden = new Set(prefs.value.hidden);
	return topics.value.filter(tag => !matchesTopic(tag, hidden));
});
const { people, busy, error, recommend } = useCreatorSuggestions(() => sidebar.value || loading.value ? null : interests.value);

const showFallback = computed(() => !loading.value && !busy.value && !people.value.length && !sidebar.value);

function refreshPreferences() {
	prefs.value = discussionPreferences();
}

onActivated(refreshPreferences);
useGlobalEvent('communityTopicPreferencesChanged', refreshPreferences);
</script>

<style lang="scss" module>
.welcome {
	display: flex;
	flex-direction: column;
	gap: var(--home-gap);

	.panel > header {
		display: flex;
		align-items: center;
		gap: 8px;

		> i { color: var(--MI_THEME-accent); font-size: 1.25em; }
		a { margin-left: auto; flex: none; line-height: 2.6; font-size: 0.94em; color: var(--MI_THEME-accent); }
	}
}

.panel {
	padding: clamp(14px, 3vw, 22px);
	box-shadow: var(--home-shadow);

	p { font-size: 0.94em; line-height: 1.6; margin: 10px 0; }
}

.tags {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	a {
		max-width: 100%;
		padding: 0 12px;
		line-height: 40px;
		font-size: 0.9em;
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
		border-radius: 999px;
	}
}
</style>
