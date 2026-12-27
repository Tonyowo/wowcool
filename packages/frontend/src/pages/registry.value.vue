<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions" :tabs="headerTabs">
	<div :class="tools.page">
		<div class="_gaps_m">
			<FormInfo warn>{{ i18n.ts._toolbox.registryWarning }}</FormInfo>

			<template v-if="value">
				<FormSplit>
					<MkKeyValue>
						<template #key>{{ i18n.ts._registry.domain }}</template>
						<template #value>{{ props.domain === '@' ? i18n.ts.system : props.domain.toUpperCase() }}</template>
					</MkKeyValue>
					<MkKeyValue>
						<template #key>{{ i18n.ts._registry.scope }}</template>
						<template #value>{{ scope.join('/') }}</template>
					</MkKeyValue>
					<MkKeyValue>
						<template #key>{{ i18n.ts._registry.key }}</template>
						<template #value>{{ key }}</template>
					</MkKeyValue>
				</FormSplit>

				<MkCodeEditor v-model="valueForEditor" lang="json5">
					<template #label>{{ i18n.ts.value }} (JSON)</template>
				</MkCodeEditor>

				<MkButton primary rounded @click="save"><i class="ti ti-device-floppy"></i> {{ i18n.ts.save }}</MkButton>

				<MkKeyValue>
					<template #key>{{ i18n.ts.updatedAt }}</template>
					<template #value><MkTime :time="value.updatedAt" mode="detail"/></template>
				</MkKeyValue>

				<MkButton danger rounded @click="del"><i class="ti ti-trash"></i> {{ i18n.ts.delete }}</MkButton>
			</template>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import tools from './tools.module.scss';
import { watch, computed, ref } from 'vue';
import JSON5 from 'json5';
import { deepEqual } from '@/utility/deep-equal.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import MkButton from '@/components/MkButton.vue';
import MkKeyValue from '@/components/MkKeyValue.vue';
import MkCodeEditor from '@/components/MkCodeEditor.vue';
import FormSplit from '@/components/form/split.vue';
import FormInfo from '@/components/MkInfo.vue';

const props = defineProps<{
	path: string;
	domain: string;
}>();

const scope = computed(() => props.path.split('/').slice(0, -1));
const key = computed(() => props.path.split('/').at(-1)!);

const value = ref<any>(null);
const valueForEditor = ref<string>('');

const target = computed(() => ({
	scope: scope.value, key: key.value, domain: props.domain === '@' ? null : props.domain,
}));

async function fetchValue() {
	const entry = target.value;
	value.value = null;
	try {
		const res = await misskeyApi('i/registry/get-detail', entry);
		if (entry !== target.value) return;
		value.value = res;
		valueForEditor.value = JSON5.stringify(res.value, null, '\t');
	} catch {
		if (entry === target.value) await os.alert({ type: 'error', text: i18n.ts.tryAgain });
	}
}

async function save() {
	const entry = target.value;
	const previous = value.value;
	const text = valueForEditor.value;
	let parsed;
	try {
		parsed = JSON5.parse(text);
	} catch {
		await os.alert({ type: 'error', text: i18n.ts.invalidValue });
		return;
	}
	const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts.saveConfirm });
	if (canceled || entry !== target.value || previous !== value.value || text !== valueForEditor.value) return;
	try {
		await os.apiWithDialog('i/registry/set', {
			...entry, value: parsed, expectedBackupVersion: previous.backupVersion,
		});
	} catch {
		return; // apiWithDialog already displayed the error.
	}
	if (!previous.backupVersion || entry !== target.value) return;
	// Never replace edits made during the request or adopt a concurrent writer's revision.
	try {
		const current = await misskeyApi('i/registry/get-detail', entry);
		if (entry !== target.value || previous !== value.value) return;
		if (deepEqual(current.value as typeof parsed, parsed)) value.value = current;
		else await os.alert({ type: 'warning', text: i18n.ts._communityPreferences.backupConflict });
	} catch {
		if (entry === target.value) await os.alert({ type: 'error', text: i18n.ts.tryAgain });
	}
}

async function del() {
	const entry = target.value;
	const previous = value.value;
	const { canceled } = await os.confirm({
		type: 'warning', danger: true, okText: i18n.ts.delete, text: i18n.ts.deleteConfirm,
	});
	if (canceled || entry !== target.value || previous !== value.value) return;
	await os.apiWithDialog('i/registry/remove', {
		...entry, expectedBackupVersion: previous.backupVersion,
	}).catch(() => { /* apiWithDialog */ });
}

watch(target, fetchValue, { immediate: true });

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.registry,
	icon: 'ti ti-adjustments',
}));
</script>
