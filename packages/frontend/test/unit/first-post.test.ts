/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { url } from '@@/js/config.js';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/vue';
import { nextTick } from 'vue';
import type { entities } from 'misskey-js';
import type { PostFormProps } from '@/types/post-form.js';
import MkPostForm from '@/components/MkPostForm.vue';
import { starterDiscussionPost } from '@/utility/discussion-post.js';
import { readDrafts } from '@/utility/community-drafts.js';
import { miLocalStorage } from '@/local-storage.js';
import { i18n } from '@/i18n.js';

const { user, create, emit, alert, confirm, toast, increment } = vi.hoisted(() => ({
	user: { id: 'me', token: 'local', username: 'test', createdAt: new Date().toISOString(), policies: {} },
	create: vi.fn(), emit: vi.fn(), alert: vi.fn(), confirm: vi.fn(), toast: vi.fn(), increment: vi.fn(),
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
const popup = vi.hoisted(() => vi.fn());
vi.mock('@/os.js', () => ({ alert, confirm, toast, popup, popupMenu: vi.fn() }));
vi.mock('@/events.js', () => ({ globalEvents: { emit } }));
vi.mock('@/instance.js', () => ({ instance: { maxNoteTextLength: 3000, federation: 'none' } }));
vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: (endpoint: string, ...args: unknown[]) => endpoint === 'notes/create' ? create(...args) : Promise.resolve([]),
}));
vi.mock('@/utility/achievements.js', () => ({ claimAchievement: vi.fn() }));
vi.mock('@/utility/autocomplete.js', () => ({ Autocomplete: class { detach() {} dismiss() {} } }));
vi.mock('@/components/MkNoteSimple.vue', () => ({ default: { template: '<div/>' } }));

async function typePost(editor: HTMLElement, text: string) {
	editor.textContent = text;
	await fireEvent.input(editor);
}

const initial = starterDiscussionPost('星海旅人_ep6', user.id);

async function openForm(props: PostFormProps = initial) {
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
	if (!(view.container instanceof HTMLElement)) throw new Error('Missing form container');
	const form = within(view.container);
	return { ...view, form, editor: form.getByTestId('post-form-text'), send: form.getByTestId('post-form-submit') as HTMLButtonElement };
}

afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.clearAllMocks();
	vi.restoreAllMocks();
});

test.each([
	['cw', 'input[required]'],
	['hashtags', 'input[list]'],
	['essayTitle', 'input:not([required], [list])'],
] as const)('keeps %s candidate keys out of submit, focus and modal shortcuts', async (field, selector) => {
	const view = await openForm({
		...initial,
		workEssay: field === 'essayTitle' ? { title: '星海旅人', footer: '#长评', onPublished: vi.fn() } : undefined,
	});
	await typePost(view.editor, '想聊聊最后一幕');
	if (field === 'hashtags') await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.topic }));
	const input = view.container.querySelector<HTMLInputElement>(selector)!;
	input.focus();
	expect(view.send.disabled).toBe(false);
	const modalKey = vi.fn();
	view.container.addEventListener('keydown', modalKey);
	await fireEvent.compositionStart(input);
	expect(view.send.disabled).toBe(true);
	await fireEvent.click(view.send);
	await fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
	await fireEvent.keyDown(input, { key: 'Escape' });
	input.value = '新世界';
	await fireEvent.compositionEnd(input, { data: '新世界' });
	await fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
	await fireEvent.keyDown(input, { key: 'Escape' });
	expect(modalKey).not.toHaveBeenCalled();
	expect(view.emitted('esc')).toBeUndefined();
	expect(window.document.activeElement).toBe(input);
	expect(create).not.toHaveBeenCalled();
	expect(view.send.disabled).toBe(false);
	expect(readDrafts()[initial.localDraftKey].data[field]).toBe('新世界');
	await fireEvent.keyUp(input, { key: 'Enter' });
	await fireEvent.keyDown(input, { key: 'Escape' });
	expect(modalKey).toHaveBeenCalledOnce();
});

test('keeps a reply on device while offline and only accepts one send after reconnect', async () => {
	const reply = { id: 'topic', userId: 'other', user: { host: null }, visibility: 'public' } as entities.Note;
	const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
	const view = await openForm({ reply });
	await typePost(view.editor, '这段配乐太棒了');
	await fireEvent.keyDown(view.editor, { key: 'Enter', ctrlKey: true });
	expect(view.send.disabled).toBe(true);
	expect(create).not.toHaveBeenCalled();
	expect(readDrafts()['reply:topic:me'].data.text).toBe('这段配乐太棒了');
	view.unmount();
	const reopened = await openForm({ reply });
	await waitFor(() => expect(reopened.editor.textContent).toBe('这段配乐太棒了'));
	online.mockReturnValue(true);
	window.dispatchEvent(new Event('online'));
	await nextTick();
	expect(reopened.send.disabled).toBe(false);
	expect(create).not.toHaveBeenCalled();
	const pending = Promise.withResolvers<unknown>();
	create.mockReturnValueOnce(pending.promise);
	await fireEvent.keyDown(reopened.editor, { key: 'Enter', ctrlKey: true });
	await fireEvent.keyDown(reopened.editor, { key: 'Enter', ctrlKey: true, repeat: true });
	await fireEvent.click(reopened.send);
	expect(create).toHaveBeenCalledOnce();
	expect(create.mock.calls[0][0]).toMatchObject({ replyId: 'topic', text: '这段配乐太棒了' });
	pending.resolve({ createdNote: { id: 'response', userId: user.id, replyId: reply.id } });
	await waitFor(() => expect(readDrafts()['reply:topic:me']).toBeUndefined());
});

test('a receipt for another conversation cannot consume a reply draft or enable immediate resending', async () => {
	const reply = { id: 'topic', userId: 'other', user: { host: null }, visibility: 'public' } as entities.Note;
	const view = await openForm({ reply });
	await typePost(view.editor, '这段配乐太棒了');
	create.mockResolvedValueOnce({ createdNote: { id: 'response', userId: user.id, replyId: 'different' } });
	await fireEvent.click(view.send);
	expect((await view.findByRole('alert')).textContent).toContain(i18n.ts._communityContent.replyUnknown);
	expect(readDrafts()['reply:topic:me'].data).toMatchObject({ text: '这段配乐太棒了', publishUnknown: true });
	expect(view.send.disabled).toBe(true);
	expect(emit).not.toHaveBeenCalled();
});

test('restoring a reply without its target does not turn it into a standalone post', async () => {
	const reply = { id: 'topic', userId: 'other', user: { host: null }, visibility: 'public' } as entities.Note;
	const view = await openForm({ reply });
	await typePost(view.editor, '只想在原帖里回复');
	view.unmount();
	const reopened = await openForm({ localDraftKey: 'reply:topic:me' });
	expect(await reopened.findByText(i18n.ts._community.draftUnavailable)).toBeTruthy();
	expect(reopened.send.disabled).toBe(true);
	expect(reopened.editor.textContent).toBe('');
	expect(readDrafts()['reply:topic:me'].data.text).toBe('只想在原帖里回复');
});

test.each(['pending', 'uncertain', 'published', 'replaced'])('a second editor cannot send the same %s draft or create a duplicate by clicking publish', async state => {
	const first = await openForm();
	await typePost(first.editor, '今晚更新了');
	const second = await openForm();
	await waitFor(() => expect(second.editor.textContent).toBe('今晚更新了'));
	const sent = Promise.withResolvers<unknown>();
	create.mockReturnValue(sent.promise);
	await fireEvent.click(first.send);
	await waitFor(() => expect(create).toHaveBeenCalledOnce());
	if (state === 'published' || state === 'replaced') {
		sent.resolve({ createdNote: { id: 'ok', userId: user.id } });
		await waitFor(() => expect(readDrafts()[initial.localDraftKey]).toBeUndefined());
		if (state === 'replaced') {
			const next = await openForm();
			await typePost(next.editor, '下一集何时播出');
			expect(readDrafts()[initial.localDraftKey].data.text).toBe('下一集何时播出');
		}
	} else if (state === 'uncertain') {
		sent.reject(new TypeError('offline'));
		await first.form.findByRole('alert');
	}
	const snapshot = readDrafts();
	await fireEvent.click(second.send);
	expect(create).toHaveBeenCalledOnce();
	expect((await second.form.findByRole('alert')).textContent).toContain(i18n.ts._community.publishUnknown);
	expect(readDrafts()).toEqual(snapshot);
	expect(second.send.disabled).toBe(true);
	if (state === 'pending') {
		sent.resolve({ createdNote: { id: 'ok', userId: user.id } });
		await waitFor(() => expect(readDrafts()[initial.localDraftKey]).toBeUndefined());
	}
	create.mockReset();
});

test.each(['pending', 'published'])('another tab cannot resend a %s cloud draft without a local copy', async state => {
	const initialDraft = {
		id: 'cloud1', userId: user.id, revision: 3, text: '这一段好喜欢', visibility: 'public',
		fileIds: [], files: [], localOnly: false, scheduledAt: null,
	} as unknown as entities.NoteDraft;
	const first = await openForm({ initialDraft });
	const second = await openForm({ initialDraft });
	await waitFor(() => expect(second.send.disabled).toBe(false));
	expect(readDrafts()).toEqual({});
	const sent = Promise.withResolvers<unknown>();
	create.mockReturnValueOnce(sent.promise);
	await fireEvent.click(first.send);
	await waitFor(() => expect(create).toHaveBeenCalledOnce());

	async function complete() {
		sent.resolve({ createdNote: { id: 'ok', userId: user.id } });
		await waitFor(() => expect(readDrafts()).toEqual({}));
	}

	if (state === 'published') {
		await complete();
		// A published revision may have been cleaned up before the other tab regains focus.
		window.dispatchEvent(new StorageEvent('storage', { key: 'publishedDraft:me:cloud1:2', newValue: '1' }));
		await nextTick();
		expect(second.send.disabled).toBe(false);
		window.dispatchEvent(new StorageEvent('storage', { key: 'publishedDraft:me:cloud1:3', newValue: '1' }));
		await nextTick();
		expect(second.send.disabled).toBe(true);
	}
	await fireEvent.click(second.send);
	expect(create).toHaveBeenCalledOnce();
	expect((await second.form.findByRole('alert')).textContent).toContain(i18n.ts._community.publishUnknown);
	if (state === 'pending') await complete();
});

test('a failed write while unlocking an uncertain post keeps the warning and allows a later check', async () => {
	const view = await openForm();
	await typePost(view.editor, '今晚更新了');
	create.mockRejectedValueOnce(new TypeError('offline'));
	await fireEvent.click(view.send);
	const unlock = await view.findByRole('button', { name: i18n.ts._communityContent.unlockSend });
	await waitFor(() => expect(view.send.getAttribute('aria-busy')).toBe('false'));
	confirm.mockResolvedValueOnce({ canceled: false });
	vi.spyOn(miLocalStorage, 'setItemAsJson').mockImplementationOnce(() => {
		throw new Error('quota');
	});
	await fireEvent.click(unlock);
	await waitFor(() => expect(view.container.textContent).toContain(i18n.ts._communityContent.failed));
	await nextTick();
	expect(view.send.disabled).toBe(true);
	expect(readDrafts()[initial.localDraftKey].data.publishUnknown).toBe(true);
	confirm.mockResolvedValueOnce({ canceled: false });
	await fireEvent.click(unlock);
	await waitFor(() => expect(view.send.disabled).toBe(false));
	expect(create).toHaveBeenCalledOnce();
});

test('a network interruption requires one explicit check before a manual retry', async () => {
	const view = await openForm();
	await typePost(view.editor, '有点意外');
	create.mockRejectedValueOnce(new TypeError('disconnected'));
	await fireEvent.click(view.send);
	const unlock = await view.findByRole('button', { name: i18n.ts._communityContent.unlockSend });
	const check = Promise.withResolvers<{ canceled: boolean }>();
	confirm.mockReturnValueOnce(check.promise);
	await fireEvent.click(unlock);
	await fireEvent.click(unlock);
	expect(confirm).toHaveBeenCalledOnce();
	expect(view.send.disabled).toBe(true);
	check.resolve({ canceled: true });
	await waitFor(() => expect(unlock.hasAttribute('disabled')).toBe(false));
	expect(readDrafts()[initial.localDraftKey].data.publishUnknown).toBe(true);
	confirm.mockResolvedValueOnce({ canceled: false });
	await fireEvent.click(unlock);
	await waitFor(() => expect(view.send.disabled).toBe(false));
	expect(readDrafts()[initial.localDraftKey].data.publishUnknown).toBe(false);
	expect(create).toHaveBeenCalledOnce();
	create.mockResolvedValueOnce({ createdNote: { id: 'retry', userId: user.id, visibility: 'public' } });
	await fireEvent.click(view.send);
	await waitFor(() => expect(readDrafts()[initial.localDraftKey]).toBeUndefined());
	expect(create).toHaveBeenCalledTimes(2);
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

test.each([null, 'original-channel'])('commenting first preserves the first-post confirmation (inherited channel %s)', async channelId => {
	const reply = { id: 'topic', channelId, userId: 'other', user: { host: null }, visibility: 'public' } as entities.Note;
	const { editor, send } = await openForm({ reply });
	const createdNote = { id: 'comment', userId: user.id, replyId: reply.id, channelId, visibility: 'public' };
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

test('keeps invalid topics editable and turns pasted work titles into one tag per work', async () => {
	const view = await openForm({});
	await typePost(view.editor, '看完了 #动漫');
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.topic }));
	const input = view.container.querySelector<HTMLInputElement>('input[list]')!;
	await fireEvent.input(input, { target: { value: '迷宫饭 #!!!' } });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.done }));
	expect(input.getAttribute('aria-invalid')).toBe('true');
	expect(view.send.disabled).toBe(true);
	expect(view.getByText(i18n.ts._communityContent.invalidTopic)).toBeTruthy();
	await fireEvent.input(input, { target: { value: '《迷宫饭》 ＃动漫＃ 《夏目友人帐 第七季》' } });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.done }));
	expect(input.value).toBe('#迷宫饭 #夏目友人帐第七季');
	expect(view.send.disabled).toBe(false);
});

test('topic confirmation consumes Enter before focus goes back to the post body', async () => {
	const view = await openForm({});
	await typePost(view.editor, '正文');
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.topic }));
	const input = view.container.querySelector<HTMLInputElement>('input[list]')!;
	await fireEvent.input(input, { target: { value: '《迷宫饭》' } });
	const enter = () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
	await fireEvent.compositionStart(input);
	const composing = enter();
	await fireEvent(input, composing);
	expect(composing.defaultPrevented).toBe(false);
	expect(document.activeElement).toBe(input);
	await fireEvent.compositionEnd(input);
	await new Promise(resolve => window.setTimeout(resolve, 0));
	const confirm = enter();
	await fireEvent(input, confirm);
	expect(confirm.defaultPrevented).toBe(true);
	expect(input.value).toBe('#迷宫饭');
	expect(view.editor.textContent).toContain('正文');
});

test('topic editing can be closed from the toolbar, with deduplicated removable chips', async () => {
	const view = await openForm({});
	await typePost(view.editor, '漫展返图 #摄影');
	const toggle = view.getByRole('button', { name: i18n.ts._community.topic });
	await fireEvent.click(toggle);
	const input = view.container.querySelector<HTMLInputElement>('input[list]')!;
	await fireEvent.input(input, { target: { value: '＃摄影＃，动画、动漫 动漫' } });
	await fireEvent.click(toggle);
	expect(toggle.getAttribute('aria-expanded')).toBe('false');
	expect(input.value).toBe('#动画 #动漫');
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.remove + ' #动画' }));
	await fireEvent.click(toggle);
	expect(input.value).toBe('#动漫');
	await fireEvent.input(input, { target: { value: '摄影' } });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.done }));
	expect(input.value).toBe('');
	expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

test('work essays already link their subject and another season uses its own title and ID', async () => {
	const first = '00000000-1234-5678-9000-000000000001';
	const second = '00000000-1234-5678-9000-000000000002';
	const footer = '\n\n#酷评长评 #星海旅人\n' + url + '/works/' + first;
	const view = await openForm({ workEssay: { title: '星海旅人', footer, onPublished: vi.fn() } });
	await typePost(view.editor, '聊聊两季的配乐');
	popup.mockReturnValueOnce({ dispose: vi.fn() });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityLayout.workTool }));
	const [, options, events] = popup.mock.calls[0];
	expect(options.linkedIds).toEqual([first]);
	await events.selected({ id: first, title: '星海旅人', tag: '星海旅人' });
	await events.selected({ id: second, title: '星海旅人', tag: '星海旅人2', mediaInfo: '季：2' });
	const body = readDrafts()['note:me'].data.text;
	expect(body).toContain('[星海旅人 · ' + i18n.tsx._kuping.mediaSeasonNumber({ n: 2 }) + '](' + url + '/works/' + second + ')');
	expect(body.split(first)).toHaveLength(2);
});
