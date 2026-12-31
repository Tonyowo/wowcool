<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :tabs="headerTabs">
	<div class="_spacer" style="--MI_SPACER-w: 700px; --MI_SPACER-min: 16px; --MI_SPACER-max: 32px;">
		<SearchMarker path="/admin/branding" :label="i18n.ts.branding" :keywords="['branding']" icon="ti ti-paint">
			<div class="_gaps_m">
				<section :class="$style.visitor">
					<img v-if="previewUrl" :src="previewUrl" alt="" referrerpolicy="no-referrer" @error="failedPreview = previewUrl"/>
					<img v-else :src="small" alt=""/>
					<div>
						<small>{{ i18n.ts._communityEditor.preview }}</small>
						<strong>{{ instance.name || instanceName }}</strong>
						<span>{{ i18n.ts._communityLayout.tagline }}</span>
					</div>
				</section>
				<SearchMarker :keywords="['background', 'image']">
					<MkInput v-model="form.state.backgroundImageUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts.backgroundImageUrl }}</SearchLabel></template>
					</MkInput>
				</SearchMarker>

				<SearchMarker :keywords="['entrance', 'welcome', 'landing', 'front', 'home', 'page', 'style']">
					<MkRadios
						v-model="form.state.entrancePageStyle"
						:options="[
							{ value: 'classic', label: i18n.ts._communityPreferences.classic },
							{ value: 'simple', label: i18n.ts._communityEditor.simple },
						]"
					>
						<template #label><SearchLabel>{{ i18n.ts._serverSettings.entrancePageStyle }}</SearchLabel></template>
					</MkRadios>
				</SearchMarker>

				<SearchMarker :keywords="['timeline']">
					<MkSwitch v-model="form.state.showTimelineForVisitor">
						<template #label><SearchLabel>{{ i18n.ts._communityPanel.visitorPosts }}</SearchLabel></template>
					</MkSwitch>
				</SearchMarker>

				<SearchMarker :keywords="['icon', 'image']">
					<MkInput v-model="form.state.iconUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts._serverSettings.iconUrl }}</SearchLabel></template>
					</MkInput>
				</SearchMarker>

				<SearchMarker :keywords="['icon', 'image']">
					<MkInput v-model="form.state.app192IconUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts._serverSettings.iconUrl }} (App/192px)</SearchLabel></template>
						<template #caption>
							<div><strong>{{ i18n.tsx._serverSettings.appIconResolutionMustBe({ resolution: '192x192px' }) }}</strong></div>
						</template>
					</MkInput>
				</SearchMarker>

				<SearchMarker :keywords="['icon', 'image']">
					<MkInput v-model="form.state.app512IconUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts._serverSettings.iconUrl }} (App/512px)</SearchLabel></template>
						<template #caption>
							<div>{{ i18n.ts._serverSettings.appIconStyleRecommendation }}</div>
							<div><strong>{{ i18n.tsx._serverSettings.appIconResolutionMustBe({ resolution: '512x512px' }) }}</strong></div>
						</template>
					</MkInput>
				</SearchMarker>

				<SearchMarker :keywords="['banner', 'image']">
					<MkInput v-model="form.state.bannerUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts.bannerUrl }}</SearchLabel></template>
					</MkInput>
				</SearchMarker>

				<SearchMarker :keywords="['image']">
					<MkInput v-model="form.state.notFoundImageUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts._communityPanel.notFoundImage }}</SearchLabel></template>
					</MkInput>
				</SearchMarker>

				<SearchMarker :keywords="['image']">
					<MkInput v-model="form.state.infoImageUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts._communityPanel.emptyImage }}</SearchLabel></template>
					</MkInput>
				</SearchMarker>

				<SearchMarker :keywords="['image']">
					<MkInput v-model="form.state.serverErrorImageUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts._communityPanel.errorImage }}</SearchLabel></template>
					</MkInput>
				</SearchMarker>

				<SearchMarker :keywords="['theme', 'color']">
					<MkColorInput v-model="form.state.themeColor">
						<template #label><SearchLabel>{{ i18n.ts.themeColor }}</SearchLabel></template>
					</MkColorInput>
				</SearchMarker>

				<SearchMarker :keywords="['theme', 'default', 'light']">
					<MkTextarea v-model="form.state.defaultLightTheme">
						<template #label><SearchLabel>{{ i18n.ts.instanceDefaultLightTheme }}</SearchLabel></template>
						<template #caption>{{ i18n.ts.instanceDefaultThemeDescription }}</template>
					</MkTextarea>
				</SearchMarker>

				<SearchMarker :keywords="['theme', 'default', 'dark']">
					<MkTextarea v-model="form.state.defaultDarkTheme">
						<template #label><SearchLabel>{{ i18n.ts.instanceDefaultDarkTheme }}</SearchLabel></template>
						<template #caption>{{ i18n.ts.instanceDefaultThemeDescription }}</template>
					</MkTextarea>
				</SearchMarker>

				<SearchMarker>
					<MkInput v-model="form.state.feedbackUrl" type="url">
						<template #prefix><i class="ti ti-link"></i></template>
						<template #label><SearchLabel>{{ i18n.ts.feedbackUrl }}</SearchLabel></template>
					</MkInput>
				</SearchMarker>

				<SearchMarker>
					<MkTextarea v-model="form.state.manifestJsonOverride">
						<template #label><SearchLabel>{{ i18n.ts._serverSettings.manifestJsonOverride }}</SearchLabel></template>
					</MkTextarea>
				</SearchMarker>
			</div>
		</SearchMarker>
	</div>
	<template v-if="form.modified.value" #footer>
		<div :class="$style.footer">
			<div class="_spacer" style="--MI_SPACER-w: 700px; --MI_SPACER-min: 16px; --MI_SPACER-max: 16px;">
				<MkFormFooter :form="form"/>
			</div>
		</div>
	</template>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { ref, computed } from 'vue';
import { small } from 'virtual:wowcool-cover';
import JSON5 from 'json5';
import type * as Misskey from 'misskey-js';
import { instanceName } from '@@/js/config.js';
import MkInput from '@/components/MkInput.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { instance, fetchInstance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import MkFormFooter from '@/components/MkFormFooter.vue';
import { useForm } from '@/composables/use-form.js';
import MkColorInput from '@/components/MkColorInput.vue';
import MkRadios from '@/components/MkRadios.vue';
import MkSwitch from '@/components/MkSwitch.vue';

const meta = await misskeyApi('admin/meta');

let manifestJsonOverride = meta.manifestJsonOverride || '{}';
try {
	manifestJsonOverride = JSON.stringify(JSON5.parse(manifestJsonOverride), null, '\t');
} catch {
	// Leave an invalid legacy manifest editable without blocking unrelated changes.
}

const form = useForm({
	entrancePageStyle: meta.clientOptions.entrancePageStyle ?? 'classic',
	showTimelineForVisitor: meta.clientOptions.showTimelineForVisitor ?? true,
	iconUrl: meta.iconUrl,
	app192IconUrl: meta.app192IconUrl,
	app512IconUrl: meta.app512IconUrl,
	bannerUrl: meta.bannerUrl,
	backgroundImageUrl: meta.backgroundImageUrl,
	themeColor: meta.themeColor,
	defaultLightTheme: meta.defaultLightTheme,
	defaultDarkTheme: meta.defaultDarkTheme,
	serverErrorImageUrl: meta.serverErrorImageUrl,
	infoImageUrl: meta.infoImageUrl,
	notFoundImageUrl: meta.notFoundImageUrl,
	feedbackUrl: meta.feedbackUrl,
	manifestJsonOverride,
}, async (_state, changes) => {
	const { entrancePageStyle, showTimelineForVisitor, ...fields } = changes;
	const patch: Misskey.entities.AdminUpdateMetaRequest = { ...fields };
	if (entrancePageStyle !== undefined || showTimelineForVisitor !== undefined) {
		patch.clientOptions = { entrancePageStyle, showTimelineForVisitor };
	}
	if (fields.backgroundImageUrl !== undefined) patch.backgroundImageUrl = fields.backgroundImageUrl?.trim() || null;
	for (const key of ['themeColor', 'defaultLightTheme', 'defaultDarkTheme', 'infoImageUrl', 'notFoundImageUrl', 'serverErrorImageUrl', 'feedbackUrl'] as const) {
		if (fields[key] === '') patch[key] = null;
	}
	if (fields.manifestJsonOverride !== undefined) {
		try {
			const parsed: unknown = JSON5.parse(fields.manifestJsonOverride.trim() || '{}');
			if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
			patch.manifestJsonOverride = JSON.stringify(parsed);
		} catch (error) {
			await os.alert({ type: 'error', title: i18n.ts._serverSettings.manifestJsonOverride, text: i18n.ts.invalidValue });
			throw error;
		}
	}
	await os.apiWithDialog('admin/update-meta', patch);
	void fetchInstance(true);
});

const failedPreview = ref<string | null>(null);
const previewUrl = computed(() => {
	const source = form.state.backgroundImageUrl?.trim();
	if (!source || source === failedPreview.value || !URL.canParse(source)) return null;
	return ['http:', 'https:'].includes(new URL(source).protocol) ? source : null;
});

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.branding,
	icon: 'ti ti-paint',
}));
</script>

<style lang="scss" module>
.visitor {
	overflow: hidden;
	background: var(--MI_THEME-bg);
	border-radius: 14px;
	img { display: block; width: 100%; height: clamp(140px, 48cqw, 235px); object-fit: cover; }
	div { display: grid; padding: 16px; gap: 7px; }
	small { font-size: var(--MI-captionSize); color: var(--MI_THEME-muted); }
	strong { font-size: 1.2rem; }
}

.footer {
	background: var(--MI_THEME-panel);
	border-top: 1px solid var(--MI_THEME-divider);
	padding-bottom: env(safe-area-inset-bottom);
	-webkit-backdrop-filter: var(--MI-blur, blur(15px));
	backdrop-filter: var(--MI-blur, blur(15px));
}
</style>
