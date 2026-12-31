<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div class="_gaps_m" :class="tools.fields">
	<header :class="$style.identity">
		<div :class="$style.banner" :style="{ backgroundImage: `url(${ !instance.bannerUrl || instance.bannerUrl === originalCover ? small : instance.bannerUrl })` }">
			<img :src="communityIcon(instance.iconUrl)" alt="" :class="$style.bannerIcon"/>
			<h2 :class="$style.bannerName">{{ siteName }}</h2>
		</div>
		<div :class="$style.description">{{ i18n.ts._communityLayout.tagline }}</div>
		<div :class="$style.release" class="_selectable">
			<span>{{ i18n.ts.version }} {{ wowcoolVersion }}</span>
			<span v-if="wowcoolVersion.includes('-')" :class="$style.stage">{{ i18n.ts._communityGuide.publicTest }}</span>
		</div>
	</header>

	<div class="_gaps_s">
		<FormLink to="/announcements">
			<template #icon><i class="ti ti-bell" aria-hidden="true"></i></template>
			{{ i18n.ts._communityGuide.news }}
		</FormLink>
		<FormLink to="/contact">
			<template #icon><i class="ti ti-help-circle" aria-hidden="true"></i></template>
			{{ i18n.ts._communityGuide.help }}
		</FormLink>

		<FormLink v-if="instance.impressumUrl" :to="instance.impressumUrl" external>
			<template #icon><i class="ti ti-user-shield"></i></template>
			<template #default>{{ i18n.ts.impressum }}</template>
		</FormLink>
		<template v-if="instance.serverRules.length > 0">
			<FormLink type="button" :aria-expanded="rulesOpen" :aria-controls="rulesId" @click="rulesOpen = !rulesOpen">
				<template #icon><i class="ti ti-checkup-list" aria-hidden="true"></i></template>
				{{ i18n.ts.serverRules }}
				<template #indicator><i class="ti" :class="rulesOpen ? 'ti-chevron-up' : 'ti-chevron-down'" aria-hidden="true"></i></template>
			</FormLink>
			<ol v-show="rulesOpen" :id="rulesId" class="_gaps_s" :class="$style.rules">
				<li v-for="(item, index) in localizedRules(instance.serverRules)" :key="index" :class="$style.rule">
					<div :class="$style.ruleText" v-html="item"></div>
				</li>
			</ol>
		</template>
		<FormLink v-if="instance.tosUrl" :to="policyUrl(instance.tosUrl, 'terms')" external>
			<template #icon><i class="ti ti-license"></i></template>
			<template #default>{{ i18n.ts.termsOfService }}</template>
		</FormLink>
		<FormLink v-if="instance.privacyPolicyUrl" :to="policyUrl(instance.privacyPolicyUrl, 'privacy')" external>
			<template #icon><i class="ti ti-shield-lock"></i></template>
			<template #default>{{ i18n.ts.privacyPolicy }}</template>
		</FormLink>

		<FormLink v-if="instance.ads.length" to="/ads">
			<template #icon><i class="ti ti-ad"></i></template>
			{{ i18n.ts._toolbox.adInfo }}
		</FormLink>
	</div>

	<footer :class="$style.credits">
		<MkA to="/about-misskey" :class="$style.credit">{{ i18n.ts._communityGuide.basedOnMisskey }}</MkA>
		<div :class="$style.links">
			<a v-if="sourceUrl" :href="sourceUrl" target="_blank" rel="noopener noreferrer">
				<i class="ti ti-code" aria-hidden="true"></i>{{ i18n.ts.sourceCode }}
			</a>
			<a href="https://github.com/Tonyowo/wowcool/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">
				<i class="ti ti-file-certificate" aria-hidden="true"></i>{{ i18n.ts._communityGuide.openSourceLicense }}
			</a>
		</div>
		<MkInfo v-if="!sourceUrl" warn>{{ i18n.ts.sourceCodeIsNotYetProvided }}</MkInfo>
	</footer>
</div>
</template>

<script lang="ts" setup>
import { small } from 'virtual:wowcool-cover';
import { computed, ref, useId, watch } from 'vue';
import { host, version as upstreamVersion } from '@@/js/config.js';
import { i18n } from '@/i18n.js';
import { localizedRules, policyUrl } from '@/utility/community-copy.js';
import { instance } from '@/instance.js';
import { communityIcon, originalCover } from '@/utility/community-brand.js';
import { version as wowcoolVersion } from '../../../../wowcool.json';
import tools from './tools.module.scss';
import FormLink from '@/components/form/link.vue';
import MkInfo from '@/components/MkInfo.vue';

const rulesId = useId();
const props = defineProps<{ showRules?: boolean }>();
const rulesOpen = ref(!!props.showRules);
watch(() => props.showRules, open => { rulesOpen.value = !!open; });
const siteName = computed(() => {
	const name = instance.name ?? host;
	if (/^哇酷\s*wowcool$/i.test(name)) return '哇酷 wowcool';
	return /^wowcool$/i.test(name) ? 'wowcool' : name;
});
// The server still names source archives after the underlying Misskey version.
const sourceUrl = computed(() => instance.repositoryUrl || (instance.providesTarball ? `/tarball/misskey-${upstreamVersion}.tar.gz` : null));
</script>

<style lang="scss" module>
.identity {
	text-align: center;
}

.banner {
	padding: 20px 16px 16px;
	border-radius: 14px;
	background: var(--MI_THEME-accentedBg) center / cover;
	position: relative;
	isolation: isolate;

	&::before {
		content: "";
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: linear-gradient(transparent 20%, color(from var(--MI_THEME-shadow) srgb r g b / 0.7));
		z-index: -1;
	}
}

.bannerIcon {
	display: block;
	margin: 0 auto;
	width: 60px;
	height: 60px;
	border-radius: 12px;
	object-fit: contain;
}

.bannerName {
	margin: 10px 0 0;
	font-size: 1.2em;
	line-height: 1.4;
	color: var(--MI_THEME-logoSurface);
	text-shadow: 0 1px 6px color(from var(--MI_THEME-shadow) srgb r g b / 0.6);
}

.description {
	margin-top: 16px;
	line-height: 1.6;
}

.release, .links, .links > a, .credit {
	display: flex;
	align-items: center;
	justify-content: center;
	flex-wrap: wrap;
	gap: 6px;
}

.release {
	margin-top: 6px;
	gap: 10px;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	font-size: 0.93em;
	line-height: 1.6;
}

.stage {
	padding: 1px 9px;
	border-radius: 999px;
	color: var(--MI_THEME-accent);
	background: var(--MI_THEME-accentedBg);
	font-weight: 600;
}

.credits {
	text-align: center;
	font-size: 0.94em;
}

.credit {
	width: fit-content;
	max-width: 100%;
	margin-inline: auto;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}

.links {
	column-gap: 24px;
	color: var(--MI_THEME-accent);
}

.links > a, .credit {
	min-height: 44px;
}

.rules {
	counter-reset: item;
	list-style: none;
	padding: 6px 0 16px;
	margin: 0;
	border-bottom: 1px solid var(--MI_THEME-divider);
}

.rule {
	display: flex;
	gap: 8px;
	word-break: break-word;

	&::before {
		flex-shrink: 0;
		display: flex;
		counter-increment: item;
		content: counter(item);
		width: 24px;
		height: 24px;
		background-color: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
		font-size: 13px;
		font-weight: bold;
		align-items: center;
		justify-content: center;
		border-radius: 999px;
	}
}

.ruleText {
	line-height: 1.65;
}
</style>
