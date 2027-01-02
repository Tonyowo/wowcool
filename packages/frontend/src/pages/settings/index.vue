<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<template #header>
		<MkProfileHeader v-if="!panelPage && !desktopProfile" class="settingsHeader" :title="inSection ? sectionTitle : i18n.ts.settings" :parentPath="inSection ? '/settings' : undefined">
			<MkA v-if="inSection && currentPage?.route.name === 'profile' && $i" class="_button" :to="userPage($i)" :aria-label="i18n.ts._community.myPage">
				<i class="ti ti-user-circle" aria-hidden="true"></i>
			</MkA>
			<button v-else-if="narrow || !prefer.r.communityDesktopNavigation.value" class="_button" :aria-label="store.r.darkMode.value ? labels.lightMode : labels.darkMode" @click="toggleDarkMode">
				<i class="ti" :class="store.r.darkMode.value ? 'ti-sun' : 'ti-moon'" aria-hidden="true"></i>
			</button>
		</MkProfileHeader>
	</template>
	<div class="settingsFrame" :class="{ accountPanel: panelPage || desktopProfile, editing: inSection }">
		<div ref="el" class="vvcocwet" :class="{ wide: !narrow }">
			<div class="body">
				<nav v-show="!inSection" class="nav" :aria-label="i18n.ts.settings">
					<div class="_gaps_s">
						<MkInfo v-if="emailNotConfigured && !inSection && narrow" warn class="info">{{ i18n.ts.emailNotConfiguredWarning }} <MkA to="/settings/email" class="_link configure">{{ i18n.ts.configure }}</MkA></MkInfo>
						<MkSuperMenu :def="menuDef" :settingsList="narrow ? 'mobile' : 'desktop'" :searchIndex="searchIndex"></MkSuperMenu>
					</div>
				</nav>
				<div v-if="!narrow || inSection" class="main">
					<MkProfileHeader v-if="desktopProfile" class="profileHeader" :title="i18n.ts.profile">
						<button v-if="!prefer.r.communityDesktopNavigation.value" class="_button" :aria-label="store.r.darkMode.value ? labels.lightMode : labels.darkMode" @click="toggleDarkMode">
							<i class="ti" :class="store.r.darkMode.value ? 'ti-sun' : 'ti-moon'" aria-hidden="true"></i>
						</button>
						<MkA v-else-if="$i" class="_button" :to="userPage($i)" :aria-label="i18n.ts._community.myPage">
							<i class="ti ti-user-circle" aria-hidden="true"></i>
						</MkA>
					</MkProfileHeader>
					<div style="container-type: inline-size;">
						<AccountPanel v-if="preferencePanel" :title="sectionTitle" preferences :securityChild="currentPage?.route.path === '/apps'" :parentPath="parentPath">
							<NestedRouterView/>
						</AccountPanel>
						<NestedRouterView v-else>
							<template v-if="panelPage" #fallback="{ failed, retry }">
								<AccountPanel :title="pendingSection?.title ?? sectionTitle" :parentPath="pendingSection?.parentPath" :securityChild="currentPage?.route.name === 'email'">
									<MkError v-if="failed" @retry="retry"/>
									<MkLoading v-else/>
								</AccountPanel>
							</template>
						</NestedRouterView>
					</div>
				</div>
			</div>
		</div>
	</div>
</PageWithHeader>
</template>

<script setup lang="ts">
import AccountPanel from './account-panel.vue';
import { accountSection } from './account-section.js';
import { computed, nextTick, onActivated, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import type { PageMetadata } from '@/page.js';
import type { SuperMenuDef } from '@/components/MkSuperMenu.vue';
import { observedWidth } from '@/utility/observed-width.js';
import { i18n } from '@/i18n.js';
import { getScrollContainer } from '@@/js/scroll.js';
import { userPage } from '@@/js/user.js';
import MkProfileHeader from '@/components/MkProfileHeader.vue';
import { toggleDarkMode } from '@/utility/toggle-dark-mode.js';
import MkInfo from '@/components/MkInfo.vue';
import MkSuperMenu from '@/components/MkSuperMenu.vue';
import { $i } from '@/i.js';
import { prefer } from '@/preferences.js';
import { hideList } from '@/utility/temporary-hide.js';
import { visibleSettings } from '@/utility/settings-visibility.js';
import { instance } from '@/instance.js';
import { definePage, provideMetadataReceiver, provideReactiveMetadata } from '@/page.js';
import { usePanelScroll } from '@/composables/use-panel-scroll.js';
import { useRouter } from '@/router.js';
import { store } from '@/store.js';
import { filterSearchIndexes, genSearchIndexes } from '@/utility/inapp-search.js';

const allSettings = await import('search-index:settings').then(({ searchIndexes }) => {
	let items = genSearchIndexes(searchIndexes);
	if (instance.federation === 'none') {
		const hiddenTerms = new Set<string>([
			i18n.ts._followApproval.local, i18n.ts._followApproval.localDescription,
			i18n.ts._followApproval.remote, i18n.ts._followApproval.remoteDescription,
		]);
		items = filterSearchIndexes(items, item => !item.keywords.includes('federation'))
			.map(item => ({ ...item, keywords: item.keywords.filter(term => !hiddenTerms.has(term)) }));
	}
	if (!$i?.isAdmin) return filterSearchIndexes(items, item => !item.keywords.includes('drive-upload-folder'));
	return items;
});

const searchIndex = computed(() => visibleSettings(allSettings, prefer.r.devMode.value, prefer.r.communityDesktopNavigation.value, instance.enableEmail, $i?.policies, {
	developerTools: !!$i?.isAdmin,
	hardWords: !!$i?.hardMutedWords?.length,
	temporary: !!hideList()?.rules.value.length,
}));

const indexInfo = {
	title: i18n.ts.settings,
	icon: 'ti ti-settings',
	hideHeader: true,
};
const INFO = ref<PageMetadata>(indexInfo);
const el = useTemplateRef('el');
const childInfo = ref<{ path?: string; title: string } | null>(null);

const router = useRouter();

const NARROW_THRESHOLD = 710;
const narrow = ref(window.innerWidth < NARROW_THRESHOLD);

const currentPage = computed(() => router.currentRef.value.child);
usePanelScroll(router, '/settings', el, panel => getScrollContainer(panel));
const pendingSection = computed(() => accountSection(currentPage.value?.route.path, currentPage.value?.props.get('section')));

const desktopProfile = computed(() => !narrow.value && currentPage.value?.route.name === 'profile');

const menuSection = computed(() => {
	const route = currentPage.value?.route;
	if (route?.path === '/apps') return 'security';
	if (route?.path === '/custom-css') return 'other';
	return route?.name ?? '';
});

const parentPath = computed(() => {
	const path = currentPage.value?.route.path;
	if (path === '/plugin/install') return '/settings/plugin';
	if (path?.startsWith('/webhook/')) return '/settings/connect';
	if (path === '/custom-css') return '/settings/other';
	switch (currentPage.value?.route.name) {
		case 'avatarDecoration': return '/settings/profile';
		case 'deck':
		case 'statusbar': return '/settings/navbar';
		case 'connect':
		case 'plugin': return '/settings/other';
		case 'sounds': return '/settings/notifications';
		case 'profiles':
		case 'account-data': return '/settings/other';
		default: return '/settings';
	}
});
const preferencePanel = computed(() => ['notifications', 'sounds', 'theme', 'preferences', 'navbar', 'emoji-palette', 'avatarDecoration', 'other', 'drive', 'statusbar', 'plugin', 'account-data', 'connect', 'deck', 'profiles'].includes(currentPage.value?.route.name ?? ''));
const panelPage = computed(() => preferencePanel.value || ['mute-block', 'security', 'privacy', 'accounts', 'email'].includes(currentPage.value?.route.name ?? ''));

let layoutFrame: number | undefined;
const ro = new ResizeObserver(entries => {
	if (layoutFrame != null) cancelAnimationFrame(layoutFrame);
	if (!entries.length) return;
	const width = observedWidth(entries[0]);
	if (!width || (width < NARROW_THRESHOLD) === narrow.value) return;

	// Switching columns changes the observed panel height. Leave the resize delivery cycle first.
	layoutFrame = requestAnimationFrame(() => {
		layoutFrame = undefined;
		if (el.value?.isConnected && el.value.offsetWidth > 0) narrow.value = el.value.offsetWidth < NARROW_THRESHOLD;
	});
});

const labels = i18n.ts._communityLayout;
const prefs = i18n.ts._communityPreferences;

const menuDef = computed<SuperMenuDef[]>(() => [{
	title: labels.account,
	items: [{
		icon: 'ti ti-user-edit',
		text: i18n.ts.profile,
		to: '/settings/profile',
		active: ['profile', 'avatarDecoration'].includes(currentPage.value?.route.name ?? ''),
	}, {
		icon: 'ti ti-user-share',
		text: prefs.accountHub,
		to: '/settings/accounts',
		active: currentPage.value?.route.name === 'accounts',
	}, {
		icon: 'ti ti-shield-check',
		text: i18n.ts._communityAccount.security,
		to: '/settings/security',
		active: ['security', 'email'].includes(menuSection.value),
	}, {
		icon: 'ti ti-lock-access',
		text: i18n.ts._communityAccount.privacyTitle,
		to: '/settings/privacy',
		active: currentPage.value?.route.name === 'privacy',
	}, {
		icon: 'ti ti-ban',
		text: i18n.ts._communityProtection.title,
		to: '/settings/mute-block',
		active: currentPage.value?.route.name === 'mute-block',
	}],
}, {
	title: prefs.displayAndAlerts,
	items: [{
		icon: 'ti ti-bell',
		text: prefs.noticeSounds,
		to: '/settings/notifications',
		active: ['notifications', 'sounds'].includes(currentPage.value?.route.name ?? ''),
	}, {
		icon: 'ti ti-palette',
		text: prefs.appearance,
		to: '/settings/theme',
		active: currentPage.value?.route.name === 'theme',
	}, {
		icon: 'ti ti-typography',
		text: prefs.reading,
		to: '/settings/preferences',
		active: menuSection.value === 'preferences',
	}, {
		icon: 'ti ti-layout-sidebar',
		text: i18n.ts._simpleSettings.layout,
		to: '/settings/navbar',
		active: ['navbar', 'deck', 'statusbar'].includes(currentPage.value?.route.name ?? ''),
	}],
}, {
	title: prefs.mediaAndData,
	items: [{
		icon: 'ti ti-photo-cog',
		text: i18n.ts._mediaManager.media,
		to: '/settings/drive',
		active: currentPage.value?.route.name === 'drive',
	}, {
		icon: 'ti ti-mood-cog',
		text: prefs.emoji,
		to: '/settings/emoji-palette',
		active: currentPage.value?.route.name === 'emoji-palette',
	}, {
		icon: 'ti ti-folder-cog',
		text: prefs.backupData,
		to: '/settings/other',
		active: ['other', 'plugin', 'connect', 'account-data', 'profiles'].includes(menuSection.value),
	}],
}, {
	title: prefs.support,
	items: [...($i && (!instance.disableRegistration || $i.policies.canInvite) ? [{
		icon: 'ti ti-mail-forward',
		text: i18n.ts._toolbox.inviteFriends,
		to: '/invite',
	}] : []), {
		icon: 'ti ti-checklist',
		text: i18n.ts._discipline.title,
		to: '/my/discipline',
	}, {
		icon: 'ti ti-help-circle',
		text: i18n.ts._communityGuide.help,
		to: '/contact',
	}],
}]);

// The previous section's metadata survives until the next lazy view mounts.
const sectionTitle = computed(() => {
	const path = currentPage.value?.route.path;
	if (!path || path === '/') return i18n.ts.settings;
	if (childInfo.value?.path === path) return childInfo.value.title;
	const to = '/settings' + path;
	const entry = menuDef.value.flatMap(group => group.items).find(item => 'to' in item && item.to === to);
	return entry?.text ?? searchIndex.value.find(item => !item.parentId && item.path === to)?.label ?? i18n.ts.settings;
});

function syncLayout() {
	if (!el.value?.offsetWidth) return;
	narrow.value = el.value.offsetWidth < NARROW_THRESHOLD;
	if (!narrow.value && currentPage.value?.route.name == null) router.replace('/settings/profile');
}

onMounted(() => {
	if (el.value) ro.observe(el.value);
	syncLayout();
});

onActivated(syncLayout);

onUnmounted(() => {
	ro.disconnect();
	if (layoutFrame != null) cancelAnimationFrame(layoutFrame);
});

watch([router.currentRef, narrow], ([to, isNarrow]) => {
	if (to.route.name === 'settings' && to.child?.route.name == null && !isNarrow) {
		router.replace('/settings/profile');
	}
});

const emailNotConfigured = computed(() => $i && instance.enableEmail && instance.emailRequiredForSignup && !$i.emailVerified);

provideMetadataReceiver((metadataGetter) => {
	const info = metadataGetter();
	if (info == null) {
		childInfo.value = null;
	} else {
		childInfo.value = { path: currentPage.value?.route.path, title: info.title };
		INFO.value.needWideArea = info.needWideArea ?? undefined;
	}
});
provideReactiveMetadata(INFO);

const inSection = computed(() => narrow.value && currentPage.value?.route.name != null);

// Nested routes share a scroller. Enter at the top of the new form and
// return to the previous menu position without overriding search anchors.
let menuScroll = 0;
watch(() => currentPage.value?.route.path, async (path, previous) => {
	if (!path || router.currentRef.value.route.name !== 'settings' || !el.value?.isConnected) return;
	const scroller = getScrollContainer(el.value);
	if (!scroller) return;
	if (narrow.value && previous === '/') menuScroll = scroller.scrollTop;
	scroller.scrollTop = 0;
	if (narrow.value && path === '/') {
		await nextTick();
		if (currentPage.value?.route.path === '/') scroller.scrollTop = menuScroll;
	}
});

definePage(() => INFO.value);
// w 890
// h 700
</script>

<style lang="scss" scoped>
.settingsHeader { --home-width: 1012px; }
.profileHeader {
	position: sticky;
	top: 0;
	z-index: 2;
	border-radius: 0;
	border-bottom: 1px solid var(--MI_THEME-divider);
}
.configure { white-space: nowrap; }

.settingsFrame {
	width: min(1012px, 100%);
	margin: 16px auto;
	padding-bottom: env(safe-area-inset-bottom);

	&.editing, &.accountPanel { margin-top: 0; }
	&.accountPanel .vvcocwet.wide > .body > .nav { border-radius: 0 0 var(--MI-radius) var(--MI-radius); }
	&:not(.editing) .vvcocwet:not(.wide) { padding-inline: 10px; box-sizing: border-box; width: 100%; }
	@media (min-width: 710px) and (max-width: 960px) { width: calc(100% - 20px); }

	@media (max-width: 600px) { margin-top: 12px; }
}

@media (min-width: 1200px) {
	.settingsFrame {
		.vvcocwet.wide > .body { grid-template-columns: 242px minmax(0, 1fr); gap: 20px; }
		.vvcocwet.wide > .body > .nav { padding-inline: 14px; }
	}
}

.vvcocwet.wide > .body {
	display: grid;
	grid-template-columns: 230px minmax(0, 1fr);
	gap: 16px;
	align-items: start;

	> .nav {
		position: sticky;
		top: var(--MI-stickyTop, 0px);
		max-height: calc(100cqh - var(--MI-stickyTop, 0px) - 16px);
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
		box-sizing: border-box;
		padding: 15px 12px;
		background: var(--MI_THEME-panel);
		border-radius: var(--MI-radius);
		box-shadow: var(--home-shadow);
	}
}
</style>
