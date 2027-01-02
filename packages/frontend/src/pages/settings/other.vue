<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker :class="ui.organized" path="/settings/other" :label="i18n.ts._communityPreferences.backupData" :keywords="['other']" icon="ti ti-folder-cog">
	<h2 :class="ui.sectionTitle"><i class="ti ti-file-database" aria-hidden="true"></i>{{ labels.accountDataGroup }}</h2>
	<MkA v-for="item in links" :key="item.to" :class="ui.row" :to="item.to">
		<i class="ti" :class="item.icon" aria-hidden="true"></i><span>{{ item.title }}</span><i class="ti ti-chevron-right" aria-hidden="true"></i>
	</MkA>
	<details v-if="devMode" :class="ui.details">
		<summary>{{ i18n.ts._simpleSettings.extensions }}</summary>
		<MkA v-for="item in toolLinks" :key="item.to" :class="ui.row" :to="item.to">
			<i class="ti" :class="item.icon" aria-hidden="true"></i><span>{{ item.title }}</span><i class="ti ti-chevron-right" aria-hidden="true"></i>
		</MkA>
	</details>
	<h2 :class="ui.sectionTitle"><i class="ti ti-tool" aria-hidden="true"></i>{{ labels.deviceTools }}</h2>
	<SearchMarker markerId="clearCache" data-in-app-search-marker-id="clearCache" :keywords="['cache', 'clear']" icon="ti ti-trash">
		<button class="_button" :class="ui.row" @click="confirmClearCache">
			<i class="ti ti-trash" aria-hidden="true"></i><span><SearchLabel>{{ i18n.ts.clearCache }}</SearchLabel></span>
		</button>
	</SearchMarker>
	<SearchMarker v-if="devMode || $i?.isAdmin" v-slot="maintenance" :keywords="['developer-tools']" :label="i18n.ts._communityPreferences.developerTools">
		<details :class="ui.details" :open="maintenance.isParentOfTarget">
			<summary>{{ i18n.ts._communityPreferences.developerTools }}</summary>
			<div class="_gaps_m">
				<div class="_gaps_s">
					<SearchMarker v-if="devMode" v-slot="slotProps" :keywords="['experimental', 'feature', 'flags', 'technical-only']">
						<MkFolder :canPage="!slotProps.isParentOfTarget" :defaultOpen="slotProps.isParentOfTarget">
							<template #icon><SearchIcon><i class="ti ti-flask"></i></SearchIcon></template>
							<template #label><SearchLabel>{{ i18n.ts.experimentalFeatures }}</SearchLabel></template>

							<div class="_gaps_m">
								<MkSwitch v-model="skipNoteRender">
									<template #label>{{ i18n.ts._simpleSettings.render }}</template>
								</MkSwitch>
								<MkSwitch v-model="stackingRouterView">
									<template #label>{{ i18n.ts._simpleSettings.stack }}</template>
								</MkSwitch>
								<MkSwitch v-model="enableFolderPageView">
									<template #label>{{ i18n.ts._simpleSettings.folder }}</template>
								</MkSwitch>
								<MkSwitch v-model="enableHapticFeedback">
									<template #label>{{ i18n.ts._simpleSettings.haptic }}</template>
								</MkSwitch>
								<MkSwitch v-model="enableWebTranslatorApi">
									<template #label>{{ i18n.ts._simpleSettings.translator }}</template>
								</MkSwitch>
							</div>
						</MkFolder>
					</SearchMarker>

					<SearchMarker :keywords="['developer', 'mode', 'debug', i18n.ts.developer]" icon="ti ti-code">
						<label :class="ui.toggle">
							<SearchLabel>{{ i18n.ts.devMode }}</SearchLabel>
							<input v-model="devMode" type="checkbox" role="switch"/>
						</label>
					</SearchMarker>
				</div>

				<FormLink v-if="devMode" to="/registry"><template #icon><i class="ti ti-adjustments"></i></template>{{ i18n.ts.registry }}</FormLink>

				<MkButton v-if="devMode" @click="resetAllTips"><i class="ti ti-bulb"></i> {{ i18n.ts.redisplayAllTips }}</MkButton>
				<MkButton v-if="devMode" @click="hideAllTips"><i class="ti ti-bulb-off"></i> {{ i18n.ts.hideAllTips }}</MkButton>
			</div>
		</details>
	</SearchMarker>
</SearchMarker>
</template>

<script lang="ts" setup>
import ui from './account.module.scss';
import { watch } from 'vue';
import MkSwitch from '@/components/MkSwitch.vue';
import FormLink from '@/components/form/link.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkButton from '@/components/MkButton.vue';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { $i } from '@/i.js';
import { prefer } from '@/preferences.js';
import { hideAllTips as _hideAllTips, resetAllTips as _resetAllTips } from '@/tips.js';
import { suggestReload } from '@/utility/reload-suggest.js';
import { clearCache } from '@/utility/clear-cache.js';

const labels = i18n.ts._communityPreferences;

const skipNoteRender = prefer.model('skipNoteRender');
const devMode = prefer.model('devMode');
const stackingRouterView = prefer.model('experimental.stackingRouterView');
const enableFolderPageView = prefer.model('experimental.enableFolderPageView');
const enableHapticFeedback = prefer.model('experimental.enableHapticFeedback');
const enableWebTranslatorApi = prefer.model('experimental.enableWebTranslatorApi');

watch(skipNoteRender, () => {
	suggestReload();
});

async function confirmClearCache() {
	const { canceled } = await os.confirm({ type: 'question', title: i18n.ts.clearCache, text: i18n.ts._communityPreferences.clearCacheConfirm, okText: i18n.ts.clearCache });
	if (!canceled) await clearCache();
}

function resetAllTips() {
	_resetAllTips();
	os.success();
}

function hideAllTips() {
	_hideAllTips();
	os.success();
}

definePage(() => ({
	title: labels.backupData,
	icon: 'ti ti-folder-cog',
}));
const links = [
	{ title: labels.backupSettings, to: '/settings/profiles', icon: 'ti-settings-cog' },
	{ title: labels.dataArchive, to: '/settings/account-data', icon: 'ti-package' },
];
const toolLinks = [
	{ title: i18n.ts._settings.serviceConnection, to: '/settings/connect', icon: 'ti-link' },
	{ title: i18n.ts.plugins, to: '/settings/plugin', icon: 'ti-plug' },
	{ title: i18n.ts.customCss, to: '/settings/custom-css', icon: 'ti-code' },
];

</script>
