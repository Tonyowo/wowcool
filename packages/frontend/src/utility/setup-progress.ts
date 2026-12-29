/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { miLocalStorage } from '@/local-storage.js';
import { $i } from '@/i.js';
import { store } from '@/store.js';

export function hasPendingSetup(owner: string) {
	try {
		return miLocalStorage.getItem(`setupPending:${owner}`) === '1';
	} catch {
		return false;
	}
}

// A second tab may still have a profile edit open. Let it keep the form, but
// don't let it reopen setup or replace a completed account's progress.
export function canResumeSetup(owner: string) {
	if ($i?.id !== owner || store.s.accountSetupWizard === -1 || hasPendingSetup(owner)) return false;
	try {
		return miLocalStorage.getItem(`setupCompleted:${owner}`) !== '1';
	} catch {
		return true;
	}
}

export async function saveSetupStep(owner: string, page: number) {
	if (!canResumeSetup(owner)) return;
	try {
		await store.set('accountSetupWizard', page);
	} finally {
		// A write already in flight can land after another tab's completion.
		// In this tab store.set(-1) updates store.s immediately and queues the
		// final write behind this one, so no repair is needed in that case.
		if (store.s.accountSetupWizard !== -1 && !canResumeSetup(owner)) await completeSetup(owner);
	}
}

// Remember dismissal before starting the request, including a reload mid-save.
const pending = new Map<string, Promise<void>>();

export function completeSetup(owner: string): Promise<void> {
	if ($i?.id !== owner) return Promise.resolve();
	const request = pending.get(owner);
	if (request) return request;
	const key = `setupPending:${owner}` as const;
	try {
		miLocalStorage.setItem(key, '1');
	} catch { /* The server can still persist progress in private browsing. */ }
	const save = store.set('accountSetupWizard', -1).then(() => {
		try {
			miLocalStorage.setItem(`setupCompleted:${owner}`, '1');
			miLocalStorage.removeItem(key);
		} catch { /* Already saved on the server. */ }
	}).finally(() => pending.delete(owner));
	pending.set(owner, save);
	return save;
}

export function retrySetup(owner: string): boolean {
	if (!hasPendingSetup(owner)) return false;
	void completeSetup(owner).catch(() => { /* Retry on reconnect or next load. */ });
	return true;
}
