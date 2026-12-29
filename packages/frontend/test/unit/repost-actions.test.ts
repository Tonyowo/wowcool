/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { ref } from 'vue';
import { note } from '../../.storybook/fakes.js';
import { getDeleteNoteMenu, getRenoteMenu, getNoteMenu } from '@/utility/get-note-menu.js';
import { i18n } from '@/i18n.js';
import type { MenuItem } from '@/types/menu.js';

const mocks = vi.hoisted(() => ({
	api: vi.fn(), apiWithDialog: vi.fn(), alert: vi.fn(), post: vi.fn(), toast: vi.fn(), confirm: vi.fn(), emit: vi.fn(),
}));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/os.js', () => mocks);
vi.mock('@/events.js', () => ({ globalEvents: { emit: mocks.emit } }));
vi.mock('@/i.js', () => ({ $i: { id: 'me', policies: { canUseTranslator: true } } }));
vi.mock('@/instance.js', () => ({ instance: { translatorAvailable: true } }));
vi.mock('@/plugin.js', () => ({ getPluginHandlers: () => [] }));

afterEach(() => {
	vi.resetAllMocks();
	vi.unstubAllGlobals();
});

const target = { ...note(), renoteId: null, channel: undefined, visibility: 'home' as const, localOnly: true };
const createdNote = { ...note('repost'), userId: 'me', text: null, renoteId: target.id, renote: target };

function run(item: MenuItem) {
	if (!('action' in item) || item.type != null) throw new Error('Missing repost action');
	return item.action({} as PointerEvent);
}

function action(index: number) {
	return run(getRenoteMenu({ note: target, renoteButton: undefined }).menu[index]);
}

test('reposts share a lock across menus and allow retry after rejection without blocking quotes', async () => {
	mocks.api.mockRejectedValueOnce({ code: 'RATE_LIMIT_EXCEEDED' }).mockResolvedValueOnce({ createdNote });
	const dialog = Promise.withResolvers<void>();
	mocks.post.mockReturnValueOnce(dialog.promise);
	const first = action(0);
	action(0);
	const quote = action(1);
	action(1);
	expect(mocks.api).toHaveBeenCalledTimes(1);
	expect(mocks.post).toHaveBeenCalledExactlyOnceWith({ renote: target }, undefined);
	dialog.resolve();
	await Promise.all([first, quote]);
	expect(mocks.alert).toHaveBeenCalledOnce();
	expect(mocks.toast).not.toHaveBeenCalled();
	await action(0);
	expect(mocks.api).toHaveBeenCalledTimes(2);
	expect(mocks.api).toHaveBeenLastCalledWith('notes/create', expect.objectContaining({ renoteId: target.id, visibility: 'home', localOnly: true }));
	expect(mocks.toast).toHaveBeenCalledOnce();
	expect(mocks.emit).toHaveBeenCalledWith('notePosted', createdNote);
});

test.each([new TypeError('lost'), undefined, { createdNote: target }])('an unconfirmed repost requires an explicit retry after %s', async result => {
	if (result instanceof Error) mocks.api.mockRejectedValueOnce(result);
	else mocks.api.mockResolvedValueOnce(result);
	await action(0);
	expect(mocks.alert).toHaveBeenCalledWith({ type: 'error', text: i18n.ts._community.publishUnknown });
	expect(mocks.toast).not.toHaveBeenCalled();
	expect(mocks.emit).not.toHaveBeenCalled();
	mocks.confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false });
	await action(0);
	expect(mocks.api).toHaveBeenCalledOnce();
	mocks.api.mockResolvedValueOnce({ createdNote });
	await Promise.all([action(0), action(0)]);
	expect(mocks.confirm).toHaveBeenCalledTimes(2);
	expect(mocks.api).toHaveBeenCalledTimes(2);
	expect(mocks.toast).toHaveBeenCalledOnce();
});

test('offline direct reposts stay local and quotes can still be drafted', async () => {
	vi.stubGlobal('navigator', { onLine: false });
	await action(0);
	expect(mocks.toast).toHaveBeenCalledWith(i18n.ts._communityRecovery.offline);
	expect(mocks.api).not.toHaveBeenCalled();
	await action(1);
	expect(mocks.post).toHaveBeenCalledOnce();
});

test('unrepost confirms once, keeps the card on failure and deletes only the wrapper on success', async () => {
	const remove = () => run(getDeleteNoteMenu(createdNote));
	mocks.confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValue({ canceled: false });
	await Promise.all([remove(), remove()]);
	expect(mocks.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ okText: i18n.ts.unrenote, cancelText: i18n.ts.goBack, danger: true }));
	expect(mocks.apiWithDialog).not.toHaveBeenCalled();
	mocks.apiWithDialog.mockRejectedValueOnce(new Error('offline'));
	await remove();
	expect(mocks.emit).not.toHaveBeenCalled();
	await Promise.all([remove(), remove()]);
	expect(mocks.apiWithDialog).toHaveBeenCalledTimes(2);
	expect(mocks.apiWithDialog).toHaveBeenLastCalledWith('notes/delete', { noteId: 'repost' });
	expect(mocks.emit).toHaveBeenCalledExactlyOnceWith('noteDeleted', 'repost');
});

test('a comment menu cannot guess save or mute actions from an incomplete state', async () => {
	mocks.api.mockResolvedValueOnce({});
	const items = await Promise.all(getNoteMenu({
		note: { ...target, userId: 'me', replyId: 'post' }, footer: { compact: true },
		translation: ref(null), translating: ref(false),
	}));
	expect(items).toContainEqual({ type: 'label', text: i18n.ts._communityContent.favoriteUnknown });
	expect(items).toContainEqual({ type: 'label', text: i18n.ts._communityContent.syncFailed });
	expect(mocks.api).toHaveBeenCalledOnce();
});

test('translation has one entry until completion and can be retried after failure', async () => {
	const props = { note: target, footer: { compact: false }, translation: ref(null), translating: ref(false) };
	const failure = Promise.withResolvers<unknown>();
	mocks.api.mockImplementation(async endpoint => endpoint === 'notes/state'
		? { isFavorited: false, isMutedThread: false } : failure.promise);
	const item = () => getNoteMenu(props).find(entry => 'text' in entry && entry.text === i18n.ts.translate);
	const translate = run(item()!);
	expect(props.translating.value).toBe(true);
	expect(item()).toBeUndefined();
	failure.reject(new TypeError('network'));
	await translate;
	expect(props.translating.value).toBe(false);
	expect(mocks.toast).toHaveBeenCalledOnce();
	expect(item()).toBeDefined();
	mocks.api.mockResolvedValue({ text: 'test', sourceLang: 'en', isFavorited: false, isMutedThread: false });
	await run(item()!);
	expect(item()).toBeUndefined();
});
