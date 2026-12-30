/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { applyAccountStreamUpdate, refreshCurrentAccount, updateCurrentAccount } from '@/accounts.js';

const { me, getSession, persist, alert } = vi.hoisted(() => ({
	me: { id: 'alice', token: 'local-session', makeNotesHiddenBefore: null, makeNotesFollowersOnlyBefore: null, requireSigninToViewContents: false, name: 'Alice', hideOnlineStatus: false },
	getSession: vi.fn(), persist: vi.fn(), alert: vi.fn(),
}));
vi.mock('@/i.js', () => ({ $i: me }));
vi.mock('@/local-storage.js', () => ({ miLocalStorage: { getItemAsJson: getSession, setItemAsJson: persist } }));
vi.mock('@/store.js', () => ({ store: { updateDevice: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('@/os.js', () => ({ alert }));
vi.mock('@/preferences.js', () => ({ prefer: {} }));
vi.mock('@/signout.js', () => ({}));
vi.mock('@/utility/unison-reload.js', () => ({}));
vi.mock('@/utility/show-suspended-dialog.js', () => ({}));
vi.mock('@/utility/note-return.js', () => ({}));

beforeEach(() => {
	Object.assign(me, { name: 'Alice', hideOnlineStatus: false, makeNotesHiddenBefore: null, makeNotesFollowersOnlyBefore: null, requireSigninToViewContents: false });
	getSession.mockReturnValue({ id: me.id, token: me.token });
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

test('a delayed account read merges unrelated fields and respects newer local and stream updates', async () => {
	const delayed = Promise.withResolvers<Response>();
	vi.spyOn(window, 'fetch').mockReturnValue(delayed.promise);
	const task = refreshCurrentAccount(true);
	updateCurrentAccount({ hideOnlineStatus: true });
	delayed.resolve(Response.json({ id: me.id, name: 'New name', hideOnlineStatus: false }));
	await task;
	expect(me).toMatchObject({ name: 'New name', hideOnlineStatus: true, token: 'local-session' });
});

test('a suspended page cannot persist a response after a session switch', async () => {
	vi.spyOn(window, 'fetch').mockResolvedValue(Response.json({ id: me.id, name: 'Obsolete' }));
	const task = refreshCurrentAccount(true);
	getSession.mockReturnValue(null);
	await task;
	expect(me.name).toBe('Alice');
	expect(persist).not.toHaveBeenCalled();
});

test('older responses cannot supersede the most recent refresh', async () => {
	const old = Promise.withResolvers<Response>();
	vi.spyOn(window, 'fetch').mockReturnValueOnce(old.promise).mockResolvedValueOnce(Response.json({ id: me.id, name: 'New' }));
	const pending = refreshCurrentAccount(true);
	await refreshCurrentAccount(true);
	old.resolve(Response.json({ id: me.id, name: 'Old' }));
	await pending;
	expect(me.name).toBe('New');
});

test('temporary background errors keep the local account without a modal', async () => {
	vi.spyOn(window, 'fetch').mockResolvedValue(Response.json({ error: { code: 'RATE_LIMIT_EXCEEDED' } }, { status: 429 }));
	await refreshCurrentAccount(true);
	expect(alert).not.toHaveBeenCalled();
	expect(me.name).toBe('Alice');
});

test('only a matching account snapshot clears omitted privacy rules, including during a pending refresh', async () => {
	const rules = { makeNotesHiddenBefore: 1700000000, makeNotesFollowersOnlyBefore: -3600, requireSigninToViewContents: true };
	Object.assign(me, rules);
	const read = Promise.withResolvers<Response>();
	vi.spyOn(window, 'fetch').mockReturnValue(read.promise);
	const task = refreshCurrentAccount(true);
	updateCurrentAccount({ hideOnlineStatus: true });
	type Snapshot = Parameters<typeof applyAccountStreamUpdate>[0];
	applyAccountStreamUpdate({ id: 'bob' } as Snapshot);
	expect(me).toMatchObject(rules);
	applyAccountStreamUpdate({ id: me.id, makeNotesFollowersOnlyBefore: -86400 } as Snapshot);
	read.resolve(Response.json({ id: me.id, ...rules }));
	await task;
	expect(me).toMatchObject({ id: 'alice', makeNotesHiddenBefore: null, makeNotesFollowersOnlyBefore: -86400, requireSigninToViewContents: false, hideOnlineStatus: true });
});
