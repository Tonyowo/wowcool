/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { defineComponent, h, Suspense } from 'vue';
import Profiles from '@/pages/settings/profiles.vue';
import { backupCurrentProfile, cloudBackup, deleteCloudBackup, getPreferencesProfileMenu, restoreFromCloudBackup } from '@/preferences/utility.js';
import { store } from '@/store.js';
import { i18n } from '@/i18n.js';

const { account, profile, api, alert, confirm, save, reload, set, inputText, renameProfile } = vi.hoisted(() => ({
	account: { id: 'test', token: 'session' },
	profile: { name: 'desktop', id: 'profile', type: 'main', version: '1', modifiedAt: 123, preferences: { animation: [[{}, true, {}]] } },
	api: vi.fn(), alert: vi.fn(), confirm: vi.fn(), save: vi.fn(), reload: vi.fn(), set: vi.fn(),
	inputText: vi.fn(), renameProfile: vi.fn(),
}));

vi.mock('@/i.js', () => ({ $i: account }));
const version = 'row1:2026-12-27T01:00:00.000Z';
const detail = { value: profile, backupVersion: version };
const missing = { code: 'NO_SUCH_KEY' };
const conflict = { code: 'BACKUP_VERSION_CONFLICT' };
vi.mock('@/store.js', () => ({ store: {
	updateDevice: async (change: () => { enablePreferencesAutoCloudBackup: boolean; preferencesBackupPausedFor: string | null }) => {
		const patch = change();
		await set('enablePreferencesAutoCloudBackup', patch.enablePreferencesAutoCloudBackup);
		store.s.preferencesBackupPausedFor = store.r.preferencesBackupPausedFor.value = patch.preferencesBackupPausedFor;
	},
	s: { enablePreferencesAutoCloudBackup: false, preferencesBackupPausedFor: null },
	r: { enablePreferencesAutoCloudBackup: { value: false }, preferencesBackupPausedFor: { value: null } },
} }));
vi.mock('@/local-storage.js', () => ({ miLocalStorage: {
	getItemAsJson: () => JSON.parse(localStorage.getItem('account') ?? 'null'), setItemAsJson: save,
	getItem: (key: string) => localStorage.getItem(key),
	setItem: (key: string, value: string) => localStorage.setItem(key, value),
} }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/utility/unison-reload.js', () => ({ unisonReload: reload }));
vi.mock('@/preferences.js', () => ({ prefer: { profile, renameProfile, s: {} } }));
vi.mock('@/os.js', () => ({ confirm, alert, inputText, success: vi.fn(), apiWithDialog: api }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/utility/storage.js', () => ({ storagePersistenceSupported: false, getStoragePersistenceStatusRef: async () => ({ value: false }) }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<section/>' } }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));

function openPanel() {
	return render(defineComponent({ setup: () => () => h('main', [h(Suspense, null, { default: () => h(Profiles) })]) }), {
		global: { stubs: {
			SearchMarker: { template: '<div><slot/></div>' },
			MkLoading: true, MkResult: { template: '<div><slot/></div>' },
		} },
	});
}

beforeEach(() => {
	localStorage.setItem('account', JSON.stringify(account));
	setBackup(false);
	store.s.preferencesBackupPausedFor = store.r.preferencesBackupPausedFor.value = null;
	set.mockImplementation(async (_key, enabled) => setBackup(enabled));
});

function setBackup(enabled: boolean) {
	store.s.enablePreferencesAutoCloudBackup = enabled;
	store.r.enablePreferencesAutoCloudBackup.value = enabled;
}

afterEach(() => {
	cleanup();
	localStorage.removeItem('preferencesBackupDevice:test');
	localStorage.removeItem('account');
	vi.restoreAllMocks();
	vi.resetAllMocks();
});

test('restore acts on the selected backup only after confirmation and does not change the automatic backup preference', async () => {
	api.mockResolvedValueOnce(['laptop', profile.name]).mockResolvedValueOnce(profile);
	confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false });
	const page = openPanel();
	const restore = await page.findByRole('button', { name: i18n.ts.restore + ' desktop' });
	await fireEvent.click(restore);
	await waitFor(() => expect(restore.hasAttribute('disabled')).toBe(false));
	expect(api).toHaveBeenCalledOnce();
	expect(save).not.toHaveBeenCalled();
	await fireEvent.click(restore);
	await waitFor(() => expect(reload).toHaveBeenCalledOnce());
	expect(confirm.mock.lastCall?.[0].text).toContain(profile.name);
	expect(api.mock.lastCall).toEqual(['i/registry/get', { scope: ['client', 'preferences', 'backups'], key: profile.name }, undefined, expect.anything()]);
	expect(save).toHaveBeenCalledWith('preferences', profile);
	expect(set).not.toHaveBeenCalled();
});

test('switching accounts while fetching a backup leaves the new session untouched', async () => {
	confirm.mockResolvedValueOnce({ canceled: false });
	api.mockImplementationOnce(async () => {
		localStorage.removeItem('account');
		return profile;
	});
	await restoreFromCloudBackup(profile.name);
	expect(alert.mock.lastCall?.[0].text).toBe(i18n.ts._communityAccount.stale);
	expect(save).not.toHaveBeenCalled();
	expect(reload).not.toHaveBeenCalled();
});

test('a canceled or failed deletion leaves both backups available, retry removes only the selected one', async () => {
	api.mockResolvedValueOnce(['laptop', profile.name]).mockResolvedValueOnce(detail).mockResolvedValueOnce(detail).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(detail).mockResolvedValueOnce(undefined);
	confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValue({ canceled: false });
	const page = openPanel();
	const remove = await page.findByRole('button', { name: i18n.ts.delete + ' desktop' });
	await fireEvent.click(remove);
	await waitFor(() => expect(remove.hasAttribute('disabled')).toBe(false));
	expect(api).toHaveBeenCalledTimes(2);
	await fireEvent.click(remove);
	await waitFor(() => expect(remove.hasAttribute('disabled')).toBe(false));
	expect(api.mock.lastCall).toEqual(['i/registry/remove', { scope: ['client', 'preferences', 'backups'], key: profile.name, expectedBackupVersion: version }, undefined, expect.anything()]);
	expect(page.getByRole('button', { name: i18n.ts.restore + ' desktop' })).toBeTruthy();
	await fireEvent.click(remove);
	await waitFor(() => expect(remove.isConnected).toBe(false));
	expect(page.getByRole('button', { name: i18n.ts.restore + ' laptop' })).toBeTruthy();
});

function importFile(text: () => Promise<string>) {
	const action = getPreferencesProfileMenu().find(item => 'text' in item && item.text === i18n.ts.import);
	if (!action || !('action' in action)) throw new Error('Import is missing');
	const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
	action.action(new Event('click') as PointerEvent);
	const input = picker.mock.instances[0] as HTMLInputElement;
	Object.defineProperty(input, 'files', { value: [{ name: 'export.misskeypreferences', text }] });
	return input;
}

test('import requires confirmation and leaves local preferences intact when the file is unreadable', async () => {
	const text = vi.fn().mockResolvedValueOnce('broken').mockResolvedValueOnce(JSON.stringify(profile));
	const input = importFile(text);
	confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValue({ canceled: false });
	await input.onchange!(new Event('change'));
	expect(text).not.toHaveBeenCalled();
	await input.onchange!(new Event('change'));
	expect(alert.mock.lastCall?.[0].title).toBe(i18n.ts._preferencesBackups.cannotLoad);
	expect(save).not.toHaveBeenCalled();
	await input.onchange!(new Event('change'));
	expect(save).toHaveBeenCalledWith('preferences', profile);
	expect(reload).toHaveBeenCalledOnce();
	expect(api).not.toHaveBeenCalled();
});

test.each([
	null,
	{ ...profile, name: 'other' },
	{ ...profile, modifiedAt: null },
	{ ...profile, preferences: { animation: [null] } },
	{ ...profile, preferences: { animation: [[{ account: 'other' }, true, {}]] } },
	{ ...profile, preferences: { menu: [[{}, null, {}]] } },
	{ ...profile, preferences: { menu: [[{}, ['search', null], {}]] } },
	{ ...profile, preferences: { widgets: [[{}, null, {}]] } },
	{ ...profile, preferences: { emojiPalettes: [[{}, [{ emojis: null }], {}]] } },
])('invalid backup data never replaces local settings', async data => {
	confirm.mockResolvedValueOnce({ canceled: false });
	api.mockResolvedValueOnce(data);
	await restoreFromCloudBackup(profile.name);
	expect(alert).toHaveBeenCalledOnce();
	expect(save).not.toHaveBeenCalled();
	expect(reload).not.toHaveBeenCalled();
});

test('a failed delete rolls back automatic backup and a successful delete stops logout and scheduled writes', async () => {
	setBackup(true);
	confirm.mockResolvedValue({ canceled: false });
	api.mockResolvedValueOnce(detail).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(detail).mockResolvedValueOnce(undefined);
	await expect(deleteCloudBackup('desktop')).rejects.toThrow('offline');
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(true);
	expect(confirm.mock.lastCall?.[0].text).toContain(i18n.ts.off);
	expect(set.mock.calls.map(args => args[1])).toEqual([false, true]);
	await expect(deleteCloudBackup('desktop')).resolves.toBe(true);
	await expect(cloudBackup()).resolves.toBe(false);
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
	expect(api.mock.calls.map(args => args[0])).toEqual(['i/registry/get-detail', 'i/registry/remove', 'i/registry/get-detail', 'i/registry/remove']);
});

test('deleting a different backup and restoring the same profile keep automatic backup on', async () => {
	setBackup(true);
	confirm.mockResolvedValue({ canceled: false });
	api.mockResolvedValueOnce(detail).mockResolvedValueOnce(undefined).mockResolvedValueOnce(profile);
	await deleteCloudBackup('laptop');
	await restoreFromCloudBackup('desktop');
	expect(save).toHaveBeenCalledOnce();
	expect(set).not.toHaveBeenCalled();
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(true);
});

test('a failed switch write aborts deletion without removing the cloud copy', async () => {
	setBackup(true);
	confirm.mockResolvedValue({ canceled: false });
	api.mockResolvedValueOnce(detail);
	set.mockRejectedValueOnce(new Error('quota'));
	await expect(deleteCloudBackup('desktop')).resolves.toBe(false);
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(true);
	expect(alert.mock.lastCall?.[0].text).toBe(i18n.ts._preferencesBackups.cannotSave);
	expect(api).toHaveBeenCalledOnce();
});

test('same-name replacement by another device requires a pause confirmation and respects cancellation', async () => {
	setBackup(true);
	confirm.mockResolvedValueOnce({ canceled: false }).mockResolvedValueOnce({ canceled: true }).mockResolvedValue({ canceled: false });
	api.mockResolvedValue({ ...profile, id: 'p2' });
	await restoreFromCloudBackup('desktop');
	expect(confirm.mock.lastCall?.[0].text).toContain(i18n.ts.off);
	expect(save).not.toHaveBeenCalled();
	expect(set).not.toHaveBeenCalled();
	await restoreFromCloudBackup('desktop');
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
	expect(save).toHaveBeenCalledOnce();
});

test('renaming a profile pauses automatic writes to the new name, keeping the same name does nothing', async () => {
	setBackup(true);
	inputText.mockResolvedValueOnce({ canceled: false, result: 'desktop' }).mockResolvedValueOnce({ canceled: false, result: 'laptop' });
	confirm.mockResolvedValue({ canceled: false });
	const action = getPreferencesProfileMenu().find(item => 'text' in item && item.text === i18n.ts.rename);
	if (!action || !('action' in action)) throw new Error('Rename is missing');
	action.action(new Event('click') as PointerEvent);
	await Promise.resolve();
	expect(confirm).not.toHaveBeenCalled();
	expect(set).not.toHaveBeenCalled();
	action.action(new Event('click') as PointerEvent);
	await waitFor(() => expect(renameProfile).toHaveBeenCalledWith('laptop'));
	expect(confirm.mock.lastCall?.[0].text).toContain(i18n.ts.off);
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
});

test('restoring a different device turns off automatic uploads only after validating the snapshot', async () => {
	setBackup(true);
	confirm.mockResolvedValue({ canceled: false });
	api.mockResolvedValueOnce(null).mockResolvedValue({ ...profile, name: 'laptop', id: 'p2' });
	await restoreFromCloudBackup('laptop');
	expect(set).not.toHaveBeenCalled();
	save.mockImplementationOnce(() => { throw new Error('quota'); });
	await restoreFromCloudBackup('laptop');
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(true);
	expect(reload).not.toHaveBeenCalled();
	await restoreFromCloudBackup('laptop');
	expect(confirm.mock.lastCall?.[0].text).toContain(i18n.ts.off);
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
	expect(reload).toHaveBeenCalledOnce();
});

test.each(['desktop', ''])('importing a file named "%s" pauses automatic uploads before replacing the profile', async name => {
	setBackup(true);
	confirm.mockResolvedValue({ canceled: false });
	const input = importFile(async () => JSON.stringify({ ...profile, name }));
	await input.onchange!(new Event('change'));
	expect(confirm.mock.lastCall?.[0].text).toContain(i18n.ts.off);
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
	expect(set.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
	expect(reload).toHaveBeenCalledOnce();
});

test('automatic uploads can retry after a network failure and upgrade legacy snapshots', async () => {
	setBackup(true);
	api.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(detail).mockResolvedValueOnce(undefined);
	await expect(cloudBackup()).rejects.toThrow('offline');
	await expect(cloudBackup()).resolves.toBe(true);
	expect(api.mock.calls.map(args => args[0])).toEqual(['i/registry/get-detail', 'i/registry/get-detail', 'i/registry/set']);
	expect(api.mock.lastCall?.[1]).toMatchObject({ expectedBackupVersion: version, value: { ...profile, backupWriter: expect.any(String) } });
	expect(profile).not.toHaveProperty('backupWriter');
});

test.each([null, { ...profile, id: 'laptop' }, { ...profile, modifiedAt: 200 }, { ...profile, backupWriter: 'laptop' }])('deleted or replaced backups pause background writes without a blocking dialog', async value => {
	setBackup(true);
	if (value) api.mockResolvedValueOnce({ ...detail, value });
	else api.mockRejectedValueOnce(missing);
	await expect(cloudBackup()).resolves.toBe(false);
	await expect(cloudBackup()).resolves.toBe(false);
	expect(api).toHaveBeenCalledOnce();
	expect(alert).not.toHaveBeenCalled();
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
	expect(store.s.preferencesBackupPausedFor).toBe(account.id);
	api.mockResolvedValueOnce([]);
	const page = openPanel();
	await page.findByText(i18n.ts._communityPreferences.backupPaused);
});

test('a second tab saving exactly the same backup does not turn off automatic backup', async () => {
	setBackup(true);
	localStorage.setItem('preferencesBackupDevice:test', 'browser');
	api.mockResolvedValueOnce(detail).mockRejectedValueOnce(conflict).mockResolvedValueOnce({
		backupVersion: 'new', value: { backupWriter: 'browser', ...profile },
	});
	await expect(Promise.all([cloudBackup(), cloudBackup()])).resolves.toEqual([true, true]);
	expect(api.mock.calls.map(args => args[0])).toEqual(['i/registry/get-detail', 'i/registry/set', 'i/registry/get-detail']);
	expect(set).not.toHaveBeenCalled();
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(true);
});

test.each([
	{ ...profile, backupWriter: 'laptop' },
	{ ...profile, backupWriter: 'browser', preferences: { animation: [[{}, false, {}]] } },
	null,
])('automatic writes never retry a conflicting update or deletion', async value => {
	setBackup(true);
	localStorage.setItem('preferencesBackupDevice:test', 'browser');
	api.mockResolvedValueOnce(detail).mockRejectedValueOnce(conflict);
	if (value) api.mockResolvedValueOnce({ backupVersion: 'new', value });
	else api.mockRejectedValueOnce(missing);
	await expect(Promise.all([cloudBackup(), cloudBackup()])).resolves.toEqual([false, false]);
	await expect(cloudBackup()).resolves.toBe(false);
	expect(api.mock.calls.map(args => args[0])).toEqual(['i/registry/get-detail', 'i/registry/set', 'i/registry/get-detail']);
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
	expect(alert).not.toHaveBeenCalled();
});

test('the conflict check compares the snapshot sent before a local change, not the current profile', async () => {
	setBackup(true);
	localStorage.setItem('preferencesBackupDevice:test', 'browser');
	const later = { animation: [[{}, false, {}]] };
	const original = profile.preferences.animation;
	api.mockResolvedValueOnce(detail).mockImplementationOnce(async () => {
		profile.preferences.animation = later.animation;
		throw conflict;
	}).mockResolvedValueOnce({ backupVersion: 'new', value: { ...profile, backupWriter: 'browser', preferences: later } });
	try {
		await expect(cloudBackup()).resolves.toBe(false);
		expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
	} finally {
		profile.preferences.animation = original;
	}
});

test('a failed conflict check pauses automatic writes without issuing a second upload', async () => {
	setBackup(true);
	api.mockResolvedValueOnce(detail).mockRejectedValueOnce(conflict).mockRejectedValueOnce(new Error('offline'));
	await expect(cloudBackup()).resolves.toBe(false);
	expect(store.s.enablePreferencesAutoCloudBackup).toBe(false);
	expect(api.mock.calls.map(args => args[0])).toEqual(['i/registry/get-detail', 'i/registry/set', 'i/registry/get-detail']);
});

test('a conflicted deletion does not briefly re-enable automatic writes', async () => {
	setBackup(true);
	confirm.mockResolvedValue({ canceled: false });
	api.mockResolvedValueOnce(detail).mockRejectedValueOnce(conflict);
	await expect(deleteCloudBackup(profile.name)).resolves.toBe(false);
	expect(set).not.toHaveBeenCalledWith('enablePreferencesAutoCloudBackup', true);
	expect(store.s.preferencesBackupPausedFor).toBe(account.id);
	await expect(cloudBackup()).resolves.toBe(false);
	expect(api).toHaveBeenCalledTimes(2);
});

test('a versionless response cannot turn an overwrite into a creation request', async () => {
	api.mockResolvedValue({ value: profile });
	await expect(backupCurrentProfile()).resolves.toBe(false);
	await expect(cloudBackup()).resolves.toBe(false);
	expect(api).toHaveBeenCalledOnce();
	expect(api.mock.lastCall?.[0]).toBe('i/registry/get-detail');
});

test('same-name creation uses an explicit null condition, a concurrent change cancels manual overwrite and deletion', async () => {
	confirm.mockResolvedValue({ canceled: false });
	api.mockRejectedValueOnce(missing).mockRejectedValueOnce(conflict);
	await expect(backupCurrentProfile()).resolves.toBe(false);
	expect(api.mock.lastCall?.[1].expectedBackupVersion).toBeNull();
	expect(alert.mock.lastCall?.[0].text).toBe(i18n.ts._communityPreferences.backupConflict);
	for (const action of [backupCurrentProfile, () => deleteCloudBackup(profile.name)]) {
		api.mockResolvedValueOnce(detail).mockRejectedValueOnce(conflict);
		await expect(action()).resolves.toBe(false);
		expect(api.mock.lastCall?.[1].expectedBackupVersion).toBe(version);
		expect(alert.mock.lastCall?.[0].text).toBe(i18n.ts._communityPreferences.backupConflict);
	}
	expect(api).toHaveBeenCalledTimes(6);
});

test('restoring a snapshot from another device does not import its writer identity', async () => {
	setBackup(true);
	api.mockResolvedValueOnce({ ...profile, backupWriter: 'laptop' });
	confirm.mockResolvedValue({ canceled: false });
	await restoreFromCloudBackup(profile.name);
	expect(set).toHaveBeenCalledWith('enablePreferencesAutoCloudBackup', false);
	expect(save).toHaveBeenCalledWith('preferences', profile);
	expect(save.mock.lastCall?.[1]).not.toHaveProperty('backupWriter');
});

test('automatic backup disabled during a pending read cannot write the deleted snapshot', async () => {
	setBackup(true);
	const request = Promise.withResolvers<typeof detail>();
	api.mockReturnValueOnce(request.promise).mockResolvedValueOnce(detail).mockResolvedValueOnce(undefined);
	confirm.mockResolvedValue({ canceled: false });
	const pending = cloudBackup();
	const deletion = deleteCloudBackup('desktop');
	await waitFor(() => expect(set).toHaveBeenCalledWith('enablePreferencesAutoCloudBackup', false));
	request.resolve(detail);
	await expect(pending).resolves.toBe(false);
	await expect(deletion).resolves.toBe(true);
	expect(api.mock.calls.map(args => args[0])).toEqual(['i/registry/get-detail', 'i/registry/get-detail', 'i/registry/remove']);
});

test('a failed refresh cannot leave restore or delete active for stale cloud backups', async () => {
	const request = Promise.withResolvers<string[]>();
	api.mockResolvedValueOnce(['desktop']).mockReturnValueOnce(request.promise).mockResolvedValueOnce(['mobile']);
	const page = openPanel();
	const restore = await page.findByRole('button', { name: i18n.ts.restore + ' desktop' });
	const remove = page.getByRole('button', { name: i18n.ts.delete + ' desktop' });
	window.dispatchEvent(new Event('online'));
	await waitFor(() => expect(restore.hasAttribute('disabled')).toBe(true));
	expect(remove.hasAttribute('disabled')).toBe(true);
	request.reject(new Error('offline'));
	const retry = await page.findByText(i18n.ts.retry);
	expect(page.queryByText('desktop')).toBeNull();
	await fireEvent.click(retry);
	expect(await page.findByRole('button', { name: i18n.ts.restore + ' mobile' })).toBeTruthy();
	expect(page.queryByText('desktop')).toBeNull();
});

test('the switch and restore button stay disabled until turning off automatic backup finishes', async () => {
	setBackup(true);
	api.mockResolvedValueOnce(['desktop']);
	const request = Promise.withResolvers<void>();
	set.mockReturnValueOnce(request.promise);
	const page = openPanel();
	const restore = await page.findByRole('button', { name: i18n.ts.restore + ' desktop' });
	const toggle = page.getByRole('switch');
	await fireEvent.click(toggle);
	expect(toggle.hasAttribute('disabled')).toBe(true);
	expect(restore.hasAttribute('disabled')).toBe(true);
	request.resolve();
	await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
	expect(restore.hasAttribute('disabled')).toBe(false);
});

test('turning on automatic backup protects an existing snapshot and requires a successful first upload', async () => {
	api.mockResolvedValueOnce([]).mockResolvedValueOnce(detail).mockRejectedValueOnce(missing).mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(missing).mockResolvedValueOnce(undefined).mockResolvedValueOnce([profile.name]);
	confirm.mockResolvedValueOnce({ canceled: true });
	const page = openPanel();
	await page.findByText(i18n.ts._preferencesBackup.noBackupsFoundTitle);
	const toggle = page.getByRole('switch');
	await fireEvent.click(toggle);
	await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
	expect(set).not.toHaveBeenCalled();
	expect(api).toHaveBeenCalledTimes(2);
	await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
	await fireEvent.click(toggle);
	await waitFor(() => expect(alert).toHaveBeenCalledOnce());
	await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
	expect(set).not.toHaveBeenCalled();
	await fireEvent.click(toggle);
	await waitFor(() => expect(set).toHaveBeenCalledWith('enablePreferencesAutoCloudBackup', true));
	await page.findByRole('button', { name: i18n.ts.restore + ' desktop' });
});

test('backups omit the device login index and old backups cannot replace it', async () => {
	const local = [[{}, [['local', { id: 'here', username: 'alice' }]], {}]];
	const foreign = [[{}, [['remote', { id: 'there', username: 'bob' }]], {}]];
	Object.assign(profile.preferences, { accounts: local });
	try {
		api.mockRejectedValueOnce({ code: 'NO_SUCH_KEY' }).mockResolvedValueOnce(undefined);
		await expect(backupCurrentProfile()).resolves.toBe(true);
		expect(api.mock.lastCall?.[1].value.preferences).not.toHaveProperty('accounts');
		confirm.mockResolvedValueOnce({ canceled: false });
		api.mockResolvedValueOnce({ ...profile, preferences: { ...profile.preferences, accounts: foreign } });
		await restoreFromCloudBackup(profile.name);
		expect(save).toHaveBeenCalledWith('preferences', profile);
		expect(profile.preferences).toHaveProperty('accounts', local);
	} finally {
		Reflect.deleteProperty(profile.preferences, 'accounts');
	}
});

test('a malformed data saver cannot replace the active settings', async () => {
	confirm.mockResolvedValueOnce({ canceled: false });
	api.mockResolvedValueOnce({ ...profile, preferences: { dataSaver: [[{}, { media: 'false' }, {}]] } });
	await restoreFromCloudBackup(profile.name);
	expect(save).not.toHaveBeenCalled();
	expect(reload).not.toHaveBeenCalled();
});

test('a backup preserves the local value without copying an unfinished sync to the next device', async () => {
	const meta = { sync: true, pendingSync: { id: 'local', started: Date.now() } };
	Object.assign(profile.preferences, { animation: [[{}, false, meta]] });
	try {
		api.mockRejectedValueOnce({ code: 'NO_SUCH_KEY' }).mockResolvedValueOnce(undefined);
		await expect(backupCurrentProfile()).resolves.toBe(true);
		expect(api.mock.lastCall?.[1].value.preferences.animation).toEqual([[{}, false, {}]]);
		expect(profile.preferences.animation[0][2]).toEqual(meta);
	} finally {
		Object.assign(profile.preferences, { animation: [[{}, true, {}]] });
	}
});

test('a legacy backup cannot import another device’s pending writes or disable unrelated sync', async () => {
	confirm.mockResolvedValueOnce({ canceled: false });
	const preferences = {
		animation: [[{}, false, { sync: true, pendingSync: { id: 'phone', started: Date.now() } }]],
		skipNoteRender: [[{}, true, { sync: true }]],
	};
	api.mockResolvedValueOnce({ ...profile, preferences });
	await restoreFromCloudBackup(profile.name);
	expect(save).toHaveBeenCalledWith('preferences', { ...profile, preferences: {
		animation: [[{}, false, {}]], skipNoteRender: preferences.skipNoteRender,
	} });
	expect(preferences.animation[0][2]).toHaveProperty('pendingSync');
});

test('an empty cloud backup list stays mounted but read-only while checking again', async () => {
	const pending = Promise.withResolvers<string[]>();
	api.mockResolvedValueOnce([]).mockReturnValueOnce(pending.promise);
	const page = openPanel();
	const button = await page.findByText(i18n.ts._communityPreferences.backupNow);
	window.dispatchEvent(new Event('online'));
	await waitFor(() => expect(button.closest('button')?.disabled).toBe(true));
	expect(button.isConnected).toBe(true);
	pending.resolve([]);
	await waitFor(() => expect(button.closest('button')?.disabled).toBe(false));
});
