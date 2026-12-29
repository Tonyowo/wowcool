<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions" :tabs="headerTabs">
	<div class="_spacer" style="--MI_SPACER-w: 700px; --MI_SPACER-min: 16px; --MI_SPACER-max: 32px;">
		<SearchMarker path="/admin/external-services" :label="i18n.ts.externalServices" :keywords="['external', 'services', 'thirdparty']" icon="ti ti-plug-connected">
			<div class="_gaps_m">
				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>Google Analytics</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkInput v-model="analytics.state.googleAnalyticsMeasurementId">
									<template #prefix><i class="ti ti-key"></i></template>
									<template #label><SearchLabel>{{ i18n.ts._communityPanel.measurementId }}</SearchLabel></template>
								</MkInput>
							</SearchMarker>

							<MkFormFooter :form="analytics"/>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>DeepL Translation</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkInput v-model="deepl.state.deeplAuthKey" type="password" autocomplete="new-password">
									<template #prefix><i class="ti ti-key"></i></template>
									<template #label><SearchLabel>{{ i18n.ts._communityPanel.authKey }}</SearchLabel></template>
								</MkInput>
							</SearchMarker>

							<SearchMarker>
								<MkSwitch v-model="deepl.state.deeplIsPro">
									<template #label><SearchLabel>{{ i18n.ts._communityPanel.proPlan }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>

							<MkFormFooter :form="deepl"/>
						</div>
					</MkFolder>
				</SearchMarker>
			</div>
		</SearchMarker>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type * as Misskey from 'misskey-js';
import MkInput from '@/components/MkInput.vue';
import MkFormFooter from '@/components/MkFormFooter.vue';
import { useForm } from '@/composables/use-form.js';
import MkSwitch from '@/components/MkSwitch.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { fetchInstance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import MkFolder from '@/components/MkFolder.vue';

const meta = await misskeyApi('admin/meta');

const deepl = useForm({
	deeplAuthKey: meta.deeplAuthKey ?? '',
	deeplIsPro: meta.deeplIsPro,
}, save);
const analytics = useForm({ googleAnalyticsMeasurementId: meta.googleAnalyticsMeasurementId ?? '' }, save);

async function save(_state: unknown, changes: Misskey.entities.AdminUpdateMetaRequest) {
	await os.apiWithDialog('admin/update-meta', changes);
	void fetchInstance(true);
}

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.externalServices,
	icon: 'ti ti-plug-connected',
}));
</script>
