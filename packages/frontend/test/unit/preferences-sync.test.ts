/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { computed } from 'vue';
import { PreferencesManager } from '@/preferences/manager.js';
import type { StorageProvider } from '@/preferences/manager.js';

vi.mock('@/os.js', () => ({ toast: vi.fn(), waiting: () => vi.fn(), alert: vi.fn(), select: vi.fn() }));
vi.mock('@/preferences/def.js', () => ({ PREF_DEF: { animation: { default: true }, animatedMfm: { default: true } } }));

function provider() {
	return {
		load: () => ({
			type: 'main' as const, version: '1', name: 'test', id: '1', modifiedAt: 1,
			preferences: { animation: [[{}, true, { sync: true }]], animatedMfm: [[{}, true, { sync: true }]] },
		}),
		save: vi.fn(),
		cloudGetBulk: vi.fn(),
		cloudSet: vi.fn(),
		cloudGet: vi.fn(),
	} satisfies StorageProvider;
}

test('slow startup preferences apply only to keys untouched during the read', async () => {
	const io = provider();
	io.cloudGetBulk.mockResolvedValue({ animation: true, animatedMfm: false });
	const prefs = new PreferencesManager(io, { id: 'alice' });
	prefs.commit('animation', false);
	await prefs.cloudReady;
	expect(prefs.s.animation).toBe(false);
	expect(prefs.s.animatedMfm).toBe(false);
});

test('tab reload does not read stale cloud state or re-save an older profile', async () => {
	const io = provider();
	io.cloudGetBulk.mockResolvedValue({ animation: false });
	const prefs = new PreferencesManager(io, { id: 'alice' });
	io.save.mockClear();
	prefs.reloadProfile();
	await prefs.cloudReady;
	expect(prefs.s.animation).toBe(true);
	expect(io.cloudGetBulk).toHaveBeenCalledTimes(1);
	expect(io.save).not.toHaveBeenCalled();
});

test('offline reads keep local values and overlapping writes preserve order', async () => {
	const io = provider();
	io.cloudGetBulk.mockRejectedValue(new Error('offline'));
	const prefs = new PreferencesManager(io, { id: 'alice' });
	await prefs.cloudReady;
	expect(prefs.s.animation).toBe(true);
	let finish!: () => void;
	io.cloudSet.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
	prefs.commit('animation', false);
	await Promise.resolve();
	prefs.commit('animation', true);
	await Promise.resolve();
	expect(io.cloudSet).toHaveBeenCalledTimes(1);
	finish();
	await vi.waitFor(() => expect(io.cloudSet).toHaveBeenCalledTimes(2));
	expect(io.cloudSet.mock.calls.map(([ctx]) => ctx.value)).toEqual([false, true]);
});

test('resume is throttled, rechecks successful edits and leaves failed writes untouched', async () => {
	vi.useFakeTimers();
	try {
		const io = provider();
		io.cloudGetBulk.mockResolvedValueOnce({}).mockResolvedValue({ animation: true, animatedMfm: true });
		io.cloudSet.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
		const prefs = new PreferencesManager(io, { id: 'alice' });
		await prefs.cloudReady;
		prefs.commit('animation', false);
		prefs.commit('animatedMfm', false);
		await vi.advanceTimersByTimeAsync(1000);
		await prefs.refreshSyncedPreferences();
		expect(io.cloudGetBulk).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(30_000);
		await prefs.refreshSyncedPreferences();
		expect(io.cloudGetBulk).toHaveBeenLastCalledWith({ needs: [{ key: 'animation', scope: {} }] });
		expect(prefs.s.animation).toBe(true);
		expect(prefs.s.animatedMfm).toBe(false);
		expect(io.cloudSet).toHaveBeenCalledTimes(2);
	} finally {
		vi.useRealTimers();
	}
});

test('failure to enable sync keeps local preferences and can be retried', async () => {
	const io = provider();
	io.cloudGetBulk.mockResolvedValue({});
	const prefs = new PreferencesManager(io, { id: 'alice' });
	await prefs.cloudReady;
	prefs.disableSync('animation');
	io.cloudGet.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(null);
	expect(await prefs.enableSync('animation', false)).toEqual({ enabled: false });
	io.cloudSet.mockRejectedValueOnce(new Error('offline'));
	expect(await prefs.enableSync('animation', false)).toEqual({ enabled: false });
	expect(prefs.s.animation).toBe(true);
	expect(prefs.isSyncEnabled('animation')).toBe(false);
	expect(await prefs.enableSync('animation', false)).toEqual({ enabled: true });
	expect(prefs.s.animation).toBe(false);
	expect(prefs.isSyncEnabled('animation')).toBe(true);
});

test('starting sync does not overwrite edits or write back an unchanged cloud copy', async () => {
	const io = provider();
	io.cloudGetBulk.mockResolvedValue({});
	const prefs = new PreferencesManager(io, { id: 'alice' });
	await prefs.cloudReady;
	prefs.disableSync('animation');
	io.cloudGet.mockResolvedValueOnce(null).mockResolvedValue({ value: false });
	const pending = prefs.enableSync('animation');
	prefs.commit('animation', false);
	expect(await pending).toEqual({ enabled: false });
	expect(prefs.s.animation).toBe(false);
	expect(await prefs.enableSync('animation')).toEqual({ enabled: true });
	expect(io.cloudSet).not.toHaveBeenCalled();
});

test('open settings reflect changes to sync flags from another tab without writing back', async () => {
	const io = provider();
	io.cloudGetBulk.mockResolvedValue({});
	const profile: NonNullable<ReturnType<StorageProvider['load']>> = io.load();
	const prefs = new PreferencesManager({ ...io, load: () => structuredClone(profile) }, { id: 'alice' });
	await prefs.cloudReady;
	const enabled = computed(() => prefs.isSyncEnabled('animation'));
	expect(enabled.value).toBe(true);
	io.save.mockClear();
	for (const sync of [false, true]) {
		profile.preferences.animation = [[{}, true, sync ? { sync: true } : {}]];
		prefs.reloadProfile();
		expect(enabled.value).toBe(sync);
	}
	expect(io.cloudSet).not.toHaveBeenCalled();
	expect(io.save).not.toHaveBeenCalled();
});

test('failed writes pause only that setting across reloads and keep the local edit', async () => {
	const io = provider();
	io.cloudGetBulk.mockResolvedValueOnce({}).mockResolvedValue({ animation: true });
	io.cloudSet.mockRejectedValueOnce(new Error('offline'));
	const prefs = new PreferencesManager(io, { id: 'alice' });
	await prefs.cloudReady;
	prefs.commit('animation', false);
	await vi.waitFor(() => expect(prefs.isSyncEnabled('animation')).toBe(false));
	const snapshot = structuredClone(prefs.profile);
	const reloaded = new PreferencesManager({ ...io, load: () => snapshot }, { id: 'alice' });
	await reloaded.cloudReady;
	expect(reloaded.s.animation).toBe(false);
	expect(reloaded.isSyncEnabled('animatedMfm')).toBe(true);
});

test('renaming and applying a cloud edit notify the other open settings tabs', async () => {
	const io = provider();
	io.cloudGetBulk.mockResolvedValue({ animation: false });
	const prefs = new PreferencesManager(io, { id: 'alice' });
	const notify = vi.fn();
	prefs.on('optionsChanged', notify);
	const name = computed(() => prefs.profileName);
	expect(name.value).toBe('test');
	await prefs.cloudReady;
	expect(notify).toHaveBeenCalledOnce();
	prefs.renameProfile('mobile');
	expect(name.value).toBe('mobile');
	expect(notify).toHaveBeenCalledTimes(2);
});

test.each([true, false])('a second tab cannot roll back an in-flight local edit (success=%s)', async success => {
	const io = provider();
	let snapshot: ReturnType<StorageProvider['load']> = io.load();
	const shared = { ...io, load: () => structuredClone(snapshot) };
	io.save.mockImplementation(({ profile }) => { snapshot = structuredClone(profile); });
	io.cloudGetBulk.mockResolvedValueOnce({}).mockResolvedValue({ animation: true, animatedMfm: false });
	let finish!: () => void;
	io.cloudSet.mockImplementation(() => new Promise<void>((resolve, reject) => {
		finish = () => success ? resolve() : reject(new Error('offline'));
	}));
	const writer = new PreferencesManager(shared, { id: 'alice' });
	await writer.cloudReady;
	writer.commit('animation', false);
	const reader = new PreferencesManager(shared, { id: 'alice' });
	await reader.cloudReady;
	expect(reader.s.animation).toBe(false);
	expect(reader.s.animatedMfm).toBe(false);
	writer.reloadProfile();
	finish();
	await vi.waitFor(() => expect(writer.getMatchedRecordOf('animation')[2].pendingSync).toBeUndefined());
	reader.reloadProfile();
	expect(reader.s.animation).toBe(false);
	expect(reader.isSyncEnabled('animation')).toBe(success);
	expect(reader.isSyncEnabled('animatedMfm')).toBe(true);
});

test('interrupted sync pauses only the abandoned record without overwriting the edit', async () => {
	const io = provider();
	const snapshot: NonNullable<ReturnType<StorageProvider['load']>> = io.load();
	snapshot.preferences.animation = [[{}, false, { sync: true, pendingSync: { id: 'closed', started: Date.now() - 65_000 } }]];
	io.cloudGetBulk.mockResolvedValue({ animation: true, animatedMfm: false });
	const prefs = new PreferencesManager({ ...io, load: () => snapshot }, { id: 'alice' });
	await prefs.cloudReady;
	expect(prefs.s.animation).toBe(false);
	expect(prefs.isSyncEnabled('animation')).toBe(false);
	expect(prefs.s.animatedMfm).toBe(false);
	expect(prefs.isSyncEnabled('animatedMfm')).toBe(true);
});
