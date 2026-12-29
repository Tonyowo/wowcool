/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { canResumeSetup, completeSetup, hasPendingSetup, retrySetup, saveSetupStep } from '@/utility/setup-progress.js';

const { save, state } = vi.hoisted(() => ({ save: vi.fn(), state: { accountSetupWizard: 0 } }));
vi.mock('@/store.js', () => ({ store: { set: save, s: state } }));
vi.mock('@/i.js', () => ({ $i: { id: 'a' } }));

afterEach(() => {
	save.mockReset();
	state.accountSetupWizard = 0;
	localStorage.clear();
	vi.restoreAllMocks();
});

test('dismissing quickly persists once, even if online fires during save', async () => {
	save.mockResolvedValue(undefined);
	const first = completeSetup('a');
	expect(hasPendingSetup('a')).toBe(true);
	expect(retrySetup('a')).toBe(true);
	expect(save).toHaveBeenCalledTimes(1);
	expect(save).toHaveBeenCalledWith('accountSetupWizard', -1);
	await first;
	expect(retrySetup('a')).toBe(false);
});

test('reconnect retries only the failed owner and clears its marker on success', async () => {
	save.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
	await expect(completeSetup('a')).rejects.toThrow('offline');
	expect(retrySetup('b')).toBe(false);
	await completeSetup('b');
	expect(save).toHaveBeenCalledTimes(1);
	expect(retrySetup('a')).toBe(true);
	await vi.waitFor(() => expect(hasPendingSetup('a')).toBe(false));
	expect(save).toHaveBeenCalledTimes(2);
});

test('a browser without local storage can still finish setup', async () => {
	vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('private mode'); });
	save.mockResolvedValue(undefined);
	await completeSetup('a');
	expect(save).toHaveBeenCalledTimes(1);
});

test('a stale tab cannot reopen setup or overwrite a completed account while editing a profile', async () => {
	save.mockResolvedValue(undefined);
	state.accountSetupWizard = 1;
	const finishing = completeSetup('a');
	expect(canResumeSetup('a')).toBe(false);
	await saveSetupStep('a', 3);
	await finishing;
	expect(hasPendingSetup('a')).toBe(false);
	expect(canResumeSetup('a')).toBe(false);
	await saveSetupStep('a', 0);
	expect(save.mock.calls).toEqual([['accountSetupWizard', -1]]);
	expect(state.accountSetupWizard).toBe(1);
});

test('a slow step landing after another tab completed restores the terminal value', async () => {
	const slow = Promise.withResolvers<void>();
	save.mockReturnValueOnce(slow.promise).mockResolvedValue(undefined);
	const step = saveSetupStep('a', 3);
	await completeSetup('a');
	slow.resolve();
	await step;
	expect(save.mock.calls).toEqual([['accountSetupWizard', 3], ['accountSetupWizard', -1], ['accountSetupWizard', -1]]);
	expect(retrySetup('a')).toBe(false);
});

test('a failed repair stays resumable only as a completion retry', async () => {
	const slow = Promise.withResolvers<void>();
	save.mockReturnValueOnce(slow.promise).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
	const step = saveSetupStep('a', 1);
	localStorage.setItem('setupCompleted:a', '1');
	slow.resolve();
	await expect(step).rejects.toThrow('offline');
	expect(canResumeSetup('a')).toBe(false);
	expect(retrySetup('a')).toBe(true);
	await vi.waitFor(() => expect(hasPendingSetup('a')).toBe(false));
	expect(save.mock.calls).toEqual([['accountSetupWizard', 1], ['accountSetupWizard', -1], ['accountSetupWizard', -1]]);
});

test('other accounts do not block saved legacy steps and the server completion wins without local storage', async () => {
	localStorage.setItem('setupCompleted:b', '1');
	state.accountSetupWizard = 2;
	expect(canResumeSetup('a')).toBe(true);
	await saveSetupStep('a', 3);
	expect(save.mock.calls).toEqual([['accountSetupWizard', 3]]);
	state.accountSetupWizard = -1;
	expect(canResumeSetup('a')).toBe(false);
	await saveSetupStep('a', 1);
	expect(save).toHaveBeenCalledTimes(1);
});

test('a same-tab dismissal already queues the final write behind the current step', async () => {
	const slow = Promise.withResolvers<void>();
	save.mockReturnValueOnce(slow.promise).mockResolvedValue(undefined);
	const step = saveSetupStep('a', 1);
	state.accountSetupWizard = -1;
	const finishing = completeSetup('a');
	slow.resolve();
	await Promise.all([step, finishing]);
	expect(save.mock.calls).toEqual([['accountSetupWizard', 1], ['accountSetupWizard', -1]]);
});
