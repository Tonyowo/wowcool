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
const update = vi.hoisted(() => vi.fn());
const lookup = vi.hoisted(() => vi.fn());
const selectUser = vi.hoisted(() => vi.fn());
vi.mock('@/os.js', () => ({ alert, confirm, toast, popup, selectUser, popupMenu: vi.fn() }));
vi.mock('@/events.js', () => ({ globalEvents: { emit } }));
vi.mock('@/instance.js', () => ({ instance: { maxNoteTextLength: 3000, federation: 'none' } }));
vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: (endpoint: string, ...args: unknown[]) => {
		if (endpoint === 'notes/create') return create(...args);
		if (endpoint === 'notes/update') return update(...args);
		if (endpoint === 'users/show') return lookup(...args);
		return Promise.resolve([]);
	},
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

const bob = { id: 'b', username: 'bob', host: null } as entities.UserLite;
const specified: PostFormProps = { initialVisibility: 'specified', initialVisibleUsers: [bob] };

const original = { id: 'post', revision: 2, userId: user.id, visibility: 'public', text: '初稿' } as entities.Note;
const editing = { editNote: original, initialNote: original };

async function openEdit() {
	const view = await openForm(editing);
	await waitFor(() => expect(view.send.disabled).toBe(false));
	return view;
}

test('editing a post pastes a local URL as text rather than creating an immutable quote target', async () => {
	const view = await openEdit();
	const link = url + '/notes/source';
	await typePost(view.editor, '过程：');
	const paste = new Event('paste', { cancelable: true });
	Object.defineProperty(paste, 'clipboardData', { value: { items: [], getData: () => link } });
	await fireEvent(view.editor, paste);
	expect(confirm).not.toHaveBeenCalled();
	expect(readDrafts()['edit:post'].data).toMatchObject({ text: expect.stringContaining(link), quoteId: null });
});

test('edits only use the signed-in author even when a previous editor offered account switching', async () => {
	const view = await openEdit();
	expect(view.form.queryByRole('button', { name: i18n.ts._communityLayout.switchAccount })).toBeNull();
	expect(view.send.getAttribute('aria-label')).toBe(i18n.ts.save);
	await typePost(view.editor, '保留自己的修改');
	view.unmount();
	const drafts = readDrafts();
	drafts['edit:post'].data.confirmAuthor = true;
	miLocalStorage.setItemAsJson('drafts', drafts);
	const reopened = await openEdit();
	expect(reopened.editor.textContent).toBe('保留自己的修改');
	update.mockResolvedValueOnce({ updatedNote: { ...original, text: '保留自己的修改', revision: 3 } });
	await fireEvent.click(reopened.send);
	await waitFor(() => expect(update).toHaveBeenCalledOnce());
	expect(update.mock.calls[0][1]).toBeUndefined();
	await waitFor(() => expect(readDrafts()['edit:post']).toBeUndefined());
});

test('editing a post with a different signed-in author is blocked before draft restoration', async () => {
	const other = { ...original, userId: 'other' };
	const view = await openForm({ editNote: other, initialNote: other });
	expect(view.send.disabled).toBe(true);
	expect(view.editor.textContent).not.toContain(other.text);
	await fireEvent.click(view.send);
	expect(update).not.toHaveBeenCalled();
});

test('legacy edit drafts recover an invalid quote as a link without losing the new text', async () => {
	const view = await openEdit();
	await typePost(view.editor, '过程在这里');
	view.unmount();
	const drafts = readDrafts();
	drafts['edit:post'].data.quoteId = 'source';
	miLocalStorage.setItemAsJson('drafts', drafts);
	const reopened = await openForm(editing);
	const text = '过程在这里\n' + url + '/notes/source';
	await waitFor(() => expect(reopened.send.disabled).toBe(false));
	update.mockResolvedValueOnce({ updatedNote: { ...original, text, revision: 3 } });
	await fireEvent.click(reopened.send);
	await waitFor(() => expect(update).toHaveBeenCalledOnce());
	expect(update.mock.calls[0][0]).toMatchObject({ text, renoteId: undefined, expectedRevision: 2 });
	await waitFor(() => expect(readDrafts()['edit:post']).toBeUndefined());
});

test('a stale edit stays blocked while typing and can be recovered after checking the new revision', async () => {
	const view = await openEdit();
	await typePost(view.editor, '新版');
	update.mockRejectedValueOnce({ code: 'NOTE_VERSION_CONFLICT' });
	await fireEvent.click(view.send);
	await view.findByRole('alert');
	await typePost(view.editor, '保留版本');
	expect(view.form.getByRole('alert').textContent).toContain(i18n.ts._community.versionConflict);
	expect(view.form.getByRole('link', { name: i18n.ts._communityLayout.openPost }).getAttribute('href')).toBe('/notes/post');
	expect(view.send.disabled).toBe(true);
	await fireEvent.keyDown(view.editor, { key: 'Enter', ctrlKey: true });
	expect(update).toHaveBeenCalledOnce();
	expect(readDrafts()['edit:post'].data).toMatchObject({ text: '保留版本', editRevision: 2 });
	view.unmount();
	confirm.mockResolvedValueOnce({ canceled: false });
	const latest = { ...original, revision: 3, text: '另一窗口' };
	const next = await openForm({ editNote: latest, initialNote: latest });
	await waitFor(() => expect(next.editor.textContent).toBe('保留版本'));
	await waitFor(() => expect(next.send.disabled).toBe(false));
	update.mockResolvedValueOnce({ updatedNote: { ...latest, text: '保留版本', revision: 4 } });
	await fireEvent.click(next.send);
	await waitFor(() => expect(readDrafts()['edit:post']).toBeUndefined());
	expect(update.mock.calls[1][0]).toMatchObject({ expectedRevision: 3, text: '保留版本' });
});

test('an unconfirmed edit points to the edited post and keeps the draft locked', async () => {
	const view = await openEdit();
	await typePost(view.editor, '这一段还要核对');
	update.mockRejectedValueOnce(new TypeError('offline'));
	await fireEvent.click(view.send);
	const link = await view.findByRole('link', { name: i18n.ts._communityLayout.openPost });
	expect(link.getAttribute('href')).toBe('/notes/post');
	expect(view.send.disabled).toBe(true);
	expect(readDrafts()['edit:post'].data.publishUnknown).toBe(true);
});

test('switching away from a specified audience forgets old recipients, including in drafts', async () => {
	const view = await openForm(specified);
	await typePost(view.editor, '什么时候出门？');

	async function choose(audience: string) {
		popup.mockReturnValueOnce({ dispose: vi.fn() });
		await fireEvent.click(view.container.querySelector<HTMLButtonElement>('button[aria-label^="' + i18n.ts._community.audience + '"]')!);
		const [, , events] = popup.mock.calls.at(-1)!;
		events.changeVisibility(audience);
		events.closed();
		await nextTick();
		await nextTick();
	}

	await choose('public');
	expect(readDrafts()['note:me'].data.visibleUserIds).toBeUndefined();
	selectUser.mockResolvedValueOnce({ id: 'a', username: 'alice', host: null });
	await choose('specified');
	expect(readDrafts()['note:me'].data.visibleUserIds).toEqual(['a']);
	expect(view.form.queryByRole('button', { name: /@bob/ })).toBeNull();
});

test('a selected recipient covers differently cased mentions but not prefixes or another server', async () => {
	const view = await openForm(specified);
	await typePost(view.editor, '@BOB 一起去看展吗？');
	expect(view.form.queryByText(i18n.ts.notSpecifiedMentionWarning)).toBeNull();
	await typePost(view.editor, '@Bobby @bob@other.example @BOB@other.example');
	lookup.mockResolvedValueOnce({ id: 'c', username: 'bobby', host: null }).mockResolvedValueOnce({ ...bob, id: 'remote', host: 'other.example' });
	await fireEvent.click(view.form.getByRole('button', { name: i18n.ts.add }));
	await view.form.findByRole('button', { name: /@bob@other.example/ });
	expect(lookup).toHaveBeenCalledTimes(2);
	expect(view.form.getAllByRole('button', { name: /@/ })).toHaveLength(3);
});

test('a delayed add cannot send early or re-add a mention deleted from the body', async () => {
	const view = await openForm(specified);
	await typePost(view.editor, '@bob @alice 明天一起去吗？');
	const request = Promise.withResolvers<unknown>();
	lookup.mockReturnValueOnce(request.promise);
	await fireEvent.click(view.form.getByRole('button', { name: i18n.ts.add }));
	expect(view.send.disabled).toBe(true);
	await fireEvent.keyDown(view.editor, { key: 'Enter', ctrlKey: true });
	expect(create).not.toHaveBeenCalled();
	await typePost(view.editor, '@bob 明天一起去吗？');
	expect(lookup.mock.calls[0][2].aborted).toBe(true);
	request.resolve({ id: 'a', username: 'alice', host: null });
	await request.promise;
	await nextTick();
	expect(view.send.disabled).toBe(false);
	expect(view.form.queryByRole('button', { name: /@alice/ })).toBeNull();
});

test('a failed recipient lookup leaves the previous audience intact and can be retried', async () => {
	const view = await openForm(specified);
	await typePost(view.editor, '@alice @sora 周末去吗？');
	lookup.mockResolvedValueOnce({ id: 'a', username: 'alice', host: null }).mockRejectedValueOnce({ code: 'NO_SUCH_USER' });
	await fireEvent.click(view.form.getByRole('button', { name: i18n.ts.add }));
	await view.form.findByText(i18n.ts.noSuchUser);
	expect(view.form.queryByRole('button', { name: /@alice/ })).toBeNull();
	lookup.mockResolvedValueOnce({ id: 'a', username: 'alice', host: null }).mockResolvedValueOnce({ id: 's', username: 'sora', host: null });
	await fireEvent.click(view.form.getByRole('button', { name: i18n.ts.retry }));
	await view.form.findByRole('button', { name: /@alice/ });
	expect(view.form.getByRole('button', { name: /@sora/ })).toBeTruthy();
	expect(view.form.queryByText(i18n.ts.noSuchUser)).toBeNull();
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

test.each(['pending', 'uncertain', 'published'])('editing and undoing in a second tab keeps a %s reply locked across reloads', async state => {
	const reply = { id: 'topic', userId: 'other', user: { host: null }, visibility: 'public' } as entities.Note;
	const key = 'reply:topic:me';
	const text = '我也很喜欢这段配乐';
	const first = await openForm({ reply });
	await typePost(first.editor, text);
	const second = await openForm({ reply });
	await waitFor(() => expect(second.editor.textContent).toBe(text));
	const sent = Promise.withResolvers<unknown>();
	create.mockReturnValueOnce(sent.promise);
	await fireEvent.click(first.send);
	await waitFor(() => expect(create).toHaveBeenCalledOnce());
	const finish = async () => {
		sent.resolve({ createdNote: { id: 'ok', userId: user.id, replyId: reply.id } });
		await waitFor(() => expect(readDrafts()[key]).toBeUndefined());
	};
	if (state === 'published') {
		await finish();
	} else if (state === 'uncertain') {
		sent.reject(new TypeError('offline'));
		await first.form.findByRole('alert');
	}
	const originalDraft = readDrafts()[key];
	await typePost(second.editor, text + '！');
	await typePost(second.editor, text);
	expect(second.send.disabled).toBe(true);
	expect(second.form.getByRole('alert').textContent).toContain(i18n.ts._communityContent.replyUnknown);
	await fireEvent.keyDown(second.editor, { key: 'Enter', ctrlKey: true });
	const copy = Object.keys(readDrafts()).find(k => state === 'published' ? k === key : k !== key)!;
	expect(readDrafts()[copy].data).toMatchObject({ text, publishUnknown: true });
	expect(readDrafts()[copy].data.publicationId).toBeUndefined();
	if (originalDraft) expect(readDrafts()[key]).toEqual(originalDraft);
	if (state === 'pending') await finish();
	second.unmount();

	const reopened = await openForm({ reply, localDraftKey: copy });
	await waitFor(() => expect(reopened.editor.textContent).toBe(text));
	expect(reopened.send.disabled).toBe(true);
	confirm.mockResolvedValueOnce({ canceled: false });
	await fireEvent.click(reopened.form.getByRole('button', { name: i18n.ts._communityContent.unlockSend }));
	await waitFor(() => expect(reopened.send.disabled).toBe(false));
	expect(readDrafts()[copy].data.publishUnknown).toBe(false);
	expect(create).toHaveBeenCalledOnce();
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

test('a topic added to the body hides the matching chip without losing the prior choice', async () => {
	const view = await openForm({});
	await typePost(view.editor, '看完了');
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.topic }));
	const input = view.container.querySelector<HTMLInputElement>('input[list]')!;
	await fireEvent.input(input, { target: { value: '影评' } });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.done }));
	const chip = () => view.queryByRole('button', { name: i18n.ts.remove + ' #影评' });
	expect(chip()).toBeTruthy();
	await typePost(view.editor, '看完了 #影评');
	expect(chip()).toBeNull();
	await typePost(view.editor, '看完了');
	expect(chip()).toBeTruthy();
});

test.each([true, false])('work picker restores the insertion point after focus returns (selected %s)', async selected => {
	const view = await openForm({});
	await typePost(view.editor, '前文后文');
	view.editor.focus();
	window.getSelection()!.collapse(view.editor.firstChild, 2);
	popup.mockReturnValueOnce({ dispose: vi.fn() });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityLayout.workTool }));
	const [, , events] = popup.mock.calls[0];
	view.editor.blur();
	const id = '00000000-1234-5678-9000-000000000002';
	if (selected) await events.selected({ id, title: '星海旅人', tag: '星海旅人' });
	window.getSelection()!.collapse(view.editor, 0);
	await events.closed();
	expect(document.activeElement).toBe(view.editor);
	await fireEvent.keyDown(view.editor, { key: 'Enter' });
	const link = selected ? '\n' + url + '/works/' + id : '';
	expect(readDrafts()['note:me'].data.text).toBe('前文\n后文' + link);
	expect(view.editor.textContent).not.toContain('/works/');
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
	expect(body).toContain('\n' + url + '/works/' + second + '\n');
	expect(view.getByText('星海旅人 · ' + i18n.tsx._kuping.mediaSeasonNumber({ n: 2 }))).toBeTruthy();
	expect(body.split(first)).toHaveLength(2);
});
