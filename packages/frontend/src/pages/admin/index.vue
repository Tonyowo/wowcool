<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkResult v-if="!panelAllowed" type="empty" :text="i18n.ts.permissionDeniedErrorDescription">
	<MkA class="_link" to="/">{{ i18n.ts.home }}</MkA>
</MkResult>
<div v-else ref="el" class="hiyeyicy" :class="{ wide: !narrow }">
	<nav v-show="!narrow || currentPage?.route.name == null" class="nav" :aria-label="i18n.ts.controlPanel">
		<div class="heading">
			<i class="ti ti-dashboard" aria-hidden="true"></i>
			<strong>{{ i18n.ts.controlPanel }}</strong>
			<span class="role">{{ iAmAdmin ? i18n.ts.administrator : i18n.ts._communityPanel.staff }}</span>
		</div>
		<details v-if="warnings.length" class="warnings">
			<summary>
				<i class="ti ti-alert-triangle" aria-hidden="true"></i>
				{{ i18n.ts._communityPanel.attention }}
				<b>{{ warnings.length }}</b>
				<i class="ti ti-chevron-down" aria-hidden="true"></i>
			</summary>
			<MkA v-for="item in warnings" :key="item.text" :to="item.to" class="warning">
				<span>{{ item.text }}</span>
				<span class="_link">{{ i18n.ts.configure }}</span>
			</MkA>
		</details>
		<MkSuperMenu :def="menuDef" :searchLabel="i18n.ts._communityPanel.adminSearch" :searchIndex="searchIndex" :settingsList="narrow ? 'mobile' : 'desktop'"/>
	</nav>
	<div v-if="!(narrow && currentPage?.route.name == null)" class="main _pageContainer" style="height: 100%;">
		<NestedRouterView>
			<template v-if="loadingPage" #fallback="{ failed, retry }">
				<PageWithHeader :overridePageMetadata="loadingPage">
					<MkError v-if="failed" @retry="retry"/>
					<MkLoading v-else/>
				</PageWithHeader>
			</template>
		</NestedRouterView>
	</div>
</div>
</template>

<script lang="ts" setup>
import { onActivated, onMounted, onUnmounted, provide, watch, ref, computed } from 'vue';
import type { SuperMenuDef } from '@/components/MkSuperMenu.vue';
import type { PageMetadata } from '@/page.js';
import { observedWidth } from '@/utility/observed-width.js';
import { i18n } from '@/i18n.js';
import MkSuperMenu from '@/components/MkSuperMenu.vue';
import { $i, iAmAdmin } from '@/i.js';
import { instance } from '@/instance.js';
import * as os from '@/os.js';
import { useGlobalEvent } from '@/events.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { lookupUser, lookupUserByEmail, lookupFile } from '@/utility/admin-lookup.js';
import { definePage, provideMetadataReceiver, provideReactiveMetadata } from '@/page.js';
import { usePanelScroll } from '@/composables/use-panel-scroll.js';
import { useRouter } from '@/router.js';
import { canKeepPanelOpen, showPanelEntry } from '@/utility/admin-access.js';
import { filterSearchIndexes, genSearchIndexes } from '@/utility/inapp-search.js';

const allowed = (path: string) => showPanelEntry(path, !!iAmAdmin);
const searchIndex = await import('search-index:admin').then(({ searchIndexes }) => filterSearchIndexes(genSearchIndexes(searchIndexes), item => !item.path || allowed(item.path)));

const isEmpty = (x: string | null) => x == null || x === '';

const router = useRouter();

const indexInfo = {
	title: i18n.ts.controlPanel,
	icon: 'ti ti-dashboard',
	hideHeader: true,
};

provide('shouldOmitHeaderTitle', false);

const INFO = ref<PageMetadata>(indexInfo);
const narrow = ref(false);
const el = ref<HTMLDivElement | null>(null);
const noMaintainerInformation = computed(() => isEmpty(instance.maintainerName) || isEmpty(instance.maintainerEmail));
const noBotProtection = computed(() => !instance.disableRegistration && !instance.enableHcaptcha && !instance.enableRecaptcha && !instance.enableTurnstile && !instance.enableMcaptcha);
const noEmailServer = computed(() => !instance.enableEmail);
const noInquiryUrl = computed(() => isEmpty(instance.inquiryUrl));
const warnings = computed(() => [
	{ visible: noMaintainerInformation.value, text: i18n.ts.noMaintainerInformationWarning, to: '/admin/settings' },
	{ visible: noInquiryUrl.value, text: i18n.ts.noInquiryUrlWarning, to: '/admin/settings' },
	{ visible: noBotProtection.value, text: i18n.ts.noBotProtectionWarning, to: '/admin/security' },
	{ visible: noEmailServer.value, text: i18n.ts.noEmailServerWarning, to: '/admin/email-settings' },
].filter(item => item.visible && allowed(item.to)));
const thereIsUnresolvedAbuseReport = ref<boolean | null>(null);
useGlobalEvent('abuseReportCount', count => {
	thereIsUnresolvedAbuseReport.value = count > 0;
});
const currentPage = computed(() => router.currentRef.value.child);
usePanelScroll(router, '/admin', el, (panel, path) => path === '/admin'
	? panel.querySelector<HTMLElement>(':scope > nav')
	: panel.querySelector<HTMLElement>(':scope > .main ._pageScrollable'));

misskeyApi('admin/abuse-user-reports', {
	state: 'unresolved',
	limit: 1,
}).then(reports => {
	thereIsUnresolvedAbuseReport.value ??= reports.length > 0;
}).catch(() => {
	// Keep the reports link available even if the initial badge request fails.
});

const NARROW_THRESHOLD = 720;
const ro = new ResizeObserver((entries) => {
	if (entries.length === 0) return;
	const width = observedWidth(entries[0]);
	if (width > 0) narrow.value = width < NARROW_THRESHOLD;
});

const allSections = computed<SuperMenuDef[]>(() => [{
	title: i18n.ts._communityPanel.workspace,
	items: [{
		icon: 'ti ti-activity',
		text: i18n.ts._communityTools.overview,
		to: '/admin/overview',
		active: currentPage.value?.route.name === 'overview',
	}, {
		icon: 'ti ti-chart-line',
		text: i18n.ts._communityPulse.title,
		to: '/admin/community-pulse',
		active: currentPage.value?.route.name === 'community-pulse',
	}, {
		icon: 'ti ti-speakerphone',
		text: i18n.ts.announcements,
		to: '/admin/announcements',
		active: currentPage.value?.route.name === 'announcements',
	}, {
		type: 'button',
		icon: 'ti ti-zoom-scan',
		text: i18n.ts._communityPanel.find,
		search: { key: 'adminLookup', keywords: [i18n.ts.usernameOrUserId, i18n.ts.fileIdOrUrl] },
		action: adminLookup,
	}],
}, {
	title: i18n.ts._communityPanel.governance,
	items: [{
		icon: 'ti ti-exclamation-circle',
		text: i18n.ts._communityModeration.queue,
		to: '/admin/abuses',
		badge: thereIsUnresolvedAbuseReport.value ? i18n.ts._communityModeration.pending : undefined,
		active: ['abuses', 'abuse-report-notification-recipient'].includes(currentPage.value?.route.name ?? ''),
	}, {
		icon: 'ti ti-gavel',
		text: i18n.ts._discipline.pending,
		to: '/admin/appeals',
		active: currentPage.value?.route.name === 'appeals',
	}, {
		icon: 'ti ti-message-cog',
		text: i18n.ts._communityPanel.groupAdmin,
		to: '/admin/chat-rooms',
		active: currentPage.value?.route.name === 'chat-rooms',
	}, {
		icon: 'ti ti-file-stack',
		text: i18n.ts._communityPanel.itemsAdmin,
		to: '/admin/files',
		active: currentPage.value?.route.name === 'files',
	}, {
		icon: 'ti ti-clipboard-list',
		text: i18n.ts.moderationLogs,
		to: '/admin/modlog',
		active: currentPage.value?.route.name === 'modlog',
	}],
}, {
	title: iAmAdmin ? i18n.ts._communityPanel.teamAdmin : i18n.ts.users,
	items: [{
		icon: 'ti ti-user-cog',
		text: i18n.ts._communityPanel.peopleAdmin,
		to: '/admin/users',
		active: currentPage.value?.route.name === 'users',
	}, {
		icon: 'ti ti-rosette-discount-check',
		text: i18n.ts._accountVerification.title,
		to: '/admin/verification',
		active: currentPage.value?.route.name === 'verification',
	}, {
		icon: 'ti ti-user-shield',
		text: i18n.ts._team.title,
		to: '/admin/team',
		active: currentPage.value?.route.name === 'team',
	}, {
		icon: 'ti ti-ticket',
		text: i18n.ts.invitationCode,
		to: '/admin/invites',
		active: currentPage.value?.route.name === 'invites',
	}],
}, {
	title: i18n.ts._community.topic + ' · ' + i18n.ts._kuping.name,
	items: [{
		icon: 'ti ti-category',
		text: i18n.ts._communityPanel.categoriesSync,
		to: '/admin/interests',
		active: currentPage.value?.route.name === 'interests',
	}, {
		icon: 'ti ti-file-settings',
		text: i18n.ts._kuping.links,
		to: '/admin/work-links',
		active: currentPage.value?.route.name === 'work-links',
	}, {
		icon: 'ti ti-file-star',
		text: i18n.ts._kuping.scoreAudit,
		to: '/admin/work-scores',
		active: currentPage.value?.route.name === 'work-scores',
	}],
}, {
	title: i18n.ts._communityPanel.panelSettings,
	collapsible: true,
	items: [{
		icon: 'ti ti-world-cog',
		text: i18n.ts._communityPanel.siteBasics,
		to: '/admin/settings',
		active: currentPage.value?.route.name === 'settings',
	}, {
		icon: 'ti ti-file-certificate',
		text: i18n.ts._communityPanel.rules,
		to: '/admin/moderation',
		active: currentPage.value?.route.name === 'moderation',
	}, {
		icon: 'ti ti-shield-cog',
		text: i18n.ts._communityPanel.siteSafety,
		to: '/admin/security',
		active: currentPage.value?.route.name === 'security',
	}, {
		icon: 'ti ti-mail',
		text: i18n.ts.emailServer,
		to: '/admin/email-settings',
		active: currentPage.value?.route.name === 'email-settings',
	}, {
		icon: 'ti ti-plug-connected',
		text: i18n.ts.externalServices,
		to: '/admin/external-services',
		active: currentPage.value?.route.name === 'external-services',
	}, {
		icon: 'ti ti-webhook',
		text: i18n.ts._communityPanel.webhooks,
		to: '/admin/system-webhook',
		active: currentPage.value?.route.name === 'system-webhook',
	}],
}, {
	title: i18n.ts.appearance,
	collapsible: true,
	items: [{
		icon: 'ti ti-paint',
		text: i18n.ts.branding,
		to: '/admin/branding',
		active: currentPage.value?.route.name === 'branding',
	}, {
		icon: 'ti ti-icons',
		text: i18n.ts.customEmojis,
		to: '/admin/emojis',
		active: ['emojis', 'emojis2'].includes(currentPage.value?.route.name ?? ''),
	}, {
		icon: 'ti ti-photo-edit',
		text: i18n.ts.avatarDecorations,
		to: '/admin/avatar-decorations',
		active: currentPage.value?.route.name === 'avatarDecorations',
	}],
}, {
	title: i18n.ts._communityPanel.infrastructure,
	collapsible: true,
	items: [{
		icon: 'ti ti-bolt',
		text: i18n.ts.performance,
		to: '/admin/performance',
		active: currentPage.value?.route.name === 'performance',
	}, {
		icon: 'ti ti-server',
		text: i18n.ts._mediaManager.storage,
		to: '/admin/storage',
		active: ['storage', 'object-storage'].includes(currentPage.value?.route.name ?? ''),
	}, {
		icon: 'ti ti-database',
		text: i18n.ts.database,
		to: '/admin/database',
		active: currentPage.value?.route.name === 'database',
	}, {
		icon: 'ti ti-clock-play',
		text: i18n.ts._communityQueue.heading,
		to: '/admin/job-queue',
		active: currentPage.value?.route.name === 'jobQueue',
	}, {
		icon: 'ti ti-whirl',
		text: i18n.ts.federation,
		to: '/admin/federation',
		active: currentPage.value?.route.name === 'federation',
	}, {
		icon: 'ti ti-network',
		text: i18n.ts.federationJobs,
		to: '/admin/federation-job-queue',
		active: currentPage.value?.route.name === 'federationJobQueue',
	}],
}]);

const menuDef = computed(() => allSections.value.map(section => ({
	...section,
	items: section.items.filter(item => !('to' in item) || allowed(item.to)),
})).filter(section => section.items.length));

// Only expose a loading header for destinations visible to this operator.
const loadingPage = computed(() => {
	const to = '/admin' + currentPage.value?.route.path;
	const entry = menuDef.value.flatMap(group => group.items).find(item => 'to' in item && item.to === to);
	return entry && { title: entry.text, icon: entry.icon };
});

onMounted(() => {
	if (el.value != null) {
		ro.observe(el.value);
		narrow.value = el.value.offsetWidth < NARROW_THRESHOLD;
	}
	if (currentPage.value?.route.name == null && !narrow.value) {
		router.replace('/admin/overview');
	}
});

onActivated(() => {
	if (el.value != null) {
		narrow.value = el.value.offsetWidth < NARROW_THRESHOLD;
	}
	if (currentPage.value?.route.name == null && !narrow.value) {
		router.replace('/admin/overview');
	}
});

onUnmounted(() => {
	ro.disconnect();
});

watch([router.currentRef, narrow], ([to, isNarrow]) => {
	if (to.route.path === '/admin' && to.child?.route.name == null && !isNarrow) {
		router.replace('/admin/overview');
	}
});

provideMetadataReceiver((metadataGetter) => {
	const info = metadataGetter();
	INFO.value.needWideArea = info?.needWideArea;
});
provideReactiveMetadata(INFO);

const panelAllowed = computed(() => canKeepPanelOpen($i, iAmAdmin));
let lookup: AbortController | undefined;

function cancelLookup() {
	lookup?.abort();
	lookup = undefined;
}

watch(panelAllowed, active => {
	if (!active) cancelLookup();
}, { flush: 'sync' });
onUnmounted(cancelLookup);

function adminLookup(ev: PointerEvent) {
	if (!panelAllowed.value) return;
	const { signal } = lookup ??= new AbortController();
	os.popupMenu([{
		text: i18n.ts.usernameOrUserId,
		icon: 'ti ti-user-search',
		action: () => {
			lookupUser(signal);
		},
	}, ...(iAmAdmin ? [{
		text: `${i18n.ts.user} (${i18n.ts.email})`,
		icon: 'ti ti-mail-search',
		action: () => {
			lookupUserByEmail(signal);
		},
	}] : []), {
		text: i18n.ts.fileIdOrUrl,
		icon: 'ti ti-file-search',
		action: () => {
			lookupFile(signal);
		},
	}], ev.currentTarget ?? ev.target, { signal });
}

definePage(() => INFO.value);
</script>

<style lang="scss" scoped>
.hiyeyicy {
	height: 100%;

	> .main {
		container: adminForm / inline-size;
		--MI-adminPanelWidth: 100%;
		--MI-formFieldBg: var(--MI_THEME-bg);
		--MI-formLabelSize: .94rem;
		--MI-formFontSize: max(16px, 1rem);
		--MI-formHeight: 49px;
		--MI-adminCardPadding: clamp(14px, 3cqi, 20px);
		--MI-formLabelGap: 7px;
		--MI-formBorder: var(--MI_THEME-inputBorder);
		--MI-controlRadius: 12px;
		--MI-touchTarget: 44px;
	}

	> .nav {
		container: adminMenu / inline-size;
		max-height: 100%;
		box-sizing: border-box;
		padding: 16px 14px calc(84px + env(safe-area-inset-bottom));
		overflow-y: auto;
		scrollbar-width: thin;
	}

	.heading {
		display: flex;
		flex-wrap: wrap;
		overflow-wrap: anywhere;
		align-items: center;
		gap: 10px;
		font-size: 1.16rem;
		margin-bottom: 14px;

		i {
			background: var(--MI_THEME-accentedBg);
			color: var(--MI_THEME-accent);
			padding: 8px;
			border-radius: 12px;
		}
	}

	.role {
		margin-inline-start: auto;
		border-radius: 20px;
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
		font-size: var(--MI-captionSize);
		padding: 5px 10px;
	}

	.warnings {
		margin: 10px 0 14px;
		border-radius: var(--MI-radius);
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
		font-size: .93rem;

		summary {
			display: flex;
			align-items: center;
			gap: 8px;
			min-height: 44px;
			cursor: pointer;
			padding-inline: 12px;
			list-style: none;

			&::-webkit-details-marker { display: none; }
			b { margin-inline-start: auto; }
		}

		&[open] summary i:last-child { transform: rotate(180deg); }
	}

	.warning {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 12px;
		gap: 10px;
		border-top: 1px solid var(--MI_THEME-divider);
		line-height: 1.5;

		span:last-child { flex: none; }
	}

	.nav :deep(.rrevdjwu.settings > .group) {
		> .title {
			font-weight: 600;
			font-size: .9rem;
			color: var(--MI_THEME-muted, var(--MI_THEME-fg));
			margin: 0 0 7px 8px;
		}

		> .title.disclosure {
			display: flex;
			align-items: center;
			justify-content: space-between;
			padding: 0 10px;
			border-radius: 10px;
			font-size: 1rem;
			width: 100%;
			margin: 0;
			min-height: 44px;
			background: var(--MI_THEME-panel);
			box-sizing: border-box;

			&[aria-expanded="true"] {
				margin-bottom: 6px;
				i { transform: rotate(180deg); }
			}
			&:hover, &:focus-visible { color: var(--MI_THEME-accent); }
		}

		&:has(> .disclosure) + .group { margin-top: 6px; }

		> .items {
			display: grid;
			gap: 3px;
			background: transparent;
			overflow: visible;

			> .item {
				border: 0;
				min-height: 42px;
				border-radius: 12px;
				padding: 7px 8px;
				gap: 6px;

				&::after { display: none; }
				> .icon { flex: none; width: 24px; opacity: 1; }
				> .text { padding: 0; min-width: 0; }
				> .badge { flex-shrink: 0; max-width: 48%; }
				&.active { font-weight: 600; }
			}
		}
	}

	.nav :deep(.rrevdjwu.mobile > .group > .items) {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr));
		gap: 8px;

		@container adminMenu (width < calc(28.5rem + 16px)) {
			> .item:last-child:nth-child(odd) { grid-column: 1 / -1; }
		}

		> .item {
			background: var(--MI_THEME-panel);
			padding: 10px;
			min-height: 56px;
			box-shadow: var(--home-shadow);
			&:has(> .badge) { flex-wrap: wrap; }
			> .icon {
				background: var(--MI_THEME-accentedBg);
				color: var(--MI_THEME-accent);
				width: max(32px, 2rem);
				line-height: max(32px, 2rem);
				border-radius: 10px;
			}
			&:active { background: var(--MI_THEME-accentedBg); }
		}
	}

	&.wide {
		display: flex;
		margin: 0 auto;
		max-width: 1160px;
		gap: 20px;

		.nav :deep(.rrevdjwu.settings > .group > .title.disclosure) {
			min-height: 40px;
			background: var(--MI_THEME-bg);
		}

		> .nav {
			position: sticky;
			top: 0;
			width: 32%;
			padding-bottom: 16px;
			max-width: 256px;
			box-sizing: border-box;
			background: var(--MI_THEME-panel);
			border-radius: var(--MI-radius);
			margin-top: 16px;
			box-shadow: var(--home-shadow);
			overflow: auto;
			height: calc(100cqh - 32px);
			overscroll-behavior: contain;
		}

		> .main {
			flex: 1;
			min-width: 0;
		}
	}
}
</style>
