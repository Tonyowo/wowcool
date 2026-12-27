<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkResult v-if="!authorized" type="empty" :text="i18n.ts.permissionDeniedErrorDescription"/>
<MkSuspense v-else v-slot="{ result }" :p="_fetch_" @resolved="(result) => file = result.file">
	<XRoot v-if="result.file != null && result.info != null" :file="result.file" :info="result.info"/>
</MkSuspense>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import * as Misskey from 'misskey-js';
import XRoot from './admin-file.root.vue';
import { misskeyApi } from '@/utility/misskey-api.js';
import { i18n } from '@/i18n.js';
import { $i, iAmAdmin } from '@/i.js';
import { canKeepPanelOpen } from '@/utility/admin-access.js';
import { definePage } from '@/page.js';

const authorized = computed(() => canKeepPanelOpen($i, iAmAdmin));

const props = defineProps<{
	fileId: string,
}>();

function _fetch_() {
	return Promise.all([
		misskeyApi('drive/files/show', { fileId: props.fileId }),
		misskeyApi('admin/drive/show-file', { fileId: props.fileId }),
	]).then((result) => ({
		file: result[0],
		info: result[1],
	}));
}

const file = ref<Misskey.entities.DriveFile | null>(null);

definePage(() => ({
	title: authorized.value && file.value ? `${i18n.ts.file}: ${file.value.name}` : i18n.ts.file,
	icon: 'ti ti-file',
}));
</script>
