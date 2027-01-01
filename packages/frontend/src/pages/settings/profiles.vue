<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker :class="ui.organized" path="/settings/profiles" :label="i18n.ts._communityPreferences.backupSettings" :keywords="['profile', 'settings', 'preferences', 'manage']" icon="ti ti-settings-cog">
	<div class="_gaps">
		<div>
			<p :class="ui.hint">{{ labels.backupScope }}</p>
			<button type="button" class="_button" :class="ui.row" :disabled="saving" @click="profileMenu">
				<i class="ti ti-settings-2" aria-hidden="true"></i><span :class="$style.name">{{ labels.backupName }} · {{ prefer.profileName || labels.firstName }}<small>{{ labels.backupFiles }}</small></span><i class="ti ti-chevron-down" aria-hidden="true"></i>
			</button>
			<label :class="ui.toggle">
				{{ i18n.ts._preferencesBackup.autoBackup }}
				<input type="checkbox" role="switch" :checked="store.r.enablePreferencesAutoCloudBackup.value" :disabled="saving || (!store.r.enablePreferencesAutoCloudBackup.value && (refreshing || failed))" @change="toggleAutoBackup"/>
			</label>
			<p v-if="!store.r.enablePreferencesAutoCloudBackup.value && store.r.preferencesBackupPausedFor.value === accountId" class="_caption" role="status">{{ i18n.ts._communityPreferences.backupPaused }}</p>
		</div>
		<MkLoading v-if="loading"/>
		<MkResult v-if="failed" type="error">
			<MkButton rounded style="margin: auto;" @click="load">{{ i18n.ts.retry }}</MkButton>
		</MkResult>
		<template v-if="!loading && !failed">
			<MkButton primary rounded full :disabled="saving || refreshing" @click="backup()">
				<i class="ti ti-cloud-upload" aria-hidden="true"></i> {{ labels.backupNow }}
			</MkButton>
			<section>
				<h2 :class="ui.sectionTitle"><i class="ti ti-cloud-download" aria-hidden="true"></i>{{ i18n.ts._preferencesBackup.restoreFromBackup }}</h2>
				<p v-if="!backups.length" class="_caption">{{ i18n.ts._preferencesBackup.noBackupsFoundTitle }}</p>
				<div v-for="item in backups" :key="item.name" :class="$style.backup">
					<span>{{ item.name }}</span>
					<button type="button" class="_textButton" :disabled="saving || refreshing" :aria-label="i18n.ts.restore + ' ' + item.name" @click="restore(item.name)">{{ i18n.ts.restore }}</button>
					<button type="button" class="_button" :disabled="saving || refreshing" :aria-label="i18n.ts.delete + ' ' + item.name" :title="i18n.ts.delete" @click="del(item.name)"><i class="ti ti-trash" aria-hidden="true"></i></button>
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
import { computed, onUnmounted, ref } from 'vue';
import { prefer } from '@/preferences.js';
import { onAppResume } from '@/utility/app-resume.js';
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

const labels = i18n.ts._communityPreferences;
const accountId = $i!.id;
const checkSession = settingsSession($i!);
const storagePersisted = await getStoragePersistenceStatusRef();
const showStorage = computed(() => storagePersistenceSupported && !storagePersisted.value);
const backups = ref<Awaited<ReturnType<typeof listCloudBackups>>>([]);
const failed = ref(false);
const refreshing = ref(false);
const loaded = ref(false);
const loading = computed(() => refreshing.value && !loaded.value);
const saving = ref(false);

function profileMenu(ev: MouseEvent) {
	if (!checkSession()) return;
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
	if (saving.value || refreshing.value || failed.value || !checkSession()) return;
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
	if (saving.value || refreshing.value || failed.value || !checkSession()) return;
	saving.value = true;
	try {
		await restoreFromCloudBackup(name);
	} finally {
		saving.value = false;
	}
}

let request = 0;

async function load() {
	if (refreshing.value || !checkSession()) return;
	const ticket = ++request;
	refreshing.value = true;
	failed.value = false;
	try {
		const rows = await listCloudBackups();
		if (ticket !== request) return;
		backups.value = rows;
		loaded.value = true;
	} catch {
		if (ticket !== request) return;
		backups.value = [];
		loaded.value = false;
		failed.value = true;
	} finally {
		if (ticket === request) refreshing.value = false;
	}
}

async function del(name: string) {
	if (saving.value || refreshing.value || failed.value || !checkSession()) return;
	saving.value = true;
	try {
		if (!await deleteCloudBackup(name)) return;
		request++;
		backups.value = backups.value.filter(item => item.name !== name);
	} catch {
		await os.alert({ type: 'error', text: i18n.ts.tryAgain });
	} finally {
		saving.value = false;
	}
}

onUnmounted(onAppResume(() => {
	if (!saving.value && !refreshing.value && checkSession()) void load();
}));
void load();

definePage(() => ({
	title: i18n.ts._communityPreferences.backupSettings,
	icon: 'ti ti-settings-cog',
}));
</script>

<style lang="scss" module>
.name {
	padding-block: 10px;
	overflow-wrap: anywhere;

	small {
		display: block;
		font-size: var(--MI-captionSize);
		font-weight: 400;
		line-height: 1.55;
		margin-top: 4px;
		color: var(--MI_THEME-muted);
	}
}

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
