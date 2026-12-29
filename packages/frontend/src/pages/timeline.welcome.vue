<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.welcome">
	<section class="_panel" :class="$style.panel">
		<header>
			<i class="_peopleSuggestionIcon" aria-hidden="true"></i>
			<strong>{{ labels.findPeers }}</strong>
			<MkA to="/explore#users">{{ i18n.ts._communityGrowth.start }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
		</header>
		<p>{{ i18n.ts._community.emptyFollowing }}</p>
		<div :class="$style.tags">
			<MkA v-for="tag in interests.slice(0, 3)" :key="tag" class="_nowrap" :to="topicPath(tag)">#{{ discussionLabel(tag) }}</MkA>
			<MkA to="/explore">{{ i18n.ts._community.recommended }}</MkA>
			<MkA to="/explore#topics">{{ i18n.ts._community.findTopics }}</MkA>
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
import { discussionPreferences } from '@/utility/discussion-selection.js';
import { discussionLabel } from '@/utility/discussion-post.js';
import { topicPath } from '@/utility/community-topics.js';

const labels = i18n.ts._communityLayout;
const sidebar = inject('communitySidebarSearch', ref(false));
const prefs = shallowRef(discussionPreferences());
const { topics, loading } = useTopicSubscriptions();
const interests = computed(() => prefs.value.personalize ? topics.value.filter(tag => !prefs.value.hidden.includes(tag)) : []);
const { people, busy, error, recommend } = useCreatorSuggestions(() => sidebar.value || loading.value ? null : interests.value);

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
		a { margin-left: auto; font-size: 0.9em; color: var(--MI_THEME-fgTransparentWeak); }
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
		padding: 8px 12px;
		font-size: 0.9em;
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
		border-radius: 999px;
	}
}
</style>
