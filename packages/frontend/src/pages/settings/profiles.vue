<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker :class="ui.organized" path="/settings/profiles" :label="i18n.ts._communityPreferences.backupSettings" :keywords="['profile', 'settings', 'preferences', 'manage']" icon="ti ti-settings-cog">
	<div class="_gaps">
		<div>
			<button type="button" class="_button" :class="ui.row" :disabled="saving" @click="profileMenu">
				<i class="ti ti-settings-2" aria-hidden="true"></i><span>{{ i18n.ts._communityPreferences.backupFiles }}</span><i class="ti ti-chevron-down" aria-hidden="true"></i>
			</button>
			<label :class="ui.toggle">
				{{ i18n.ts._preferencesBackup.autoBackup }}
				<input type="checkbox" role="switch" :checked="store.r.enablePreferencesAutoCloudBackup.value" :disabled="saving" @change="toggleAutoBackup"/>
			</label>
			<p v-if="!store.r.enablePreferencesAutoCloudBackup.value && store.r.preferencesBackupPausedFor.value === accountId" class="_caption" role="status">{{ i18n.ts._communityPreferences.backupPaused }}</p>
		</div>
		<MkLoading v-if="loading"/>
		<MkResult v-else-if="failed" type="error">
			<MkButton rounded style="margin: auto;" @click="load">{{ i18n.ts.retry }}</MkButton>
		</MkResult>
		<template v-else>
			<MkButton primary rounded full :disabled="saving" @click="backup()">
				<i class="ti ti-cloud-upload" aria-hidden="true"></i> {{ i18n.ts.preferencesBackups }}
			</MkButton>
			<section>
				<h2 :class="ui.sectionTitle"><i class="ti ti-cloud-download" aria-hidden="true"></i>{{ i18n.ts._preferencesBackup.restoreFromBackup }}</h2>
				<p v-if="!backups.length" class="_caption">{{ i18n.ts._preferencesBackup.noBackupsFoundTitle }}</p>
				<div v-for="item in backups" :key="item.name" :class="$style.backup">
					<span>{{ item.name }}</span>
					<button type="button" class="_textButton" :disabled="saving" :aria-label="i18n.ts.restore + ' ' + item.name" @click="restore(item.name)">{{ i18n.ts.restore }}</button>
					<button type="button" class="_button" :disabled="saving" :aria-label="i18n.ts.delete + ' ' + item.name" :title="i18n.ts.delete" @click="del(item.name)"><i class="ti ti-trash" aria-hidden="true"></i></button>
				</div>
			</section>
		</template>
		<MkInfo v-if="showStorage">
			<div>{{ i18n.ts._communityLayout.persist }}</div>
			<div :class="$style.actions"><button type="button" class="_textButton" @click="enableStoragePersistence">{{ i18n.ts.enable }}</button></div>
		</MkInfo>
	</div>
</SearchMarker>
</template>

<script lang="ts" setup>
import ui from './account.module.scss';
import { computed, ref } from 'vue';
import * as os from '@/os.js';
import MkButton from '@/components/MkButton.vue';
import { store } from '@/store.js';
import { $i } from '@/i.js';
import { settingsSession } from './session.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import MkInfo from '@/components/MkInfo.vue';
import { enableStoragePersistence, getStoragePersistenceStatusRef, storagePersistenceSupported } from '@/utility/storage.js';
import { getPreferencesProfileMenu, backupCurrentProfile, restoreFromCloudBackup, deleteCloudBackup, listCloudBackups, setAutoBackup } from '@/preferences/utility.js';

const accountId = $i!.id;
const checkSession = settingsSession($i!);
const storagePersisted = await getStoragePersistenceStatusRef();
const showStorage = computed(() => storagePersistenceSupported && !storagePersisted.value);
const backups = ref<Awaited<ReturnType<typeof listCloudBackups>>>([]);
const failed = ref(false);
const loading = ref(true);
const saving = ref(false);

function profileMenu(ev: MouseEvent) {
	os.popupMenu(getPreferencesProfileMenu(), ev.currentTarget ?? ev.target);
}

async function toggleAutoBackup(event: Event) {
	const input = event.target as HTMLInputElement;
	input.checked = store.s.enablePreferencesAutoCloudBackup;
	if (saving.value || !checkSession()) return;
	if (!input.checked) return backup(true);
	saving.value = true;
	try {
		await setAutoBackup(false);
	} finally {
		saving.value = false;
	}
}

async function backup(enableAuto = false) {
	if (saving.value) return;
	saving.value = true;
	try {
		if (!await backupCurrentProfile()) return;
		if (enableAuto && checkSession()) await setAutoBackup(true);
		await load();
	} finally {
		saving.value = false;
	}
}

async function restore(name: string) {
	if (saving.value) return;
	saving.value = true;
	try {
		await restoreFromCloudBackup(name);
	} finally {
		saving.value = false;
	}
}

async function load() {
	loading.value = true;
	failed.value = false;
	try {
		backups.value = await listCloudBackups();
	} catch {
		failed.value = true;
	} finally {
		loading.value = false;
	}
}

async function del(name: string) {
	if (saving.value) return;
	saving.value = true;
	try {
		if (!await deleteCloudBackup(name)) return;
		backups.value = backups.value.filter(item => item.name !== name);
	} catch {
		await os.alert({ type: 'error', text: i18n.ts.tryAgain });
	} finally {
		saving.value = false;
	}
}

void load();

definePage(() => ({
	title: i18n.ts._communityPreferences.backupSettings,
	icon: 'ti ti-settings-cog',
}));
</script>

<style lang="scss" module>
.backup {
	display: flex;
	align-items: center;
	gap: 10px;
	min-height: 56px;
	border-bottom: 1px solid var(--MI_THEME-divider);

	span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	button { min-width: 44px; min-height: 44px; }
	i { color: var(--MI_THEME-muted); font-size: 18px; }
}

.actions button {
	min-height: 44px;
	padding-inline: 8px;
}
</style>
