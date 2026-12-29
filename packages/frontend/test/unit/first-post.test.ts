/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { nextTick } from 'vue';
import type { entities } from 'misskey-js';
import MkPostForm from '@/components/MkPostForm.vue';
import { starterDiscussionPost } from '@/utility/discussion-post.js';
import { readDrafts } from '@/utility/community-drafts.js';
import { i18n } from '@/i18n.js';

const { user, create, emit, alert, toast, increment } = vi.hoisted(() => ({
	user: { id: 'me', token: 'local', username: 'test', createdAt: new Date().toISOString(), policies: {} },
	create: vi.fn(), emit: vi.fn(), alert: vi.fn(), toast: vi.fn(), increment: vi.fn(),
}));

vi.mock('@/i.js', () => ({ $i: user, ensureSignin: () => user, notesCount: 0, incNotesCount: increment }));
vi.mock('@/accounts.js', () => ({
	accountList: () => [{ id: 'other' }],
	getAccounts: () => [{ id: 'other', token: 'other-token' }],
	getAccountMenu: ({ onChoose }: { onChoose: (account: { id: string }) => void }) => {
		onChoose({ id: 'other' });
		return [];
	},
}));
vi.mock('@/store.js', () => ({ store: { s: { reactionAcceptance: null } } }));
vi.mock('@/plugin.js', () => ({ getPluginHandlers: () => [] }));
vi.mock('@/router.js', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/os.js', () => ({ alert, toast, popupMenu: vi.fn() }));
vi.mock('@/events.js', () => ({ globalEvents: { emit } }));
vi.mock('@/instance.js', () => ({ instance: { maxNoteTextLength: 3000, federation: 'none' } }));
vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: (endpoint: string, ...args: unknown[]) => endpoint === 'notes/create' ? create(...args) : Promise.resolve([]),
}));
vi.mock('@/utility/achievements.js', () => ({ claimAchievement: vi.fn() }));
vi.mock('@/utility/autocomplete.js', () => ({ Autocomplete: class { detach() {} } }));
vi.mock('@/components/MkNoteSimple.vue', () => ({ default: { template: '<div/>' } }));

async function typePost(editor: HTMLElement, text: string) {
	editor.textContent = text;
	await fireEvent.input(editor);
}

const initial = starterDiscussionPost('星海旅人_ep6', user.id);

async function openForm(props: { reply: entities.Note } | typeof initial = initial) {
	localStorage.setItem('account', JSON.stringify(user));
	const view = render(MkPostForm, {
		props: { dialogMode: true, autofocus: false, freezeAfterPosted: true, initialVisibility: 'public', ...props },
		global: {
			stubs: { MkUserName: true, MkAcct: true, MkEllipsis: true },
			directives: { clickAnime: {}, tooltip: {} },
		},
	});
	await nextTick();
	await nextTick();
	return { ...view, editor: view.getByTestId('post-form-text'), send: view.getByTestId('post-form-submit') as HTMLButtonElement };
}

afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.clearAllMocks();
});

test('clearing the first discussion leaves no draft containing just the suggested topics and warning', async () => {
	const { editor, send } = await openForm();
	await typePost(editor, '想聊聊最后一幕');
	expect(readDrafts()[initial.localDraftKey]?.data.text).toBe('想聊聊最后一幕');
	await typePost(editor, '');
	expect(readDrafts()[initial.localDraftKey]).toBeUndefined();
	expect(send.disabled).toBe(true);
});

test('a rejected first post can be revised and retried once without losing the topic or showing a second dialog', async () => {
	const { editor, send, findByRole, queryByRole } = await openForm();
	create.mockRejectedValueOnce({ code: 'RATE_LIMIT_EXCEEDED', message: 'raw API error' });
	await typePost(editor, '想聊聊最后一幕');
	await fireEvent.click(send);
	expect((await findByRole('alert')).textContent).toContain(i18n.ts.cannotPerformTemporaryDescription);
	expect(alert).not.toHaveBeenCalled();
	expect(toast).not.toHaveBeenCalled();
	expect(readDrafts()[initial.localDraftKey].data).toMatchObject({ text: '想聊聊最后一幕', publishUnknown: false });
	expect(localStorage.getItem('weekHint:me:published')).toBeNull();
	await typePost(editor, '最后一幕 #星海旅人');
	expect(queryByRole('alert')).toBeNull();
	const result = Promise.withResolvers<unknown>();
	create.mockReturnValueOnce(result.promise);
	await fireEvent.click(send);
	await fireEvent.click(send);
	await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
	expect(create.mock.calls[1][0]).toMatchObject({ text: '最后一幕 #星海旅人 #星海旅人_ep6', cw: initial.initialCw });
	const createdNote = { id: 'first', userId: user.id, visibility: 'public' };
	result.resolve({ createdNote });
	await waitFor(() => expect(emit).toHaveBeenCalledWith('notePosted', createdNote, { inline: false }));
	expect(increment).toHaveBeenCalledOnce();
	expect(toast).toHaveBeenCalledOnce();
	expect(localStorage.getItem('weekHint:me:published')).toBe('1');
	expect(readDrafts()[initial.localDraftKey]).toBeUndefined();
});

test.each([
	['CONTAINS_PROHIBITED_WORDS', i18n.ts._communityLayout.postBlockedWords],
	['CONTAINS_TOO_MANY_MENTIONS', i18n.ts._communityLayout.postMentionLimit],
	['NO_SUCH_FILE', i18n.ts._communityLayout.postFilesUnavailable],
	['OTHER_VALIDATION_ERROR', i18n.ts._communityLayout.postRejected],
])('a rejected post displays a localized inline message for %s', async (code, localized) => {
	const { editor, send, findByRole } = await openForm();
	create.mockRejectedValueOnce({ code, message: 'raw error' });
	await typePost(editor, '需要检查的内容');
	await fireEvent.click(send);
	expect((await findByRole('alert')).textContent).toContain(localized);
	await waitFor(() => expect(send.disabled).toBe(false));
	expect(alert).not.toHaveBeenCalled();
});

test('inline first-post confirmation suppresses the fallback toast', async () => {
	const { editor, send } = await openForm();
	emit.mockImplementationOnce((_event, _note, receipt) => {
		receipt.inline = true;
	});
	create.mockResolvedValueOnce({ createdNote: { id: 'first', userId: user.id, visibility: 'public' } });
	await typePost(editor, '第一个帖子');
	await fireEvent.click(send);
	await waitFor(() => expect(increment).toHaveBeenCalledOnce());
	expect(toast).not.toHaveBeenCalled();
	expect(localStorage.getItem('weekHint:me:published')).toBe('1');
});

test('an unconfirmed response keeps the draft and prevents a second submission after reopening', async () => {
	const view = await openForm();
	create.mockResolvedValueOnce({ createdNote: { id: 'wrong', userId: 'other' } });
	await typePost(view.editor, '主角是谁');
	await fireEvent.click(view.send);
	await waitFor(() => expect(readDrafts()[initial.localDraftKey].data.publishUnknown).toBe(true));
	view.unmount();
	const reopened = await openForm();
	await waitFor(() => expect(reopened.editor.textContent).toBe('主角是谁'));
	expect(reopened.send.disabled).toBe(true);
	await fireEvent.click(reopened.send);
	expect(create).toHaveBeenCalledOnce();
	expect(increment).not.toHaveBeenCalled();
	expect(toast).not.toHaveBeenCalled();
	expect(localStorage.getItem('weekHint:me:published')).toBeNull();
});

test('commenting first does not show or consume the first-post confirmation', async () => {
	const reply = { id: 'topic', userId: 'other', user: { host: null }, visibility: 'public' } as entities.Note;
	const { editor, send } = await openForm({ reply });
	const createdNote = { id: 'comment', userId: user.id, replyId: reply.id, visibility: 'public' };
	create.mockResolvedValueOnce({ createdNote });
	await typePost(editor, '我也喜欢');
	await fireEvent.click(send);
	await waitFor(() => expect(emit).toHaveBeenCalledWith('notePosted', createdNote, undefined));
	expect(increment).toHaveBeenCalledOnce();
	expect(toast).not.toHaveBeenCalled();
	expect(localStorage.getItem('weekHint:me:published')).toBeNull();
});

test('posting as another signed-in account does not change the current account’s first-post state', async () => {
	const { editor, send, getByRole } = await openForm();
	await fireEvent.click(getByRole('button', { name: i18n.ts._communityLayout.switchAccount }));
	const createdNote = { id: 'other-note', userId: 'other', visibility: 'public' };
	create.mockResolvedValueOnce({ createdNote });
	await typePost(editor, '看完啦');
	await fireEvent.click(send);
	await waitFor(() => expect(emit).toHaveBeenCalledWith('notePosted', createdNote, undefined));
	expect(create.mock.calls[0][1]).toBe('other-token');
	expect(increment).not.toHaveBeenCalled();
	expect(toast).not.toHaveBeenCalled();
	expect(localStorage.getItem('weekHint:me:published')).toBeNull();
	expect(readDrafts()[initial.localDraftKey]).toBeUndefined();
});
