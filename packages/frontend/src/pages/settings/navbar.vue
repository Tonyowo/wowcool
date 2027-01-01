<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker :class="ui.organized" path="/settings/navbar" :label="i18n.ts._simpleSettings.layout" icon="ti ti-layout-sidebar" :keywords="['navbar', 'menu', 'sidebar']">
	<section v-if="canChooseFeed">
		<h2 :class="ui.sectionTitle"><i class="ti ti-home" aria-hidden="true"></i>{{ i18n.ts._community.home }}</h2>
		<SearchMarker :keywords="['home', 'timeline', 'following', 'plaza']">
			<MkPreferenceContainer k="homeDefaultFeed" :menuLabel="labels.homeDefaultFeed">
				<label :class="ui.choice"><SearchLabel>{{ i18n.ts._communityPreferences.homeDefaultFeed }}</SearchLabel>
					<select v-model="homeDefaultFeed" :aria-label="labels.homeDefaultFeed">
						<option value="local">{{ i18n.ts._community.local }}</option>
						<option value="home">{{ i18n.ts._community.following }}</option>
					</select>
				</label>
			</MkPreferenceContainer>
		</SearchMarker>
		<SearchMarker :keywords="['home', 'tabs', 'order']">
			<MkPreferenceContainer k="homeFirstFeed" :menuLabel="labels.homeTabOrder">
				<label :class="ui.choice"><SearchLabel>{{ i18n.ts._communityPreferences.homeTabOrder }}</SearchLabel>
					<select v-model="homeFirstFeed" :aria-label="labels.homeTabOrder">
						<option value="local">{{ i18n.ts._community.local }} → {{ i18n.ts._community.following }}</option>
						<option value="home">{{ i18n.ts._community.following }} → {{ i18n.ts._community.local }}</option>
					</select>
				</label>
			</MkPreferenceContainer>
		</SearchMarker>
		<p :class="ui.hint">{{ labels.homeTabHint }}</p>
	</section>
	<template v-for="layout in desktop ? ['desktop', 'mobile'] : ['mobile', 'desktop']" :key="layout">
		<details v-if="layout === 'mobile'" v-reveal-search :class="ui.details" :open="!desktop">
			<summary><span :class="ui.sectionTitle"><i class="ti ti-device-mobile" aria-hidden="true"></i>{{ labels.gestures }}</span></summary>
			<SearchMarker :keywords="['swipe', 'horizontal', 'tab']">
				<MkPreferenceContainer k="enableHorizontalSwipe" :menuLabel="i18n.ts.enableHorizontalSwipe">
					<label :class="ui.toggle"><SearchLabel>{{ i18n.ts.enableHorizontalSwipe }}</SearchLabel><input v-model="enableHorizontalSwipe" type="checkbox" role="switch"/></label>
				</MkPreferenceContainer>
			</SearchMarker>
			<SearchMarker :keywords="['swipe', 'pull', 'refresh']">
				<MkPreferenceContainer k="enablePullToRefresh" :menuLabel="i18n.ts._settings.enablePullToRefresh">
					<label :class="ui.toggle"><SearchLabel>{{ i18n.ts._settings.enablePullToRefresh }}</SearchLabel><input v-model="enablePullToRefresh" type="checkbox" role="switch"/></label>
				</MkPreferenceContainer>
			</SearchMarker>
		</details>
		<details v-else v-reveal-search :class="ui.details" :open="desktop">
			<summary><span :class="ui.sectionTitle"><i class="ti ti-device-desktop" aria-hidden="true"></i>{{ labels.desktopLayout }}</span></summary>
			<label :class="ui.choice">{{ labels.desktop }}
				<select v-model="menuDisplay">
					<option value="sideFull">{{ labels.full }}</option>
					<option value="sideIcon">{{ labels.icons }}</option>
				</select>
			</label>
			<MkPreferenceContainer k="communitySidebar" :menuLabel="labels.sidebar">
				<label :class="[ui.choice, $style.sidebar]">{{ labels.sidebar }}
					<select v-model="communitySidebar">
						<option :value="true">{{ labels.sidebarFeed }}</option>
						<option :value="false">{{ i18n.ts.widgets }}</option>
					</select>
				</label>
			</MkPreferenceContainer>
		</details>
	</template>
	<p :class="ui.hint">{{ labels.syncHint }}</p>
	<details :class="ui.details">
		<summary>{{ i18n.ts.advancedSettings }}</summary>
		<MkPreferenceContainer k="communityMobileNavigation" :menuLabel="labels.mobile">
			<label :class="ui.choice">{{ labels.mobile }}
				<select v-model="communityMobileNavigation">
					<option :value="true">{{ labels.five }}</option>
					<option :value="false">{{ labels.classic }}</option>
				</select>
			</label>
		</MkPreferenceContainer>
		<MkPreferenceContainer k="communityDesktopNavigation" :menuLabel="i18n.ts._communityLayout.compact">
			<label :class="ui.toggle">{{ i18n.ts._communityLayout.compact }}<input v-model="communityDesktopNavigation" type="checkbox" role="switch"/></label>
		</MkPreferenceContainer>
		<button v-if="openWidgets && !communitySidebar" class="_button" :class="ui.row" @click="openWidgets">
			<i class="ti ti-apps" aria-hidden="true"></i><span>{{ i18n.ts.widgets }}</span>
		</button>
		<button v-if="prefer.r.devMode.value" class="_button" :class="ui.row" @click="navbarItemDef.ui.action?.($event)">
			<i class="ti ti-layout" aria-hidden="true"></i><span>{{ i18n.ts.switchUi }}</span>
		</button>
		<MkA v-if="prefer.r.devMode.value" :class="ui.row" to="/settings/deck"><i class="ti ti-layout-grid" aria-hidden="true"></i><span>{{ labels.columns }}</span></MkA>
		<MkA v-if="prefer.r.devMode.value" :class="ui.row" to="/settings/statusbar"><i class="ti ti-layout-bottombar" aria-hidden="true"></i><span>{{ i18n.ts.statusbar }}</span></MkA>
	</details>
	<details v-if="!communityDesktopNavigation" v-reveal-search :class="ui.details">
		<summary>{{ i18n.ts._simpleSettings.custom }}</summary>
		<div class="_gaps_m">
			<FormSlot>
				<template #label>{{ i18n.ts._simpleSettings.layout }}</template>
				<MkContainer :showHeader="false">
					<MkDraggable
						v-model="items"
						direction="vertical"
						manualDragStart
					>
						<template #default="{ item, dragStart }">
							<div
								v-if="item.type === '-' || navbarItemDef[item.type]"
								:class="$style.item"
							>
								<button class="_button" :class="$style.itemHandle" :aria-label="i18n.ts.sort" :disabled="items.length < 2" :draggable="true" @dragstart.stop="dragStart" @click="moveMenu($event, item.id)"><i class="ti ti-menu"></i></button>
								<i class="ti-fw" :class="[$style.itemIcon, navbarItemDef[item.type]?.icon]"></i><span :class="$style.itemText">{{ navbarItemDef[item.type]?.title ?? i18n.ts.divider }}</span>
								<button class="_button" :class="$style.itemRemove" :aria-label="i18n.ts.remove" @click="removeItem(item.id)"><i class="ti ti-x"></i></button>
							</div>
						</template>
					</MkDraggable>
				</MkContainer>
			</FormSlot>
			<div class="_buttons">
				<MkButton @click="addItem"><i class="ti ti-plus"></i> {{ i18n.ts.addItem }}</MkButton>
				<MkButton danger @click="reset"><i class="ti ti-restore"></i> {{ i18n.ts.default }}</MkButton>
				<MkButton primary class="save" @click="save"><i class="ti ti-device-floppy"></i> {{ i18n.ts.save }}</MkButton>
			</div>

			<SearchMarker :keywords="['navbar', 'sidebar', 'toggle', 'button', 'sub', 'classic-sidebar']">
				<MkPreferenceContainer k="showNavbarSubButtons">
					<MkSwitch v-model="showNavbarSubButtons">
						<template #label><SearchLabel>{{ i18n.ts._settings.showNavbarSubButtons }}</SearchLabel></template>
					</MkSwitch>
				</MkPreferenceContainer>
			</SearchMarker>
		</div>
	</details>
</SearchMarker>
</template>

<script lang="ts" setup>
import ui from './account.module.scss';
import { useRevealSearch } from './reveal-search.js';
import { computed, inject, onUnmounted, ref, unref, watch } from 'vue';
import { suggestReload } from '@/utility/reload-suggest.js';
import MkButton from '@/components/MkButton.vue';
import FormSlot from '@/components/form/slot.vue';
import MkContainer from '@/components/MkContainer.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import MkDraggable from '@/components/MkDraggable.vue';
import * as os from '@/os.js';
import { navbarItemDef } from '@/navbar.js';
import { store } from '@/store.js';
import { isAvailableBasicTimeline } from '@/timelines.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { prefer } from '@/preferences.js';
import { getInitialPrefValue } from '@/preferences/manager.js';
import { genId } from '@/utility/id.js';

const desktopQuery = window.matchMedia('(min-width: 900px)');
const desktop = ref(desktopQuery.matches);

function updateLayout() {
	desktop.value = desktopQuery.matches;
}

desktopQuery.addEventListener('change', updateLayout);
onUnmounted(() => desktopQuery.removeEventListener('change', updateLayout));
const openWidgets = inject<(() => void) | null>('openCommunityWidgets', null);
const vRevealSearch = useRevealSearch();
const labels = i18n.ts._communityPreferences;

const communityHome = inject('communityHome', ref(false));
const canChooseFeed = computed(() => communityHome.value && isAvailableBasicTimeline('home') && isAvailableBasicTimeline('local'));
const homeDefaultFeed = prefer.model('homeDefaultFeed');
const homeFirstFeed = prefer.model('homeFirstFeed');

const enableHorizontalSwipe = prefer.model('enableHorizontalSwipe');
const enablePullToRefresh = prefer.model('enablePullToRefresh');
watch([enableHorizontalSwipe, enablePullToRefresh], () => suggestReload());

const items = ref(prefer.s.menu.filter(x => x !== 'publish' && x !== 'channels').map(x => ({
	id: genId(),
	type: x,
})));
const itemTypeValues = computed(() => items.value.map(x => x.type));

const communityDesktopNavigation = prefer.model('communityDesktopNavigation');
const communitySidebar = prefer.model('communitySidebar');
const communityMobileNavigation = prefer.model('communityMobileNavigation');
const menuDisplay = store.model('menuDisplay');
const showNavbarSubButtons = prefer.model('showNavbarSubButtons');

async function addItem() {
	const menu = Object.keys(navbarItemDef).filter(k => k !== 'publish' && !itemTypeValues.value.includes(k)
		&& (navbarItemDef[k].show == null || unref(navbarItemDef[k].show))
		&& (prefer.s.devMode || !['lookup', 'tools', 'reload', 'cacheClear', 'chat', 'ui'].includes(k)));
	const { canceled, result: item } = await os.select({
		title: i18n.ts.addItem,
		items: [...menu.map(k => ({
			value: k, label: navbarItemDef[k].title,
		})), {
			value: '-', label: i18n.ts.divider,
		}],
	});
	if (canceled || item == null) return;
	items.value = [...items.value, {
		id: genId(),
		type: item,
	}];
}

function moveMenu(event: MouseEvent, id: string) {
	const index = items.value.findIndex(item => item.id === id);
	if (index < 0 || items.value.length < 2) return;

	function move(delta: number) {
		const from = items.value.findIndex(item => item.id === id);
		const to = from + delta;
		if (from < 0 || to < 0 || to >= items.value.length) return;
		const [item] = items.value.splice(from, 1);
		items.value.splice(to, 0, item);
	}

	os.popupMenu([
		index > 0 ? { text: i18n.ts._reviewUi.moveUp, icon: 'ti ti-arrow-up', action: () => move(-1) } : null,
		index < items.value.length - 1 ? { text: i18n.ts._reviewUi.moveDown, icon: 'ti ti-arrow-down', action: () => move(1) } : null,
	], event.currentTarget as HTMLElement);
}

function removeItem(itemId: string) {
	items.value = items.value.filter(i => i.id !== itemId);
}

function save() {
	prefer.commit('menu', itemTypeValues.value);
	os.success();
}

function reset() {
	items.value = getInitialPrefValue('menu').filter(x => x !== 'publish' && x !== 'channels').map(x => ({
		id: genId(),
		type: x,
	}));
}

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts._simpleSettings.layout,
	icon: 'ti ti-layout-sidebar',
}));
</script>

<style lang="scss" module>
@container (max-width: 540px) {
	label.sidebar { flex-wrap: wrap; gap: 4px; padding-block: 10px; }
	label.sidebar select { width: 100%; }
}

.item {
	position: relative;
	display: block;
	line-height: 2.85rem;
	text-overflow: ellipsis;
	overflow: hidden;
	white-space: nowrap;
	color: var(--MI_THEME-navFg);
}

.itemIcon {
	position: relative;
	width: 32px;
	margin-right: 8px;
}

.itemText {
	position: relative;
	font-size: 0.9em;
}

.itemRemove {
	position: absolute;
	z-index: 10000;
	width: 44px;
	height: 44px;
	color: var(--MI_THEME-error);
	right: 8px;
	opacity: 0.8;
}

.itemHandle {
	cursor: move;
	width: 44px;
	height: 44px;
	margin: 0 2px;
	opacity: 0.5;
}
</style>
