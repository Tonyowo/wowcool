<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker :class="ui.organized" path="/settings/theme" :label="i18n.ts._communityPreferences.appearance" :keywords="['theme']" icon="ti ti-palette">
	<div @dragover.prevent.stop="onDragover" @drop.prevent.stop="onDrop">
		<h2 :class="ui.sectionTitle"><i class="ti ti-sun" aria-hidden="true"></i>{{ labels.colorMode }}</h2>
		<div :class="$style.modes">
			<button v-for="option in modes" :key="option.theme.id" class="_button" :aria-pressed="store.r.darkMode.value === option.dark" @click="option.dark !== store.r.darkMode.value && toggleDarkMode()">
				<span :style="option.style" aria-hidden="true">
					<MkAvatar v-if="$i" :user="$i" :link="false" :preview="false" style="width: 28px; height: 28px;"/>
				</span>
				<i v-if="store.r.darkMode.value === option.dark" class="ti ti-check" aria-hidden="true"></i>
				{{ option.dark ? i18n.ts.dark : i18n.ts.light }}
			</button>
		</div>
		<label :class="ui.toggle">{{ labels.system }}<input v-model="syncDeviceDarkMode" type="checkbox" role="switch"/></label>
		<MkInfo v-if="isSafeMode" warn>{{ i18n.ts.themeIsDefaultBecauseSafeMode }}</MkInfo>
		<SearchMarker v-else :keywords="['light', 'dark', 'theme']">
			<label :class="ui.choice"><SearchLabel>{{ i18n.ts.theme }}</SearchLabel>
				<select v-model="pairId">
					<option v-for="pair in themePairs" :key="pair.light.id" :value="pair.light.id">{{ themeName(pair.light) }}</option>
				</select>
			</label>
		</SearchMarker>
	</div>
	<p :class="ui.hint">{{ labels.instant }}</p>
	<details v-reveal-search :class="ui.details">
		<summary>{{ prefer.r.devMode.value ? i18n.ts.advancedSettings : i18n.ts.syncBetweenDevices }}</summary>
		<div class="_gaps_m">
			<MkA v-if="prefer.r.devMode.value" to="/theme-editor" :class="ui.row"><i class="ti ti-brush" aria-hidden="true"></i><span>{{ i18n.ts._toolbox.edit }}</span><i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
			<SearchMarker :keywords="['sync', 'themes', 'devices']">
				<MkSwitch :modelValue="themesSyncEnabled" @update:modelValue="changeThemesSyncEnabled">
					<template #label><i class="ti ti-cloud-cog"></i> <SearchLabel>{{ i18n.ts._settings.enableSyncThemesBetweenDevices }}</SearchLabel></template>
				</MkSwitch>
			</SearchMarker>
		</div>
	</details>
</SearchMarker>
</template>

<script lang="ts" setup>
import ui from './account.module.scss';
import { useRevealSearch } from './reveal-search.js';
import { computed, ref, watch } from 'vue';
import { isSafeMode } from '@@/js/config.js';
import MkSwitch from '@/components/MkSwitch.vue';
import MkInfo from '@/components/MkInfo.vue';
import { activeThemePair as selectedPair, handleThemeInstallError, installTheme, themeName } from '@/theme.js';
import { $i } from '@/i.js';
import baseLight from '@@/themes/_light.json5';
import baseDark from '@@/themes/_dark.json5';
import { compile, themePairs } from '@@/js/theme.js';
import { isDeviceDarkmode } from '@/utility/is-device-darkmode.js';
import { toggleDarkMode } from '@/utility/toggle-dark-mode.js';
import { store } from '@/store.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { prefer } from '@/preferences.js';
import { getPlainDragData } from '@/drag-and-drop.js';

const vRevealSearch = useRevealSearch();
const labels = i18n.ts._communityPreferences;

const pairId = computed({
	get: () => selectedPair.value.light.id,
	set(id: string) {
		const pair = themePairs.find(item => item.light.id === id);
		if (!pair) return;
		prefer.commit('lightTheme', pair.light);
		prefer.commit('darkTheme', pair.dark);
	},
});

const syncDeviceDarkMode = prefer.model('syncDeviceDarkMode');

watch(syncDeviceDarkMode, () => {
	if (syncDeviceDarkMode.value) {
		store.set('darkMode', isDeviceDarkmode());
	}
});

const themesSyncEnabled = ref(prefer.isSyncEnabled('themes'));

function changeThemesSyncEnabled(value: boolean) {
	if (value) {
		prefer.enableSync('themes').then((res) => {
			if (res == null) return;
			if (res.enabled) themesSyncEnabled.value = true;
		});
	} else {
		prefer.disableSync('themes');
		themesSyncEnabled.value = false;
	}
}

function onDragover(ev: DragEvent) {
	if (!ev.dataTransfer) return;

	if (ev.dataTransfer.types[0] === 'text/plain') {
		ev.dataTransfer.dropEffect = 'copy';
	} else {
		ev.dataTransfer.dropEffect = 'none';
	}

	return false;
}

async function onDrop(ev: DragEvent) {
	if (!ev.dataTransfer) return;

	const code = getPlainDragData(ev);
	if (code != null) {
		try {
			await installTheme(code);
		} catch (err) {
			handleThemeInstallError(err);
		}
	}
}

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: labels.appearance,
	icon: 'ti ti-palette',
}));

const modes = computed(() => [selectedPair.value.light, selectedPair.value.dark].map((theme, index) => {
	const dark = index === 1;
	const base = dark ? baseDark : baseLight;
	const palette = compile({ ...theme, props: { ...base.props, ...theme.props } });
	return { dark, theme, style: { backgroundColor: palette.panel, '--line': palette.divider, '--accent': palette.primaryButton } };
}));

</script>

<style module>
.modes {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 12px;
	padding: 10px 0;

	> button {
		position: relative;
		display: grid;
		padding: clamp(8px, 3cqi, 16px);
		gap: 9px;
		background: var(--MI_THEME-bg);
		border-radius: 13px;

		&[aria-pressed=true] { font-weight: 600; box-shadow: inset 0 0 0 2px var(--MI_THEME-accent); }
		&:focus-visible { outline-offset: 3px; }
		> i {
			position: absolute;
			inset: 5px 5px auto auto;
			display: grid;
			place-items: center;
			height: 20px;
			width: 20px;
			border-radius: 50%;
			background: var(--MI_THEME-primaryButton);
			color: var(--MI_THEME-primaryButtonFg);
			font-size: 14px;
		}
		> span {
			display: grid;
			grid-template-columns: 28px minmax(0, 1fr);
			grid-template-rows: repeat(2, 12px);
			align-items: center;
			gap: 4px 10px;
			padding: clamp(10px, 3cqi, 16px);
			border-radius: var(--MI-controlRadius);

			> * { grid-row: span 2; }

			&::before, &::after { content: ''; grid-column: 2; height: 6px; border-radius: 4px; }
			&::before { grid-row: 1; width: 60%; background: var(--accent); }
			&::after { grid-row: 2; background: var(--line); }
		}
	}
}

</style>
