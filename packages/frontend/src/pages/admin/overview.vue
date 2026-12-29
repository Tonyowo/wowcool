<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
<div class="_spacer" style="--MI_SPACER-w: 1000px;">
	<div :class="$style.root">
		<XStats :class="[$style.section, $style.full]"/>

		<section :class="[$style.section, $style.full]">
			<h3><MkA to="/admin/users" class="_link">{{ i18n.ts.recentlyRegisteredUsers }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA><span v-if="online != null" :class="$style.online">{{ i18n.ts.online }} · {{ online }}</span></h3>
			<XUsers/>
		</section>

		<MkFolder :class="$style.full" :canPage="false" @opened="showActivity = true" @closed="showActivity = false">
			<template #icon><i class="ti ti-chart-grid-dots" aria-hidden="true"></i></template>
			<template #label>{{ i18n.ts._communityPanel.activityMap }}</template>
			<XHeatmap v-if="showActivity"/>
		</MkFolder>
		<MkFolder :class="$style.full" :canPage="false" @opened="showVisits = true" @closed="showVisits = false">
			<template #icon><i class="ti ti-chart-bar" aria-hidden="true"></i></template>
			<template #label>{{ i18n.ts._communityPulse.legacyVisits }}</template>
			<XActiveUsers v-if="showVisits"/>
		</MkFolder>
		<MkFolder :class="$style.full" :canPage="false" @opened="showRetention = true" @closed="showRetention = false">
			<template #icon><i class="ti ti-calendar-repeat" aria-hidden="true"></i></template>
			<template #label>{{ i18n.ts._communityPulse.legacyRetention }}</template>
			<small>{{ i18n.ts._communityPulse.legacyHint }}</small>
			<XRetention v-if="showRetention"/>
		</MkFolder>

		<MkFolder v-if="iAmAdmin && instance.federation !== 'none'" :class="$style.full" :canPage="false" @opened="showFederation = true" @closed="showFederation = false">
			<template #icon><i class="ti ti-whirl" aria-hidden="true"></i></template>
			<template #label>{{ i18n.ts._communityPanel.federationStats }}</template>
			<div v-if="showFederation" :class="$style.root">
				<MkFoldableSection :class="[$style.section, $style.full]">
					<template #header>{{ i18n.ts.federation }}</template>
					<XFederation/>
				</MkFoldableSection>

				<MkFoldableSection :class="[$style.section, $style.full]">
					<template #header>{{ i18n.ts._communityTools.servers }}</template>
					<XInstances/>
				</MkFoldableSection>

				<MkFoldableSection :class="[$style.section, $style.full]">
					<template #header>{{ i18n.ts._communityTools.requests }}</template>
					<XApRequests/>
				</MkFoldableSection>

				<MkFoldableSection :class="$style.section">
					<template #header>{{ i18n.ts._communityPanel.deliver }}</template>
					<XQueue domain="deliver"/>
				</MkFoldableSection>

				<MkFoldableSection :class="$style.section">
					<template #header>{{ i18n.ts._communityPanel.inbox }}</template>
					<XQueue domain="inbox"/>
				</MkFoldableSection>
			</div>
		</MkFolder>
	</div>
</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { onMounted, ref } from 'vue';
import XFederation from './overview.federation.vue';
import XInstances from './overview.instances.vue';
import XQueue from './overview.queue.vue';
import XApRequests from './overview.ap-requests.vue';
import XUsers from './overview.users.vue';
import XActiveUsers from './overview.active-users.vue';
import XStats from './overview.stats.vue';
import XRetention from './overview.retention.vue';
import XHeatmap from './overview.heatmap.vue';
import { misskeyApiGet } from '@/utility/misskey-api.js';
import { instance } from '@/instance.js';
import { iAmAdmin } from '@/i.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import MkFolder from '@/components/MkFolder.vue';
import MkFoldableSection from '@/components/MkFoldableSection.vue';

const online = ref<number | null>(null);
onMounted(async () => {
	try {
		online.value = (await misskeyApiGet('get-online-users-count')).count;
	} catch {
		// The weekly chart is independent of the online snapshot.
	}
});

const showVisits = ref(false);
const showActivity = ref(false);
const showRetention = ref(false);
const showFederation = ref(false);

definePage(() => ({
	title: i18n.ts._communityTools.overview,
	icon: 'ti ti-activity',
}));
</script>

<style lang="scss" module>
.root {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	align-items: start;
	gap: var(--community-feed-gap, 16px);
}

.section {
	min-width: 0;
	padding: clamp(12px, 2cqi, 18px);
	box-shadow: var(--home-shadow);
	border: 1px solid var(--MI_THEME-divider);
	border-radius: var(--MI-radius);
	background: var(--MI_THEME-panel);
	h3 { margin: 0 0 12px; font-size: var(--MI-sectionTitle); line-height: 1.5; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
}

.online {
	color: var(--MI_THEME-accent);
	background: var(--MI_THEME-accentedBg);
	padding: 5px 10px;
	border-radius: 18px;
	font-size: .86rem;
	font-weight: 500;
	font-variant-numeric: tabular-nums;
}

@container adminForm (min-width: 660px) {
	.root { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.full { grid-column: 1 / -1; }
}
</style>
