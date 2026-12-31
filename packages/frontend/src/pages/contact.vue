<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div :class="tools.page">
		<div class="_gaps_m">
			<section :class="$style.guide">
				<div :class="$style.resources">
					<template v-if="wowcoolVersion.includes('-')">
						<strong><i class="ti ti-info-circle" aria-hidden="true"></i> {{ guide.publicTest }}</strong>
						<p>{{ contact.email || contact.feedback || contact.inquiry ? guide.testHelp : guide.testFallback }}</p>
					</template>
					<div :class="$style.links">
						<MkA class="_link" to="/announcements">{{ guide.news }}</MkA>
						<MkA v-if="instance.serverRules.length" class="_link" to="/about#rules">{{ i18n.ts.serverRules }}</MkA>
					</div>
				</div>
				<details v-for="item in questions" :key="item.title">
					<summary>{{ item.title }}<i class="ti ti-chevron-down" aria-hidden="true"></i></summary>
					<p>{{ item.answer }}</p>
					<div v-if="$i && item.links.length" :class="$style.links">
						<button v-if="item.title === guide.publish" class="_button _link" @click="os.post()">{{ i18n.ts._community.publish }}</button>
						<MkA v-for="link in item.links" :key="link.to" class="_link" :to="link.to">{{ link.title }}</MkA>
					</div>
				</details>
			</section>
			<MkKeyValue v-if="instance.maintainerName" :copy="instance.maintainerName">
				<template #key>{{ i18n.ts.administrator }}</template>
				<template #value>
					{{ instance.maintainerName }}
				</template>
			</MkKeyValue>
			<MkKeyValue v-if="contact.email" :copy="contact.email">
				<template #key>{{ i18n.ts.contact }}</template>
				<template #value>
					{{ contact.email }}
				</template>
			</MkKeyValue>
			<FormLink v-if="contact.inquiry" :to="contact.inquiry" external>
				<template #icon><i class="ti ti-mail"></i></template>
				{{ i18n.ts.inquiry }}
			</FormLink>
			<FormLink v-if="contact.feedback" :to="contact.feedback" external>
				<template #icon><i class="ti ti-message"></i></template>
				{{ i18n.ts._communityLayout.siteFeedback }}
			</FormLink>
			<MkFolder @opened="onOpened">
				<template #icon><i class="ti ti-devices-search" aria-hidden="true"></i></template>
				<template #label>{{ i18n.ts.deviceInfo }}</template>
				<template #caption>{{ i18n.ts.deviceInfoDescription }}</template>
				<MkLoading v-if="userEnv == null" />
				<MkCode v-else lang="json" :code="JSON.stringify(userEnv, null, 2)" style="max-height: 300px; overflow: auto;"/>
			</MkFolder>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import tools from './tools.module.scss';
import { computed, ref } from 'vue';
import { version as wowcoolVersion } from '../../../../wowcool.json';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import { definePage } from '@/page.js';
import { getUserEnvironment } from '@/utility/get-user-environment.js';
import type { UserEnvironment } from '@/utility/get-user-environment.js';
import MkKeyValue from '@/components/MkKeyValue.vue';
import MkFolder from '@/components/MkFolder.vue';
import FormLink from '@/components/form/link.vue';
import { communityContact } from '@/utility/community-contact.js';
import { $i } from '@/i.js';
import MkCode from '@/components/MkCode.vue';
import * as os from '@/os.js';

const guide = i18n.ts._communityGuide;
const contact = computed(() => communityContact(instance));
const layout = i18n.ts._communityLayout;
const questions = [
	{ title: guide.publish, answer: guide.creation, links: [
		{ title: layout.mediaPost, to: '/gallery/new' },
		{ title: i18n.ts._creator.write, to: '/pages/new' },
	] },
	{ title: layout.findPeersQuestion, answer: layout.findPeersGuide, links: [
		{ title: layout.peers, to: '/explore#users' },
		{ title: i18n.ts._community.followingTopic, to: '/explore#subscriptions' },
	] },
	{ title: layout.trackQuestion, answer: layout.trackGuide, links: [
		{ title: i18n.ts._kuping.explore, to: '/works' },
		{ title: i18n.ts._kuping.library, to: '/works/library' },
		...($i?.canPublishSubtitles ? [{ title: i18n.ts._subtitles.manage, to: '/works/subtitles/manage' }] : []),
	] },
	{ title: guide.find, answer: guide.records, links: [
		{ title: i18n.ts._communityProfile.saved, to: '/my/favorites' },
		{ title: i18n.ts._communityProfile.drafts, to: '/my/drafts' },
	] },
	{ title: guide.recoveryTitle, answer: guide.recoveryText, links: [
		{ title: i18n.ts._communityProfile.drafts, to: '/my/drafts' },
	] },
	{ title: guide.safety, answer: guide.report, links: [
		{ title: i18n.ts._communityGrowth.reports, to: '/my/reports' },
		{ title: i18n.ts._postTools.filters, to: '/settings/mute-block' },
	] },
];
const userEnv = ref<UserEnvironment | null>(null);

async function onOpened() {
	if (userEnv.value == null) {
		userEnv.value = await getUserEnvironment();
	}
}

definePage(() => ({
	title: guide.help,
	icon: 'ti ti-help-circle',
}));
</script>

<style lang="scss" module>
.guide {
	background: var(--MI_THEME-panel);
	border-radius: 14px;
	padding-inline: 18px;
	overflow-wrap: anywhere;

	details + details { border-top: 1px solid var(--MI_THEME-divider); }
	summary {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		cursor: pointer;
		padding: 16px 0;
		font-weight: 600;
		list-style: none;
		i { color: var(--MI_THEME-fgTransparentWeak); }
	}
	summary::-webkit-details-marker { display: none; }
	details[open] summary i { transform: rotate(180deg); }
	p { margin: 0; padding-bottom: 12px; line-height: 1.75; }
}

.resources {
	padding-top: 12px;
	border-bottom: 1px solid var(--MI_THEME-divider);

	strong { display: block; margin: 4px 0 8px; }
	p { padding-bottom: 0; }
}

.links {
	display: flex;
	flex-wrap: wrap;
	column-gap: 18px;
	padding-bottom: 8px;

	a, button { display: inline-flex; align-items: center; min-height: 44px; }
}
</style>
