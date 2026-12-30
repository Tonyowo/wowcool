/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { MenuItem } from '@/types/menu.js';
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

export async function setAutoBackup(enabled: boolean, conflict = false) {
	const pausedFor = conflict ? $i?.id ?? null : null;
	if (store.s.enablePreferencesAutoCloudBackup === enabled && store.s.preferencesBackupPausedFor === pausedFor) return true;
	try {
		await store.updateDevice(() => ({ enablePreferencesAutoCloudBackup: enabled, preferencesBackupPausedFor: pausedFor }));
		return true;
	} catch {
		if (!conflict) await os.alert({ type: 'error', text: i18n.ts._preferencesBackups.cannotSave });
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
	try {
		if (automaticWrite) await automaticWrite.catch(() => {});
		if (!activeAccount()) return false;
		await action();
		return true;
	} catch (error) {
		if (pause && $i && matchesSession($i, () => miLocalStorage.getItemAsJson('account'))) {
			// A conflict must never transiently re-enable the background timer.
			if (conflict(error)) await setAutoBackup(false, true);
			else await setAutoBackup(true);
		}
		throw error;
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

// Sign-in sessions live on this device. Copying their index creates
// unusable account switcher entries on a different device.
function portablePreferences<T extends object>(source: T) {
	const preferences = { ...source };
	Reflect.deleteProperty(preferences, 'accounts');
	// A backup cannot follow an in-flight write on the source device.
	for (const [key, records] of Object.entries(preferences)) {
		if (!Array.isArray(records) || !records.some(([, , meta]) => meta.pendingSync)) continue;
		const copy = records.map(([scope, value, meta]) => [scope, value, meta.pendingSync ? {} : meta]);
		Reflect.set(preferences, key, copy);
	}
	return preferences;
}

function portableProfile() {
	return { ...prefer.profile, preferences: portablePreferences(prefer.profile.preferences) };
}

function exportCurrentProfile() {
	const p = portableProfile();
	const txtBlob = new Blob([JSON.stringify(p)], { type: 'text/plain' });
	const dummya = window.document.createElement('a');
	dummya.href = URL.createObjectURL(txtBlob);
	dummya.download = `${p.name || p.id}.misskeypreferences`;
	dummya.click();
	window.setTimeout(() => URL.revokeObjectURL(dummya.href), 1000);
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

const backupScope = ['client', 'preferences', 'backups'];

function conflict(error: unknown) {
	return isRecord(error) && error.code === 'BACKUP_VERSION_CONFLICT';
}

// Restoring a profile also restores its ID. Keep device ownership outside
// exported preferences so a restored copy cannot silently take over uploads.
function writer() {
	const key = `preferencesBackupDevice:${$i!.id}` as const;
	const existing = miLocalStorage.getItem(key);
	if (existing) return existing;
	const id = crypto.randomUUID();
	miLocalStorage.setItem(key, id);
	return id;
}

async function readBackup(key: string) {
	try {
		const remote = await misskeyApi('i/registry/get-detail', { scope: backupScope, key }, undefined, AbortSignal.timeout(15000));
		if (!remote.backupVersion) throw new Error('Missing backup version');
		return { version: remote.backupVersion, value: remote.value };
	} catch (error) {
		if (isRecord(error) && error.code === 'NO_SUCH_KEY') return null;
		throw error;
	}
}

export async function backupCurrentProfile(): Promise<boolean> {
	if (!activeAccount()) return false;
	if (!canAutoBackup()) await renameProfile();
	if (!canAutoBackup()) return false;
	const name = prefer.profile.name;

	try {
		const remote = await readBackup(name);
		if (!activeAccount() || name !== prefer.profile.name) return false;
		if (remote) {
			const { canceled } = await os.confirm({
				type: 'warning',
				title: name,
				text: i18n.ts.overwriteContentConfirm,
				plainText: true,
			});
			if (canceled) return false;
		}
		if (!activeAccount() || name !== prefer.profile.name) return false;
		await writeBackup(remote?.version ?? null);
		if (!activeAccount()) return false;
		os.success();
		return true;
	} catch (error) {
		await os.alert({ type: 'error', title: i18n.ts.error, text: conflict(error) ? i18n.ts._communityPreferences.backupConflict : i18n.ts.tryAgain });
		return false;
	}
}

function backupSnapshot() {
	return { ...portableProfile(), backupWriter: writer() };
}

// PostgreSQL jsonb may reorder object keys. Preserve array order and the exact JSON data.
function backupContent(value: unknown) {
	return JSON.stringify(value, (_key, entry: unknown) => isRecord(entry)
		? Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]]))
		: entry);
}

async function writeBackup(expectedBackupVersion: string | null, value = backupSnapshot()) {
	await misskeyApi('i/registry/set', {
		scope: backupScope,
		key: prefer.profile.name,
		value,
		expectedBackupVersion,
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
	const remote = await readBackup(name);
	if (!current()) return false;
	const value = remote?.value;
	if (!remote || !isRecord(value) || !validProfile(value, name) || value.id !== id ||
		(value.backupWriter != null && value.backupWriter !== writer()) || Number(value.modifiedAt) > prefer.profile.modifiedAt) {
		await setAutoBackup(false, true);
		return false;
	}
	const snapshot = backupSnapshot();
	const sent = backupContent(snapshot);
	try {
		await writeBackup(remote.version, snapshot);
		return true;
	} catch (error) {
		if (!conflict(error)) throw error;
		if (!current()) return false;
		// Another tab may have saved the identical snapshot. Verify once without retrying the write.
		const latest = await readBackup(name).catch(() => null);
		if (current() && latest && latest.version !== remote.version && backupContent(latest.value) === sent) return true;
		if (current()) await setAutoBackup(false, true);
		return false;
	}
}

export async function listCloudBackups() {
	const keys = await misskeyApi('i/registry/keys', { scope: backupScope }, undefined, AbortSignal.timeout(15000));
	return Array.from(new Set(keys), name => ({ name }));
}

export async function deleteCloudBackup(key: string) {
	if (!activeAccount()) return false;
	const remote = await readBackup(key);
	if (!activeAccount()) return false;
	const pause = store.s.enablePreferencesAutoCloudBackup && prefer.profile.name === key;
	if (!remote) {
		if (pause) await setAutoBackup(false, true);
		await os.alert({ type: 'warning', text: i18n.ts._communityPreferences.backupConflict });
		return true;
	}
	const { canceled } = await os.confirm({
		type: 'warning', danger: true, plainText: true, okText: i18n.ts.delete,
		text: i18n.tsx.removeAreYouSure({ x: key }) + pauseHint(pause),
	});
	if (canceled) return false;
	try {
		return await changeBackup(pause, async () => {
			await misskeyApi('i/registry/remove', {
				scope: backupScope, key, expectedBackupVersion: remote.version,
			}, undefined, AbortSignal.timeout(15000));
		});
	} catch (error) {
		if (!conflict(error)) throw error;
		await os.alert({ type: 'warning', text: i18n.ts._communityPreferences.backupConflict });
		return false;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validPreference(key: string, value: unknown) {
	if (key === 'dataSaver') return isRecord(value) && Object.values(value).every(item => typeof item === 'boolean');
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
		if (!isRecord(profile) || !isRecord(profile.preferences) || !validProfile(profile, key)) {
			await os.alert({ type: 'error', text: i18n.ts._preferencesBackups.cannotLoad });
			return;
		}
		// An identically named backup may have been replaced on another device.
		const mustPause = store.s.enablePreferencesAutoCloudBackup && (key !== prefer.profile.name || profile.id !== prefer.profile.id ||
			(profile.backupWriter != null && profile.backupWriter !== writer()));
		if (mustPause && !pause && !await confirmPause(name, i18n.ts._preferencesBackup.restoreFromBackup)) return;
		// Older backups may still contain a write belonging to another device.
		const preferences = portablePreferences(profile.preferences);
		if (prefer.profile.preferences.accounts) preferences.accounts = prefer.profile.preferences.accounts;
		const restored: Record<string, unknown> = { ...profile, preferences };
		delete restored.backupWriter;
		if (await changeBackup(mustPause, () => miLocalStorage.setItemAsJson('preferences', restored))) unisonReload();
	} catch {
		await os.alert({ type: 'error', title: i18n.ts._preferencesBackups.cannotLoad, text: i18n.ts.tryAgain });
	}
}

export function restoreFromCloudBackup(name: string) {
	return restoreProfile(name, () => misskeyApi('i/registry/get', {
		scope: backupScope,
		key: name,
	}, undefined, AbortSignal.timeout(15000)), name);
}
