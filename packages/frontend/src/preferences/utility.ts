/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { MenuItem } from '@/types/menu.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import { i18n } from '@/i18n.js';
import { miLocalStorage } from '@/local-storage.js';
import { prefer } from '@/preferences.js';
import * as os from '@/os.js';
import { matchesSession } from '@/utility/account-session.js';
import { $i } from '@/i.js';
import { store } from '@/store.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { unisonReload } from '@/utility/unison-reload.js';

function activeAccount() {
	if ($i && matchesSession($i, () => miLocalStorage.getItemAsJson('account'))) return true;
	void os.alert({ type: 'warning', text: i18n.ts._communityAccount.stale });
	return false;
}

function canAutoBackup() {
	return prefer.profile.name != null && prefer.profile.name.trim() !== '';
}

export async function setAutoBackup(enabled: boolean) {
	if (store.s.enablePreferencesAutoCloudBackup === enabled) return true;
	try {
		await store.updateDevice(() => ({ enablePreferencesAutoCloudBackup: enabled }));
		return true;
	} catch {
		await os.alert({ type: 'error', text: i18n.ts._preferencesBackups.cannotSave });
		return false;
	}
}

function pauseHint(pause: boolean) {
	return pause ? '\n' + i18n.ts._preferencesBackup.autoBackup + ' → ' + i18n.ts.off : '';
}

async function confirmPause(name: string, title: string) {
	const { canceled } = await os.confirm({
		type: 'warning', title, plainText: true,
		text: name + '\n' + i18n.ts._preferencesProfile.shareSameProfileBetweenDevicesIsNotRecommended + pauseHint(true),
	});
	return !canceled;
}

// Stop automatic writes before changing the target or deleting it. An already
// issued write must settle first, otherwise it could recreate a removed key.
async function changeBackup(pause: boolean, action: () => void | Promise<void>) {
	if (!activeAccount()) return false;
	if (pause && !await setAutoBackup(false)) return false;
	let completed = false;
	try {
		if (automaticWrite) await automaticWrite.catch(() => {});
		if (!activeAccount()) return false;
		await action();
		completed = true;
		return true;
	} finally {
		if (!completed && pause && $i && matchesSession($i, () => miLocalStorage.getItemAsJson('account'))) {
			await setAutoBackup(true);
		}
	}
}

export function getPreferencesProfileMenu(): MenuItem[] {
	const menu: MenuItem[] = [{
		type: 'label',
		text: prefer.profile.name || `(${i18n.ts.noName})`,
	}, {
		text: i18n.ts.rename,
		icon: 'ti ti-pencil',
		action: () => {
			renameProfile();
		},
	}, {
		text: i18n.ts.export,
		icon: 'ti ti-download',
		action: () => {
			exportCurrentProfile();
		},
	}, {
		text: i18n.ts.import,
		icon: 'ti ti-upload',
		action: () => {
			importProfile();
		},
	}];

	if (prefer.s.devMode) {
		menu.push({
			text: 'Copy profile as text',
			icon: 'ti ti-clipboard',
			action: () => {
				copyToClipboard(JSON.stringify(prefer.profile, null, '\t'));
			},
		});
	}

	return menu;
}

async function renameProfile() {
	const { canceled, result: name } = await os.inputText({
		title: i18n.ts._preferencesProfile.profileName,
		text: i18n.ts._preferencesProfile.profileNameDescription + '\n' + i18n.ts._preferencesProfile.profileNameDescription2,
		placeholder: prefer.profile.name || null,
		default: prefer.profile.name || null,
	});
	if (canceled || name == null || name.trim() === '' || name === prefer.profile.name || !activeAccount()) return;
	const pause = store.s.enablePreferencesAutoCloudBackup;
	if (pause && !await confirmPause(name, i18n.ts.rename)) return;
	const previous = prefer.profile.name;
	try {
		await changeBackup(pause, () => {
			try {
				prefer.renameProfile(name);
			} catch (error) {
				// renameProfile changes the in-memory name before saving it.
				prefer.profile.name = previous;
				throw error;
			}
		});
	} catch {
		await os.alert({ type: 'error', text: i18n.ts._preferencesBackups.cannotSave });
	}
}

function exportCurrentProfile() {
	const p = prefer.profile;
	const txtBlob = new Blob([JSON.stringify(p)], { type: 'text/plain' });
	const dummya = window.document.createElement('a');
	dummya.href = URL.createObjectURL(txtBlob);
	dummya.download = `${p.name || p.id}.misskeypreferences`;
	dummya.click();
}

function importProfile() {
	const input = window.document.createElement('input');
	input.type = 'file';
	input.accept = '.misskeypreferences';
	input.onchange = async () => {
		if (input.files == null || input.files.length === 0) return;

		const file = input.files[0];
		await restoreProfile(file.name, async () => JSON.parse(await file.text()));
	};

	input.click();
}

export async function backupCurrentProfile(): Promise<boolean> {
	if (!activeAccount()) return false;
	if (!canAutoBackup()) await renameProfile();
	if (!canAutoBackup()) return false;
	const name = prefer.profile.name;

	try {
		const backups = await listCloudBackups();
		if (backups.some(item => item.name === name)) {
			const { canceled } = await os.confirm({
				type: 'warning',
				title: name,
				text: i18n.ts.overwriteContentConfirm,
				plainText: true,
			});
			if (canceled) return false;
		}
		if (!activeAccount() || name !== prefer.profile.name) return false;
		await writeBackup();
		if (!activeAccount()) return false;
		os.success();
		return true;
	} catch {
		os.alert({ type: 'error', title: i18n.ts.error, text: i18n.ts.tryAgain });
		return false;
	}
}

async function writeBackup() {
	await misskeyApi('i/registry/set', {
		scope: ['client', 'preferences', 'backups'],
		key: prefer.profile.name,
		value: prefer.profile,
	}, undefined, AbortSignal.timeout(15000));
}

let automaticWrite: Promise<boolean> | undefined;

// Timer, logout and security actions may update an existing backup only.
// Creating a backup or replacing another device's profile requires manual confirmation.
export function cloudBackup() {
	if (automaticWrite) return automaticWrite;
	automaticWrite = updateExistingBackup().finally(() => {
		automaticWrite = undefined;
	});
	return automaticWrite;
}

async function updateExistingBackup() {
	const account = $i;
	if (!account || !canAutoBackup()) return false;
	const { name, id } = prefer.profile;
	const current = () => store.s.enablePreferencesAutoCloudBackup && name === prefer.profile.name && id === prefer.profile.id &&
		matchesSession(account, () => miLocalStorage.getItemAsJson('account'));
	if (!current()) return false;
	const remote = await misskeyApi('i/registry/get', {
		scope: ['client', 'preferences', 'backups'],
		key: name,
	}, undefined, AbortSignal.timeout(15000));
	if (!current() || !isRecord(remote) || remote.id !== id || remote.name !== name) return false;
	await writeBackup();
	return true;
}

export async function listCloudBackups() {
	const keys = await misskeyApi('i/registry/keys', {
		scope: ['client', 'preferences', 'backups'],
	});

	return keys.map(k => ({
		name: k,
	}));
}

export async function deleteCloudBackup(key: string) {
	const pause = store.s.enablePreferencesAutoCloudBackup && prefer.profile.name === key;
	const { canceled } = await os.confirm({
		type: 'warning', danger: true, plainText: true, okText: i18n.ts.delete,
		text: i18n.tsx.removeAreYouSure({ x: key }) + pauseHint(pause),
	});
	if (canceled) return false;
	return changeBackup(pause, async () => {
		await os.apiWithDialog('i/registry/remove', {
			scope: ['client', 'preferences', 'backups'],
			key,
		});
	});
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validPreference(key: string, value: unknown) {
	if (key === 'menu' || key === 'mutingEmojis') return Array.isArray(value) && value.every(item => typeof item === 'string');
	if (key === 'accounts') return Array.isArray(value) && value.every(item => Array.isArray(item) && typeof item[0] === 'string' && isRecord(item[1]));
	if (key === 'emojiPalettes') return Array.isArray(value) && value.every(item => isRecord(item) && Array.isArray(item.emojis) && item.emojis.every(emoji => typeof emoji === 'string'));
	if (['pinnedUserLists', 'widgets', 'deck.profiles', 'themes', 'statusbars', 'plugins', 'watermarkPresets', 'imageFramePresets'].includes(key)) {
		return Array.isArray(value) && value.every(isRecord);
	}
	return true;
}

// Missing keys and empty records can be normalized. Existing records need a
// fallback for accounts without their own override, or the next load may fail.
function validProfile(profile: unknown, key?: string) {
	return isRecord(profile) && profile.type === 'main' && typeof profile.name === 'string' &&
		typeof profile.id === 'string' && typeof profile.version === 'string' && Number.isFinite(profile.modifiedAt) &&
		(key == null || profile.name === key) && isRecord(profile.preferences) &&
		Object.entries(profile.preferences).every(([field, records]) => Array.isArray(records) &&
			records.every(row => Array.isArray(row) && isRecord(row[0]) && isRecord(row[2]) && validPreference(field, row[1])) &&
			(records.length === 0 || records.some(row => row[0].account == null)));
}

async function restoreProfile(name: string, read: () => Promise<unknown>, key?: string) {
	if (!activeAccount()) return;
	const pause = store.s.enablePreferencesAutoCloudBackup && (key == null || key !== prefer.profile.name);
	const { canceled } = await os.confirm({
		type: 'warning',
		title: i18n.ts._preferencesBackup.restoreFromBackup,
		text: i18n.tsx._preferencesBackups.applyConfirm({ name }) + pauseHint(pause),
		plainText: true,
		okText: i18n.ts.restore,
	});
	if (canceled || !activeAccount()) return;
	try {
		const profile = await read();
		if (!activeAccount()) return;
		if (!isRecord(profile) || !validProfile(profile, key)) {
			await os.alert({ type: 'error', text: i18n.ts._preferencesBackups.cannotLoad });
			return;
		}
		// An identically named backup may have been replaced on another device.
		const mustPause = store.s.enablePreferencesAutoCloudBackup && (key !== prefer.profile.name || profile.id !== prefer.profile.id);
		if (mustPause && !pause && !await confirmPause(name, i18n.ts._preferencesBackup.restoreFromBackup)) return;
		if (await changeBackup(mustPause, () => miLocalStorage.setItemAsJson('preferences', profile))) unisonReload();
	} catch {
		await os.alert({ type: 'error', title: i18n.ts._preferencesBackups.cannotLoad, text: i18n.ts.tryAgain });
	}
}

export function restoreFromCloudBackup(name: string) {
	return restoreProfile(name, () => misskeyApi('i/registry/get', {
		scope: ['client', 'preferences', 'backups'],
		key: name,
	}), name);
}
