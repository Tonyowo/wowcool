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
