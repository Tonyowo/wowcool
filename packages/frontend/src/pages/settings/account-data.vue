<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker :class="ui.organized" path="/settings/account-data" :label="i18n.ts._communityPreferences.dataArchive" :keywords="['import', 'export', 'data', 'archive']" icon="ti ti-package">
	<p :class="ui.hint">{{ labels.dataHelp }}</p>
	<SearchMarker :keywords="['notes']" icon="ti ti-note">
		<div :class="$style.line">
			<i class="ti ti-note" aria-hidden="true"></i>
			<strong><SearchLabel>{{ i18n.ts._exportOrImport.allNotes }}</SearchLabel></strong>
			<button type="button" class="_textButton" :aria-label="i18n.ts.export + ' ' + i18n.ts._exportOrImport.allNotes" :disabled="busy" @click="request(exportNotes)">
				<i class="ti ti-download" aria-hidden="true"></i> {{ i18n.ts.export }}
			</button>
		</div>
	</SearchMarker>
	<SearchMarker :keywords="['favorite', 'notes']" icon="ti ti-bookmark">
		<div :class="$style.line">
			<i class="ti ti-bookmark" aria-hidden="true"></i>
			<strong><SearchLabel>{{ i18n.ts._exportOrImport.favoritedNotes }}</SearchLabel></strong>
			<button type="button" class="_textButton" :aria-label="i18n.ts.export + ' ' + i18n.ts._exportOrImport.favoritedNotes" :disabled="busy" @click="request(exportFavorites)">
				<i class="ti ti-download" aria-hidden="true"></i> {{ i18n.ts.export }}
			</button>
		</div>
	</SearchMarker>
	<SearchMarker :keywords="['clip', 'notes']" icon="ti ti-folder-heart">
		<div :class="$style.line">
			<i class="ti ti-folder-heart" aria-hidden="true"></i>
			<strong><SearchLabel>{{ i18n.ts.clips }}</SearchLabel></strong>
			<button type="button" class="_textButton" :aria-label="i18n.ts.export + ' ' + i18n.ts.clips" :disabled="busy" @click="request(exportClips)">
				<i class="ti ti-download" aria-hidden="true"></i> {{ i18n.ts.export }}
			</button>
		</div>
	</SearchMarker>
	<details v-reveal-search :class="ui.details">
		<summary><SearchMarker :keywords="['following', 'users']" icon="ti ti-user-check"><SearchLabel>{{ i18n.ts._communityAccount.following }}</SearchLabel></SearchMarker></summary>
		<div class="_gaps_m">
			<MkSwitch v-model="excludeMutingUsers">{{ i18n.ts._exportOrImport.excludeMutingUsers }}</MkSwitch>
			<MkSwitch v-model="excludeInactiveUsers">{{ i18n.ts._exportOrImport.excludeInactiveUsers }}</MkSwitch>
			<MkButton :disabled="busy" @click="request(exportFollowing)"><i class="ti ti-download"></i> {{ i18n.ts.export }}</MkButton>
			<template v-if="$i && !$i.movedTo && $i.policies.canImportFollowing">
				<MkSwitch v-model="withReplies">{{ i18n.ts._exportOrImport.withReplies }}</MkSwitch>
				<MkButton :disabled="busy" @click="importFollowing($event)"><i class="ti ti-upload"></i> {{ i18n.ts.import }}</MkButton>
			</template>
		</div>
	</details>
	<details v-reveal-search :class="ui.details">
		<summary><SearchMarker :keywords="['mute', 'users']" icon="ti ti-volume-off"><SearchLabel>{{ i18n.ts._communityProtection.muted }}</SearchLabel></SearchMarker></summary>
		<div :class="$style.actions">
			<MkButton :disabled="busy" @click="request(exportMuting)"><i class="ti ti-download"></i> {{ i18n.ts.export }}</MkButton>
			<MkButton v-if="$i && !$i.movedTo && $i.policies.canImportMuting" :disabled="busy" @click="importMuting($event)"><i class="ti ti-upload"></i> {{ i18n.ts.import }}</MkButton>
		</div>
	</details>
	<details v-reveal-search :class="ui.details">
		<summary><SearchMarker :keywords="['block', 'users']" icon="ti ti-ban"><SearchLabel>{{ i18n.ts._communityProtection.blocked }}</SearchLabel></SearchMarker></summary>
		<div :class="$style.actions">
			<MkButton :disabled="busy" @click="request(exportBlocking)"><i class="ti ti-download"></i> {{ i18n.ts.export }}</MkButton>
			<MkButton v-if="$i && !$i.movedTo && $i.policies.canImportBlocking" :disabled="busy" @click="importBlocking($event)"><i class="ti ti-upload"></i> {{ i18n.ts.import }}</MkButton>
		</div>
	</details>
	<details v-reveal-search :class="ui.details">
		<summary>{{ labels.legacyData }}</summary>
		<SearchMarker :keywords="['user', 'lists']" icon="ti ti-list">
			<div :class="$style.line">
				<strong><SearchLabel>{{ i18n.ts.lists }}</SearchLabel></strong>
				<button type="button" class="_textButton" :aria-label="i18n.ts.export + ' ' + i18n.ts.lists" :disabled="busy" @click="request(exportUserLists)"><i class="ti ti-download"></i> {{ i18n.ts.export }}</button>
				<button v-if="$i && !$i.movedTo && $i.policies.canImportUserLists" type="button" class="_textButton" :aria-label="i18n.ts.import + ' ' + i18n.ts.lists" :disabled="busy" @click="importUserLists($event)"><i class="ti ti-upload"></i> {{ i18n.ts.import }}</button>
			</div>
		</SearchMarker>
		<SearchMarker :keywords="['antennas']" icon="ti ti-antenna">
			<div :class="$style.line">
				<strong><SearchLabel>{{ i18n.ts.antennas }}</SearchLabel></strong>
				<button type="button" class="_textButton" :aria-label="i18n.ts.export + ' ' + i18n.ts.antennas" :disabled="busy" @click="request(exportAntennas)"><i class="ti ti-download"></i> {{ i18n.ts.export }}</button>
				<button v-if="$i && !$i.movedTo && $i.policies.canImportAntennas" type="button" class="_textButton" :aria-label="i18n.ts.import + ' ' + i18n.ts.antennas" :disabled="busy" @click="importAntennas($event)"><i class="ti ti-upload"></i> {{ i18n.ts.import }}</button>
			</div>
		</SearchMarker>
	</details>
</SearchMarker>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import ui from './account.module.scss';
import { useRevealSearch } from './reveal-search.js';
import MkButton from '@/components/MkButton.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { chooseDriveFile } from '@/utility/drive.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { $i } from '@/i.js';
import { prefer } from '@/preferences.js';

const labels = i18n.ts._communityPreferences;
const vRevealSearch = useRevealSearch();
const busy = ref(false);

async function request(task: () => Promise<unknown>) {
	if (busy.value) return;
	busy.value = true;
	try {
		await task();
	} finally {
		busy.value = false;
	}
}

const excludeMutingUsers = ref(false);
const excludeInactiveUsers = ref(false);
const withReplies = ref(prefer.s.defaultFollowWithReplies);

const onExportSuccess = () => {
	os.alert({
		type: 'info',
		text: i18n.ts.exportRequested,
	});
};

const onImportSuccess = () => {
	os.alert({
		type: 'info',
		text: i18n.ts.importRequested,
	});
};

const onError = (ev: Error) => {
	os.alert({
		type: 'error',
		text: ev.message,
	});
};

const exportNotes = () => {
	return misskeyApi('i/export-notes', {}).then(onExportSuccess).catch(onError);
};

const exportFavorites = () => {
	return misskeyApi('i/export-favorites', {}).then(onExportSuccess).catch(onError);
};

const exportClips = () => {
	return misskeyApi('i/export-clips', {}).then(onExportSuccess).catch(onError);
};

const exportFollowing = () => {
	return misskeyApi('i/export-following', {
		excludeMuting: excludeMutingUsers.value,
		excludeInactive: excludeInactiveUsers.value,
	})
		.then(onExportSuccess).catch(onError);
};

const exportBlocking = () => {
	return misskeyApi('i/export-blocking', {}).then(onExportSuccess).catch(onError);
};

const exportUserLists = () => {
	return misskeyApi('i/export-user-lists', {}).then(onExportSuccess).catch(onError);
};

const exportMuting = () => {
	return misskeyApi('i/export-mute', {}).then(onExportSuccess).catch(onError);
};

const exportAntennas = () => {
	return misskeyApi('i/export-antennas', {}).then(onExportSuccess).catch(onError);
};

function chooseImport(ev: PointerEvent, json = false): Promise<{ fileId?: string; contents?: string } | null> {
	const labels = i18n.ts._mediaManager;
	return new Promise(resolve => {
		os.popupMenu([{
			text: labels.device, icon: 'ti ti-device-mobile',
			action: () => {
				const input = window.document.createElement('input');
				input.type = 'file';
				input.accept = json ? '.json' : '.csv';
				input.oncancel = () => resolve(null);
				input.onchange = async () => {
					try {
						const file = input.files?.[0];
						if (!file || file.size > 65536 || !file.name.toLowerCase().endsWith(input.accept)) throw new Error();
						const contents = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim();
						if (!contents || contents.includes('\0') || (json && !Array.isArray(JSON.parse(contents)))) throw new Error();
						resolve({ contents });
					} catch {
						os.alert({ type: 'error', text: labels.badImport });
						resolve(null);
					}
				};
				input.click();
			},
		}, {
			text: labels.existing, icon: 'ti ti-folder',
			action: async () => {
				const [file] = await chooseDriveFile({ multiple: false });
				resolve(file ? { fileId: file.id } : null);
			},
		}], ev.currentTarget as HTMLElement);
	});
}

const importFollowing = async (ev: PointerEvent) => {
	const source = await chooseImport(ev);
	if (!source) return;
	await request(() => misskeyApi('i/import-following', { ...source, withReplies: withReplies.value }).then(onImportSuccess).catch(onError));
};

const importUserLists = async (ev: PointerEvent) => {
	const source = await chooseImport(ev);
	if (!source) return;
	await request(() => misskeyApi('i/import-user-lists', source).then(onImportSuccess).catch(onError));
};

const importMuting = async (ev: PointerEvent) => {
	const source = await chooseImport(ev);
	if (!source) return;
	await request(() => misskeyApi('i/import-muting', source).then(onImportSuccess).catch(onError));
};

const importBlocking = async (ev: PointerEvent) => {
	const source = await chooseImport(ev);
	if (!source) return;
	await request(() => misskeyApi('i/import-blocking', source).then(onImportSuccess).catch(onError));
};

const importAntennas = async (ev: PointerEvent) => {
	const source = await chooseImport(ev, true);
	if (!source) return;
	await request(() => misskeyApi('i/import-antennas', source).then(onImportSuccess).catch(onError));
};

definePage(() => ({
	title: labels.dataArchive,
	icon: 'ti ti-package',
}));
</script>

<style lang="scss" module>
.line, .actions {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 12px;
}

.line {
	min-height: 56px;
	border-bottom: 1px solid var(--MI_THEME-divider);
	> i { color: var(--MI_THEME-accent); font-size: 18px; }
	> strong { flex: 1; font-weight: 500; }
	> button { min-height: 44px; }
}
</style>
