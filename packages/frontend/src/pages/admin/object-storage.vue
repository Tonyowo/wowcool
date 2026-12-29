<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :tabs="headerTabs">
	<div class="_spacer" style="--MI_SPACER-w: 700px; --MI_SPACER-min: 16px; --MI_SPACER-max: 32px;">
		<SearchMarker path="/admin/object-storage" :label="i18n.ts.objectStorage" :keywords="['objectStorage']" icon="ti ti-cloud">
			<div class="_gaps_m">
				<SearchMarker>
					<MkSwitch v-model="form.state.useObjectStorage"><SearchLabel>{{ i18n.ts.useObjectStorage }}</SearchLabel></MkSwitch>
				</SearchMarker>

				<template v-if="form.state.useObjectStorage">
					<SearchMarker>
						<MkInput v-model="form.state.objectStorageBaseUrl" :placeholder="'https://example.com'" type="url">
							<template #label><SearchLabel>{{ i18n.ts.objectStorageBaseUrl }}</SearchLabel></template>
							<template #caption><SearchText>{{ i18n.ts.objectStorageBaseUrlDesc }}</SearchText></template>
						</MkInput>
					</SearchMarker>

					<SearchMarker>
						<MkInput v-model="form.state.objectStorageBucket">
							<template #label><SearchLabel>{{ i18n.ts.objectStorageBucket }}</SearchLabel></template>
							<template #caption><SearchText>{{ i18n.ts.objectStorageBucketDesc }}</SearchText></template>
						</MkInput>
					</SearchMarker>

					<SearchMarker>
						<MkInput v-model="form.state.objectStoragePrefix">
							<template #label><SearchLabel>{{ i18n.ts.objectStoragePrefix }}</SearchLabel></template>
							<template #caption><SearchText>{{ i18n.ts.objectStoragePrefixDesc }}</SearchText></template>
						</MkInput>
					</SearchMarker>

					<SearchMarker>
						<MkInput v-model="form.state.objectStorageEndpoint" :placeholder="'example.com'">
							<template #label><SearchLabel>{{ i18n.ts.objectStorageEndpoint }}</SearchLabel></template>
							<template #prefix>https://</template>
							<template #caption><SearchText>{{ i18n.ts.objectStorageEndpointDesc }}</SearchText></template>
						</MkInput>
					</SearchMarker>

					<SearchMarker>
						<MkInput v-model="form.state.objectStorageRegion">
							<template #label><SearchLabel>{{ i18n.ts.objectStorageRegion }}</SearchLabel></template>
							<template #caption><SearchText>{{ i18n.ts.objectStorageRegionDesc }}</SearchText></template>
						</MkInput>
					</SearchMarker>

					<FormSplit :minWidth="280">
						<SearchMarker>
							<MkInput v-model="form.state.objectStorageAccessKey">
								<template #prefix><i class="ti ti-key"></i></template>
								<template #label><SearchLabel>Access key</SearchLabel></template>
							</MkInput>
						</SearchMarker>

						<SearchMarker>
							<MkInput v-model="form.state.objectStorageSecretKey" type="password" autocomplete="new-password">
								<template #prefix><i class="ti ti-key"></i></template>
								<template #label><SearchLabel>Secret key</SearchLabel></template>
							</MkInput>
						</SearchMarker>
					</FormSplit>

					<SearchMarker>
						<MkSwitch v-model="form.state.objectStorageUseSSL">
							<template #label><SearchLabel>{{ i18n.ts.objectStorageUseSSL }}</SearchLabel></template>
							<template #caption><SearchText>{{ i18n.ts.objectStorageUseSSLDesc }}</SearchText></template>
						</MkSwitch>
					</SearchMarker>

					<SearchMarker>
						<MkSwitch v-model="form.state.objectStorageUseProxy">
							<template #label><SearchLabel>{{ i18n.ts.objectStorageUseProxy }}</SearchLabel></template>
							<template #caption><SearchText>{{ i18n.ts.objectStorageUseProxyDesc }}</SearchText></template>
						</MkSwitch>
					</SearchMarker>

					<SearchMarker>
						<MkSwitch v-model="form.state.objectStorageSetPublicRead">
							<template #label><SearchLabel>{{ i18n.ts.objectStorageSetPublicRead }}</SearchLabel></template>
						</MkSwitch>
					</SearchMarker>

					<SearchMarker>
						<MkSwitch v-model="form.state.objectStorageS3ForcePathStyle">
							<template #label><SearchLabel>s3ForcePathStyle</SearchLabel></template>
							<template #caption><SearchText>{{ i18n.ts.s3ForcePathStyleDesc }}</SearchText></template>
						</MkSwitch>
					</SearchMarker>
				</template>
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
import { computed } from 'vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkInput from '@/components/MkInput.vue';
import FormSplit from '@/components/form/split.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { fetchInstance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import MkFormFooter from '@/components/MkFormFooter.vue';
import { useForm } from '@/composables/use-form.js';

const meta = await misskeyApi('admin/meta');

const form = useForm({
	useObjectStorage: meta.useObjectStorage,
	objectStorageBaseUrl: meta.objectStorageBaseUrl,
	objectStorageBucket: meta.objectStorageBucket,
	objectStoragePrefix: meta.objectStoragePrefix,
	objectStorageEndpoint: meta.objectStorageEndpoint,
	objectStorageRegion: meta.objectStorageRegion,
	objectStoragePort: meta.objectStoragePort,
	objectStorageAccessKey: meta.objectStorageAccessKey,
	objectStorageSecretKey: meta.objectStorageSecretKey,
	objectStorageUseSSL: meta.objectStorageUseSSL,
	objectStorageUseProxy: meta.objectStorageUseProxy,
	objectStorageSetPublicRead: meta.objectStorageSetPublicRead,
	objectStorageS3ForcePathStyle: meta.objectStorageS3ForcePathStyle,
}, async (_state, changes) => {
	await os.apiWithDialog('admin/update-meta', changes);
	void fetchInstance(true);
});

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.objectStorage,
	icon: 'ti ti-cloud',
}));
</script>

<style lang="scss" module>
.footer {
	background: var(--MI_THEME-panel);
	border-top: 1px solid var(--MI_THEME-divider);
	padding-bottom: env(safe-area-inset-bottom);
	-webkit-backdrop-filter: var(--MI-blur, blur(15px));
	backdrop-filter: var(--MI-blur, blur(15px));
}
</style>
