/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { nextTick, reactive, ref } from 'vue';
import type { entities } from 'misskey-js';
import { preferReactive, preferState } from '../setup.unit.js';
import { note as fakeNote } from '../../.storybook/fakes.js';
import { noteEvents } from '@/composables/use-note-capture.js';
import { hotkeyDirective } from '@/directives/hotkey.js';
import { conversationPath } from '@/utility/comment-branches.js';
import MkCommentThread from '@/components/MkCommentThread.vue';
import MkNoteDetailed from '@/components/MkNoteDetailed.vue';
import MkNote from '@/components/MkNote.vue';
import MkUserName from '@/components/global/MkUserName.vue';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import type { UseNoteProps, UseNoteElements, UseNoteOptions } from '@/composables/use-note.js';

const { actions, states, handlers, api, push } = vi.hoisted(() => ({
	actions: { reply: vi.fn(), renote: vi.fn(), startHold: vi.fn(), cancelHold: vi.fn(), clickLike: vi.fn(), showMenu: vi.fn() },
	states: new Map<string, any>(),
	handlers: new Map<string, (payload: any) => void>(),
	api: vi.fn(),
	push: vi.fn(),
}));

vi.mock('@/composables/use-note.js', async () => {
	const { ref } = await import('vue');
	return { useNote: (props: UseNoteProps, _elements: UseNoteElements, options: UseNoteOptions) => {
		const state = {
			note: props.note,
			appearNote: props.note,
			$appearNote: props.note,
			muted: ref(false),
			liked: ref(false),
			likeCount: ref(props.note.reactionCount),
			archived: ref(false),
			showContent: ref(true),
			extraReactions: ref({}),
			isDeleted: ref(false),
			renoteCollapsed: ref(false),
			collapsed: ref(false),
			parsed: props.note.text ? [{ type: 'text', props: { text: props.note.text } }] : [],
			isLong: ref(false),
			displayText: ref(props.note.text),
			previews: ref([]),
			editorialTopics: ref([]),
			editorialLinks: ref([]),
			previewReady: vi.fn(),
			canRenote: true,
			...actions,
		};
		states.set(props.note.id, { ...state, options });
		return state;
	} };
});
vi.mock('@/i.js', async importOriginal => ({ ...await importOriginal<typeof import('@/i.js')>(), $i: { id: 'me' } }));
vi.mock('@/router.js', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: (endpoint: string, ...args: unknown[]) => endpoint === 'i/registry/get-all' ? Promise.resolve({}) : api(endpoint, ...args) }));
vi.mock('@/events.js', () => ({ useGlobalEvent: (name: string, handler: (payload: any) => void) => handlers.set(name, handler) }));
vi.mock('@/components/MkNoteHeader.vue', () => ({ default: { template: '<div><slot name="replyTarget" /></div>' } }));
vi.mock('@/components/MkNoteSub.vue', () => ({ default: { template: '<div data-testid="parent-preview" />' } }));
vi.mock('@/components/MkNoteSimple.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/components/MkReactionsViewer.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/components/MkMediaList.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/components/MkCwButton.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/components/MkPoll.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/components/MkUrlPreview.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/components/MkInstanceTicker.vue', () => ({ default: { template: '<div />' } }));

const options = { global: {
	stubs: {
		I18n: true,
		MkAvatar: true,
		MkA: { template: '<a><slot /></a>' },
		Mfm: { props: ['text'], template: '<span>{{ text }}</span>' },
		MkButton: { template: '<button><slot /></button>' },
		MkInfo: true,
		MkError: true,
		MkLoading: true,
		MkResult: true,
		MkUserName: true,
	},
	directives: { hotkey: {}, 'user-preview': {} },
} };

const comment = () => ({ ...fakeNote(), id: 'comment', text: 'comment body', cw: null, files: [], replyId: 'parent', repliesCount: 1, renoteId: null, poll: null });
const response = (items: entities.Note[] = []) => ({ items, hasMore: false, truncated: false, nextCursor: null });

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	states.clear();
	handlers.clear();
});

describe('comment actions', () => {
	test('keeps actual comment heights while allowing deferred rendering on feed cards', () => {
		const saved = preferState.skipNoteRender;
		const classes = (compact: boolean, skip: boolean) => {
			preferState.skipNoteRender = skip;
			const view = render(MkNote, { ...options, props: { note: comment(), compact } });
			const result = view.container.querySelector('[role="group"]')!.className;
			view.unmount();
			return result;
		};
		try {
			expect(classes(true, true)).toBe(classes(true, false));
			expect(classes(false, true)).not.toBe(classes(false, false));
		} finally {
			preferState.skipNoteRender = saved;
		}
	});

	test('keeps the profile link and verification controls separate without nesting buttons in a reply target', async () => {
		const user: entities.UserLite = { ...fakeNote().user, host: null, username: 'alice', name: 'Alice', verification: { kind: 'personal', description: 'Artist' } };
		const view = render(MkUserName, {
			props: { user, link: true },
			global: {
				stubs: { Mfm: options.global.stubs.Mfm, MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' } },
				directives: { 'user-preview': {}, tooltip: {} },
			},
		});
		expect(view.getByRole('link', { name: 'Alice' }).getAttribute('href')).toBe('/@alice');
		const badge = view.getByRole('button', { name: /Artist/ });
		expect(badge.closest('a')).toBeNull();
		const alert = vi.spyOn(os, 'alert').mockResolvedValue(undefined);
		try {
			await fireEvent.keyDown(badge, { key: 'Enter' });
			expect(alert).toHaveBeenCalledOnce();
			await view.rerender({ link: false, interactiveBadge: false });
			expect(view.queryByRole('button')).toBeNull();
			expect(view.queryByRole('link')).toBeNull();
			await fireEvent.click(view.getByRole('img', { name: /Artist/ }));
			expect(alert).toHaveBeenCalledOnce();
			await view.rerender({ user: { ...user, host: 'remote.example' }, link: true, interactiveBadge: true });
			expect(view.queryByRole('button')).toBeNull();
			expect(view.getByRole('link', { name: 'Alice' }).getAttribute('href')).toBe('/@alice@remote.example');
		} finally {
			alert.mockRestore();
		}
	});

	test('keeps the comment count without a second link unless new replies arrive', async () => {
		const view = render(MkNote, { ...options, props: { note: comment(), groupReplies: true } });
		expect(view.queryByText(i18n.ts._communityContent.discussion)).toBeNull();
		const button = view.getByRole('button', { name: i18n.ts._community.comment });
		expect(button.textContent).toContain('1');
		await fireEvent.click(button);
		expect(actions.reply).toHaveBeenCalledOnce();
		expect(actions.reply).toHaveBeenCalledWith(undefined, button);

		await view.rerender({ discussion: { count: 2, latest: 'latest' } });
		const label = i18n.tsx._communityContent.newReplies({ count: 2 });
		expect(view.getByText(label).getAttribute('to')).toContain('comment=latest');
		await view.rerender({ discussionLink: '/notes/comment/replies' });
		expect(view.queryByText(label)).toBeNull();
		expect(view.getByText(i18n.ts._communityLayout.openReplies)).toBeTruthy();
	});

	test('opens the parent discussion at the selected reply from an interaction card', async () => {
		const view = render(MkNote, { ...options, props: { note: comment(), locateReply: true } });
		await fireEvent.click(view.getByText('comment body'));
		expect(push).toHaveBeenCalledWith('/notes/:noteId/:initialTab?', { params: { noteId: 'parent', initialTab: 'replies' }, query: { comment: 'comment' } });
	});

	test('keeps ordinary timeline clicks on the reply itself', async () => {
		const view = render(MkNote, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByText('comment body'));
		expect(push).toHaveBeenCalledWith('/notes/:noteId/:initialTab?', { params: { noteId: 'comment' } });
	});

	test('leaves Tab and Enter to comment controls while retaining card shortcuts', async () => {
		const view = render(MkNote, {
			props: { note: comment(), compact: true },
			global: { ...options.global, directives: { ...options.global.directives, hotkey: hotkeyDirective } },
		});
		const card = view.getByRole('group');
		const reply = view.getByRole('button', { name: i18n.ts.reply });
		expect(card.tabIndex).toBe(0);
		expect(card.querySelector('article')?.tabIndex).toBe(-1);
		expect(reply.getAttribute('aria-haspopup')).toBe('dialog');
		for (const init of [{ key: 'Tab' }, { key: 'Tab', shiftKey: true }, { key: 'Enter' }]) {
			expect(reply.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }))).toBe(true);
		}
		expect(push).not.toHaveBeenCalled();
		await fireEvent.keyDown(card, { key: 'Enter' });
		expect(push).toHaveBeenCalledOnce();
		await fireEvent.keyDown(card, { key: 'r' });
		expect(actions.reply).toHaveBeenCalledWith();
		await fireEvent.click(reply);
		expect(actions.reply).toHaveBeenLastCalledWith(undefined, reply);
	});

	test('keeps reply, like and more in the comment toolbar', async () => {
		const view = render(MkNote, { ...options, props: { note: comment(), compact: true } });
		const reply = view.getByRole('button', { name: i18n.ts.reply });
		expect(view.container.querySelector('a .ti-arrow-back-up')).toBeNull();
		expect(reply.querySelector('.ti-message-circle')).not.toBeNull();
		expect(Array.from(view.container.querySelectorAll('footer button'), button => button.getAttribute('aria-label'))).toEqual([
			i18n.ts.reply, i18n.ts._community.like, i18n.ts.more,
		]);
		expect(view.queryByTestId('parent-preview')).toBeNull();
		expect(states.get('comment').options.forceCapture).toBe(true);

		await fireEvent.click(reply);
		expect(view.queryByRole('button', { name: i18n.ts._community.reposts })).toBeNull();
		expect(view.queryByRole('button', { name: i18n.ts._community.react })).toBeNull();
		const like = view.getByRole('button', { name: i18n.ts._community.like });
		await fireEvent.pointerDown(like);
		await fireEvent.pointerUp(like);
		await fireEvent.click(like);
		await fireEvent.click(view.getByRole('button', { name: i18n.ts.more }));
		expect(actions.renote).not.toHaveBeenCalled();
		for (const action of [actions.reply, actions.startHold, actions.cancelHold, actions.clickLike, actions.showMenu]) expect(action).toHaveBeenCalledOnce();
		expect(push).not.toHaveBeenCalled();

		states.get('comment').isDeleted.value = true;
		await nextTick();
		expect(view.queryByText('comment body')).toBeNull();
	});

	test('does not offer the emoji picker on likes-only notes', () => {
		const view = render(MkNote, { ...options, props: { note: { ...comment(), reactionAcceptance: 'likeOnly' } } });
		expect(view.queryByRole('button', { name: i18n.ts._community.react })).toBeNull();
		expect(view.getByRole('button', { name: i18n.ts._community.like })).toBeTruthy();
	});

	test('previews one direct reply in a larger thread and reuses the page on expand', async () => {
		const child = { ...comment(), id: 'child', replyId: 'comment', text: 'first answer' };
		api.mockResolvedValueOnce(response([child, { ...child, id: 'other', text: 'second answer' }]));
		const view = render(MkCommentThread, { ...options, props: { note: { ...comment(), repliesCount: 2 }, preview: true } });
		const preview = await view.findByRole('button', { name: /first answer/ });
		expect(view.queryByText('second answer')).toBeNull();
		await fireEvent.click(preview);
		expect(await view.findByText('second answer')).toBeTruthy();
		expect(api).toHaveBeenCalledTimes(1);
	});

	test('expands the first short reply without refetching and keeps the preview current', async () => {
		const child = { ...comment(), id: 'child', replyId: 'comment', text: 'short reply' };
		api.mockResolvedValueOnce(response([child]));
		const view = render(MkCommentThread, { ...options, props: { note: comment(), preview: true } });
		const preview = await view.findByRole('button', { name: /short reply/ });
		preview.focus();
		await fireEvent.click(preview, { detail: 0 });
		await waitFor(() => expect(document.activeElement?.getAttribute('data-comment-id')).toBe('child'));
		expect(view.getAllByRole('button', { name: i18n.ts.reply })).toHaveLength(2);
		handlers.get('noteUpdated')!({ ...child, text: 'edited reply' });
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.collapseReplies }));
		expect(view.getByRole('button', { name: /edited reply/ })).toBeTruthy();
		handlers.get('noteDeleted')!(child.id);
		await nextTick();
		expect(view.queryByText('edited reply')).toBeNull();
		expect(api).toHaveBeenCalledOnce();
	});

	test.each([{ cw: 'spoiler' }, { hasReplyVisibleContent: true }, { isHidden: true }])('does not preview protected replies %o', async protection => {
		api.mockResolvedValueOnce(response([{ ...comment(), id: 'child', replyId: 'comment', text: 'protected reply', ...protection }]));
		const view = render(MkCommentThread, { ...options, props: { note: comment(), preview: true } });
		await nextTick();
		await nextTick();
		expect(view.queryByText('protected reply')).toBeNull();
		expect(api).toHaveBeenCalledOnce();
	});

	test('a rechecked comment drops its withdrawn preview without expanding a thread', async () => {
		const child = { ...comment(), id: 'child', replyId: 'comment', text: 'withdrawn' };
		api.mockResolvedValueOnce(response([child])).mockResolvedValueOnce(response());
		const view = render(MkCommentThread, { ...options, props: { note: comment(), preview: true } });
		await view.findByRole('button', { name: /withdrawn/ });
		await view.rerender({ note: { ...comment(), repliesCount: 0 } });
		await waitFor(() => expect(view.queryByText('withdrawn')).toBeNull());
		expect(api).toHaveBeenCalledTimes(2);
		expect(view.queryByRole('button', { name: i18n.ts._community.collapseReplies })).toBeNull();
	});

	test('rechecks expanded replies in place and preserves replies sent during the read', async () => {
		const child = { ...comment(), id: 'child', replyId: 'comment', text: 'original' };
		const edited = { ...child, text: 'edited', revision: 1 };
		const pending = Promise.withResolvers<ReturnType<typeof response>>();
		api.mockResolvedValueOnce(response([child])).mockResolvedValueOnce(response([edited])).mockReturnValueOnce(pending.promise);
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		await view.findByText('original');
		await view.rerender({ note: comment() });
		await view.findByText('edited');
		expect(view.queryByText('original')).toBeNull();
		await view.rerender({ note: comment() });
		handlers.get('notePosted')!({ ...child, id: 'mine', userId: 'me', text: 'just sent' });
		pending.resolve(response([edited]));
		await nextTick();
		expect(view.getAllByText('just sent')).toHaveLength(1);
		expect(view.getByRole('button', { name: i18n.ts._community.collapseReplies })).toBeTruthy();
	});

	test('a failed background recheck keeps the initial retry action available', async () => {
		const child = { ...comment(), id: 'child', replyId: 'comment', text: 'retry worked' };
		api.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('still offline')).mockResolvedValueOnce(response([child]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		const toggle = view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) });
		await fireEvent.click(toggle);
		await view.rerender({ note: comment() });
		await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
		await fireEvent.click(toggle);
		await fireEvent.click(toggle);
		await view.findByText('retry worked');
		expect(api).toHaveBeenCalledTimes(3);
	});

	test('keyboard expansion focuses the first reply and places collapse after the conversation', async () => {
		api.mockResolvedValueOnce(response([{ ...comment(), id: 'child', replyId: 'comment', text: 'answer' }]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		const toggle = view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) });
		toggle.focus();
		await fireEvent.keyDown(toggle, { key: 'Enter' });
		await waitFor(() => expect(document.activeElement?.getAttribute('data-comment-id')).toBe('child'));
		expect(view.container.textContent!.indexOf('answer')).toBeLessThan(view.container.textContent!.indexOf(i18n.ts._community.collapseReplies));
		await fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
	});

	test('reads nested conversations in order even when top-level comments are ranked', async () => {
		const first = { ...comment(), id: 'first', replyId: 'comment', text: 'answer' };
		const next = { ...comment(), id: 'next', replyId: 'first', text: 'follow-up', repliesCount: 7 };
		api.mockResolvedValueOnce({ ...response([first]), hasMore: true, nextCursor: 'first' }).mockResolvedValueOnce(response([next]));
		const view = render(MkCommentThread, { ...options, props: { note: comment(), popular: true } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		await fireEvent.click(await view.findByRole('button', { name: i18n.ts._community.olderReplies }));
		await view.findByText('follow-up');
		expect(api).toHaveBeenLastCalledWith('notes/replies-thread', expect.objectContaining({ sinceId: 'first', oldestFirst: true }));
		expect(view.container.textContent!.indexOf('answer')).toBeLessThan(view.container.textContent!.indexOf('follow-up'));
		handlers.get('noteDeleted')!('next');
		handlers.get('noteDeleted')!('first');
		await nextTick();
		expect(view.queryByRole('button', { name: i18n.ts._community.collapseReplies })).toBeNull();
	});

	test('retries a failed page in place and drops repeated entries from the response', async () => {
		const first = { ...comment(), id: 'first', replyId: 'comment', text: 'first' };
		const second = { ...first, id: 'second', text: 'second' };
		api.mockResolvedValueOnce({ ...response([first]), hasMore: true, nextCursor: first.id })
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce(response([first, second, second]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		const more = await view.findByRole('button', { name: i18n.ts._community.olderReplies });
		more.focus();
		await fireEvent.click(more, { detail: 0 });
		expect(await view.findByRole('button', { name: i18n.ts._viewFeedback.retryPage })).toBe(more);
		expect(document.activeElement).toBe(more);
		await fireEvent.click(more, { detail: 0 });
		await waitFor(() => expect(document.activeElement?.getAttribute('data-comment-id')).toBe('second'));
		expect(view.getAllByText('second')).toHaveLength(1);
		expect(api.mock.calls[2]).toEqual(api.mock.calls[1]);
	});

	test('keeps pagination next to collapse, ignores repeated clicks and continues keyboard reading at the next reply', async () => {
		let complete!: (value: ReturnType<typeof response>) => void;
		const first = { ...comment(), id: 'first', replyId: 'comment', text: 'first' };
		api.mockResolvedValueOnce({ ...response([first]), hasMore: true, nextCursor: first.id })
			.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		const more = await view.findByRole('button', { name: i18n.ts._community.olderReplies });
		const collapse = view.getByRole('button', { name: i18n.ts._community.collapseReplies });
		expect(more.nextElementSibling).toBe(collapse);
		expect(more.getAttribute('aria-controls')).toBe(collapse.getAttribute('aria-controls'));
		more.focus();
		await fireEvent.click(more, { detail: 0 });
		await fireEvent.click(more, { detail: 0 });
		expect(more.getAttribute('aria-busy')).toBe('true');
		expect(document.activeElement).toBe(more);
		expect(api).toHaveBeenCalledTimes(2);
		complete(response([first, { ...first, id: 'next', text: 'another reply' }]));
		await waitFor(() => expect(document.activeElement?.getAttribute('data-comment-id')).toBe('next'));
		expect(view.queryByRole('button', { name: i18n.ts._community.olderReplies })).toBeNull();
	});

	test('keeps a thread collapsed when the last page arrives after the reader left', async () => {
		let complete!: (value: ReturnType<typeof response>) => void;
		const first = { ...comment(), id: 'first', replyId: 'comment', text: 'first' };
		api.mockResolvedValueOnce({ ...response([first]), hasMore: true, nextCursor: first.id })
			.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		const toggle = view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) });
		await fireEvent.click(toggle);
		await fireEvent.click(await view.findByRole('button', { name: i18n.ts._community.olderReplies }));
		toggle.focus();
		await fireEvent.click(toggle);
		complete(response([{ ...first, id: 'last', text: 'final reply' }]));
		await view.findByRole('button', { name: i18n.tsx._community.expandReplies({ count: 2 }) });
		expect(document.activeElement).toBe(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		await fireEvent.click(toggle);
		expect(view.getByText('final reply')).toBeTruthy();
		expect(api).toHaveBeenCalledTimes(2);
	});

	test('tracks only ancestors and descendants, including interleaved replies', () => {
		const items = [['a', 'root'], ['b', 'a'], ['c', 'a'], ['d', 'b'], ['e', 'c'], ['f', 'd'], ['g', 'b']].map(([id, replyId]) => ({ id, replyId }));
		expect(conversationPath(items, 'b').map(row => row.id)).toEqual(['a', 'b', 'd', 'f', 'g']);
		expect(conversationPath(items.slice(1), 'b').map(row => row.id)).toEqual(['b', 'd', 'f', 'g']);
	});

	test('keeps the author badge out of the reply prefix', async () => {
		const parent = comment();
		const note = { ...comment(), id: 'nested', replyId: parent.id, reply: parent };
		const view = render(MkNote, { ...options, props: { note, compact: true, showReplyTarget: true, postAuthorId: parent.user.id } });
		const label = '（' + i18n.ts._community.author + '）';
		expect(view.container.querySelector('button mk-user-name-stub')).toBeTruthy();
		expect(view.container.textContent).not.toContain(label);
		await view.rerender({ postAuthorId: 'other' });
		expect(view.container.textContent).not.toContain(label);
	});

	test('traces six levels without unrelated answers to the same user', () => {
		const path = ['root', 'a', 'b', 'c', 'd', 'e'];
		const rows = path.map((id, index) => ({ id, replyId: path[index - 1] }));
		rows.push({ id: 'sibling', replyId: 'b' });
		expect(conversationPath(rows, 'd').map(row => row.id)).toEqual(path);
	});

	test('keeps two levels in reading order and expands without a second request', async () => {
		const rows = [['a', 'comment'], ['b', 'comment'], ['c', 'a'], ['d', 'b'], ['e', 'c'], ['f', 'e'], ['g', 'a']];
		api.mockResolvedValueOnce(response(rows.map(([id, replyId]) => ({ ...comment(), id, replyId, text: 'body ' + id }))));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		await view.findByText('body c');
		const ids = () => [...view.container.querySelectorAll('[data-comment-id]')].map(el => el.getAttribute('data-comment-id'));
		expect(view.queryByRole('button', { name: i18n.tsx._community.expandReplies({ count: 4 }) })).toBeNull();
		expect(ids()).toEqual(['comment', 'a', 'b', 'c', 'd', 'e', 'f', 'g']);
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.collapseReplies }));
		expect(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 7 }) })).toBeTruthy();
		expect(api).toHaveBeenCalledOnce();
	});

	test('loads a separate conversation cursor without consuming the surrounding thread', async () => {
		const parent = { ...comment(), id: 'parent', replyId: 'comment' };
		const child = { ...comment(), id: 'child', replyId: parent.id, reply: parent, text: 'selected reply' };
		const later = { ...comment(), id: 'later', replyId: child.id, text: 'next page' };
		api.mockResolvedValueOnce({ ...response([parent, child]), hasMore: true, nextCursor: 'thread-cursor' })
			.mockResolvedValueOnce({ ...response([parent, child]), hasMore: true, nextCursor: 'path-cursor' })
			.mockResolvedValueOnce(response([later]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		await fireEvent.click(await view.findByTitle(i18n.ts.loadConversation));
		await fireEvent.click(await view.findByRole('button', { name: i18n.ts.showMore }));
		await view.findByText('next page');
		expect(api.mock.calls[2][1]).toMatchObject({ conversationId: 'child', sinceId: 'path-cursor', oldestFirst: true });
		const selected = view.getByText('selected reply').closest('[data-comment-id]')!;
		await fireEvent.click(selected.querySelector('[data-comment-body] button')!);
		await waitFor(() => expect(document.activeElement?.getAttribute('data-comment-id')).toBe('parent'));
		expect(view.getByRole('button', { name: i18n.ts._communityContent.allComments })).toBeTruthy();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._messageCenter.returnToReply }));
		await waitFor(() => expect(document.activeElement).toBe(selected));
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityContent.allComments }));
		expect(view.queryByText('next page')).toBeNull();
		expect(view.getByRole('button', { name: i18n.ts._community.olderReplies })).toBeTruthy();
	});

	test('does not restore a deleted reply from an in-flight page', async () => {
		let complete!: (value: ReturnType<typeof response>) => void;
		api.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
		const view = render(MkCommentThread, { ...options, props: { note: comment(), resumeReplyId: 'removed' } });
		handlers.get('noteDeleted')!('removed');
		complete(response([{ ...comment(), id: 'removed', text: 'stale' }, { ...comment(), id: 'kept', text: 'current' }]));
		await view.findByText('current');
		expect(view.queryByText('stale')).toBeNull();
		expect(api).toHaveBeenCalledWith('notes/replies-thread', expect.objectContaining({ limit: 100, oldestFirst: false }));
	});

	test('locates an older notification using the next visible reply as an exclusive cursor', async () => {
		api.mockResolvedValueOnce({ ...response([{ ...comment(), id: 'newest' }]), hasMore: true, nextCursor: 'recent' })
			.mockResolvedValueOnce(response([{ ...comment(), id: 'next' }]))
			.mockResolvedValueOnce(response([{ ...comment(), id: 'target', text: 'older selected reply' }]));
		const view = render(MkCommentThread, { ...options, props: { note: comment(), resumeReplyId: 'target' } });
		await view.findByText('older selected reply');
		expect(api).toHaveBeenNthCalledWith(2, 'notes/replies-thread', { noteId: 'comment', sinceId: 'target', oldestFirst: true, limit: 1 });
		expect(api).toHaveBeenLastCalledWith('notes/replies-thread', { noteId: 'comment', untilId: 'next', limit: 20 });
	});

	test('retains the located reply, loaded history and cursor when responding to a notification', async () => {
		const target = { ...comment(), id: 'target', replyId: 'comment', text: 'selected' };
		const mine = { ...target, id: 'mine', userId: 'me', replyId: 'target', text: 'my answer' };
		api.mockResolvedValueOnce({ ...response([target]), hasMore: true, nextCursor: 'target' })
			.mockResolvedValueOnce({ ...response([{ ...target, id: 'older', text: 'older answer' }]), hasMore: true, nextCursor: 'older' })
			.mockResolvedValueOnce(response([{ ...target, id: 'first', text: 'first answer' }]));
		const view = render(MkCommentThread, { ...options, props: { note: comment(), resumeReplyId: 'target' } });
		const more = () => view.findByRole('button', { name: i18n.ts._community.olderReplies });
		await fireEvent.click(await more());
		await view.findByText('older answer');
		handlers.get('notePosted')!(mine);
		handlers.get('notePosted')!(mine);
		await nextTick();
		expect(api).toHaveBeenCalledTimes(2);
		expect(view.getAllByText('my answer')).toHaveLength(1);
		await fireEvent.click(await more());
		await view.findByText('first answer');
		expect(api).toHaveBeenLastCalledWith('notes/replies-thread', expect.objectContaining({ untilId: 'older' }));
		expect([...view.container.querySelectorAll('[data-comment-id]')].map(el => el.getAttribute('data-comment-id')))
			.toEqual(['comment', 'first', 'older', 'target', 'mine']);
	});

	test('does not reload or show a reader’s own reply in the author filter', async () => {
		const authorReply = { ...comment(), id: 'author-comment', userId: 'author', replyId: 'comment', text: 'author reply' };
		api.mockResolvedValueOnce(response([authorReply]));
		const view = render(MkCommentThread, { ...options, props: {
			note: { ...comment(), userId: 'author' }, postAuthorId: 'author', authorOnly: true,
		} });
		await view.findByText('author reply');
		handlers.get('notePosted')!({ ...authorReply, id: 'mine', userId: 'me', replyId: authorReply.id, text: 'reader reply' });
		await nextTick();
		expect(api).toHaveBeenCalledOnce();
		expect(view.queryByText('reader reply')).toBeNull();
		expect(view.getByText('author reply')).toBeTruthy();
	});

	test.each([true, false])('keeps author pagination and order when the author responds (oldest first %s)', async oldestFirst => {
		const authorReply = { ...comment(), id: 'previous', userId: 'me', replyId: 'comment', text: 'previous answer' };
		api.mockResolvedValueOnce({ ...response([authorReply]), hasMore: true, nextCursor: 'previous' })
			.mockResolvedValueOnce(response([{ ...authorReply, id: 'another', text: 'another answer' }]));
		const view = render(MkCommentThread, { ...options, props: {
			note: { ...comment(), userId: 'me' }, postAuthorId: 'me', authorOnly: true, oldestFirst,
		} });
		await view.findByText('previous answer');
		handlers.get('notePosted')!({ ...authorReply, id: 'unrelated', replyId: 'other-post', text: 'elsewhere' });
		handlers.get('notePosted')!({ ...authorReply, id: 'mine', text: 'new answer' });
		await nextTick();
		expect(api).toHaveBeenCalledOnce();
		await fireEvent.click(await view.findByRole('button', { name: i18n.ts._community.olderReplies }));
		await view.findByText('another answer');
		expect([...view.container.querySelectorAll('[data-comment-id]')].map(el => el.getAttribute('data-comment-id')))
			.toEqual(oldestFirst ? ['previous', 'another', 'mine'] : ['mine', 'previous', 'another']);
	});

	test('folds and reopens replies without fetching twice', async () => {
		api.mockResolvedValueOnce(response([{ ...comment(), id: 'child', replyId: 'comment', text: 'child body' }]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		const toggle = view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) });
		await fireEvent.click(toggle);
		await waitFor(() => expect(view.queryByText('child body')).not.toBeNull());
		await fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		await fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('true');
		expect(api).toHaveBeenCalledOnce();
	});

	test('requests author replies from the oldest cursor without repeating the original post', async () => {
		api.mockResolvedValueOnce({ ...response(), hasMore: true, nextCursor: 'cursor' }).mockResolvedValueOnce(response());
		const view = render(MkCommentThread, { ...options, props: { note: comment(), authorOnly: true, oldestFirst: true } });
		await fireEvent.click(await view.findByRole('button', { name: i18n.ts._community.olderReplies }));
		expect(api).toHaveBeenLastCalledWith('notes/replies-thread', { noteId: 'comment', sinceId: 'cursor', limit: 20, authorOnly: true, oldestFirst: true });
		expect(view.queryByText('comment body')).toBeNull();
	});

	test('keeps timeline labels and parent previews outside compact comments', () => {
		const view = render(MkNote, { ...options, props: { note: comment() } });
		expect(view.getByText(i18n.ts._community.comment)).toBeTruthy();
		expect(view.getByText(i18n.ts._community.reposts)).toBeTruthy();
		expect(view.getByTestId('parent-preview')).toBeTruthy();
		expect(view.container.querySelector('a .ti-arrow-back-up')).not.toBeNull();
	});

	test('gives loaded replies the same actions and refreshes after a nested reply is posted', async () => {
		api.mockResolvedValueOnce(response([{ ...comment(), id: 'child', replyId: 'comment', text: 'child body' }]))
			.mockResolvedValueOnce(response([{ ...comment(), id: 'new-child', replyId: 'child', text: 'new reply' }]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		await waitFor(() => expect(view.queryByText('child body')).not.toBeNull());
		expect(view.getAllByRole('button', { name: i18n.ts.reply })).toHaveLength(2);
		expect(states.get('child').options.forceCapture).toBe(true);
		handlers.get('notePosted')!({ replyId: 'child' });
		await waitFor(() => expect(view.queryByText('new reply')).not.toBeNull());
		expect(api).toHaveBeenLastCalledWith('notes/replies-thread', { noteId: 'comment', sinceId: undefined, limit: 8, authorOnly: false, oldestFirst: true });
		expect(view.queryByText('child body')).toBeNull();
	});

	test('preserves loaded replies when posting and reconciles the next page in order', async () => {
		const child = { ...comment(), id: 'child', replyId: 'comment', text: 'first' };
		const mine = { ...child, id: 'mine', userId: 'me', replyId: 'child', text: 'just sent' };
		api.mockResolvedValueOnce({ ...response([child]), hasMore: true, nextCursor: 'child' })
			.mockResolvedValueOnce({ ...response([{ ...child, id: 'middle' }]), hasMore: true, nextCursor: 'middle' })
			.mockResolvedValueOnce(response([mine]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		await view.findByText('first');
		handlers.get('notePosted')!({ ...mine, id: 'other-account', userId: 'other' });
		handlers.get('notePosted')!(mine);
		handlers.get('notePosted')!(mine);
		await view.findByText('just sent');
		expect(api).toHaveBeenCalledOnce();
		const ids = () => [...view.container.querySelectorAll('[data-comment-id]')].map(el => el.getAttribute('data-comment-id'));
		for (let page = 0; page < 2; page++) {
			await fireEvent.click(await view.findByRole('button', { name: i18n.ts._community.olderReplies }));
			await waitFor(() => expect(ids()).toEqual(['comment', 'child', 'middle', 'mine']));
		}
		expect(view.queryByRole('button', { name: i18n.ts._community.olderReplies })).toBeNull();
	});

	test('keeps a confirmed nested reply across failed pagination and ignores a repeated receipt after collapsing', async () => {
		const child = { ...comment(), id: 'child', replyId: 'comment', text: 'first' };
		const mine = { ...child, id: 'mine', userId: 'me', replyId: 'child', text: 'just sent' };
		let fail!: () => void;
		api.mockResolvedValueOnce({ ...response([child]), hasMore: true, nextCursor: 'child' })
			.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = () => reject(new Error('offline')); }))
			.mockResolvedValueOnce(response([{ ...child, id: 'second', text: 'second' }, mine]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		const toggle = view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) });
		await fireEvent.click(toggle);
		await fireEvent.click(await view.findByRole('button', { name: i18n.ts._community.olderReplies }));
		handlers.get('notePosted')!(mine);
		fail();
		await view.findByRole('button', { name: i18n.ts._viewFeedback.retryPage });
		expect(view.getAllByText('just sent')).toHaveLength(1);
		expect(view.getByText('first')).toBeTruthy();
		expect(api).toHaveBeenCalledTimes(2);
		await fireEvent.click(toggle);
		handlers.get('notePosted')!(mine);
		await nextTick();
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		await fireEvent.click(toggle);
		await view.findByText('second');
		expect(view.getAllByText('just sent')).toHaveLength(1);
		expect(api).toHaveBeenLastCalledWith('notes/replies-thread', expect.objectContaining({ sinceId: 'child' }));
	});

	test('does not lose a refresh when a reply is posted during loading', async () => {
		let complete!: (value: ReturnType<typeof response>) => void;
		api.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
			.mockResolvedValueOnce(response([{ ...comment(), id: 'new-child', text: 'new reply' }]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		handlers.get('notePosted')!({ replyId: 'comment' });
		complete(response());
		await waitFor(() => expect(view.queryByText('new reply')).not.toBeNull());
		expect(api).toHaveBeenCalledTimes(2);
	});

	test('remembers loaded child IDs while refreshing the thread', async () => {
		let complete!: (value: ReturnType<typeof response>) => void;
		api.mockResolvedValueOnce(response([{ ...comment(), id: 'child', text: 'child body' }]))
			.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
			.mockResolvedValueOnce(response([{ ...comment(), id: 'nested', replyId: 'child', text: 'nested reply' }]));
		const view = render(MkCommentThread, { ...options, props: { note: comment() } });
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		await waitFor(() => expect(view.queryByText('child body')).not.toBeNull());
		handlers.get('notePosted')!({ replyId: 'comment' });
		handlers.get('notePosted')!({ replyId: 'child' });
		complete(response());
		await waitFor(() => expect(view.queryByText('nested reply')).not.toBeNull());
		expect(api).toHaveBeenCalledTimes(3);
	});
});

describe('detail interaction tabs', () => {
	preferReactive.enableInfiniteScroll = ref(false);
	const detailOptions = {
		...options.global,
		directives: { ...options.global.directives, appear: {} },
		stubs: { ...options.global.stubs, MkTime: true, MkAcct: true, MkPullToRefresh: { template: '<div><slot/></div>' } },
	};

	test('retains the loaded thread on a round trip to reactions and refreshes only an open roster', async () => {
		const note = reactive({ ...fakeNote(), reactions: { '❤': 1 }, reactionCount: 1 });
		api.mockImplementation(async (endpoint, params) => endpoint === 'notes/replies' && !params.pinnedOnly ? [{ ...comment(), repliesCount: 0 }] : []);
		const view = render(MkNoteDetailed, { props: { note, standalone: true }, global: detailOptions });
		const tab = (name: string) => Array.from(view.container.querySelectorAll('button[aria-pressed]:not([aria-label])')).find(button => button.textContent?.includes(name))!;
		const calls = (name: string) => api.mock.calls.filter(([path]) => path === name).length;
		await waitFor(() => expect(view.container.querySelector('[data-comment-thread]')).not.toBeNull());
		const thread = view.container.querySelector('[data-comment-thread]');
		await fireEvent.click(tab(i18n.ts._community.like));
		expect(calls('notes/reactions')).toBe(1);
		note.myReaction = '❤';
		await nextTick();
		expect(calls('notes/reactions')).toBe(2);
		await fireEvent.click(tab(i18n.ts._community.comment));
		expect(view.container.querySelector('[data-comment-thread]')).toBe(thread);
		const requests = api.mock.calls.filter(([path]) => path === 'notes/replies');
		expect(requests.filter(([, params]) => params.pinnedOnly)).toHaveLength(1);
		expect(requests.filter(([, params]) => !params.pinnedOnly)).toHaveLength(1);
		note.myReaction = null;
		await nextTick();
		expect(calls('notes/reactions')).toBe(2);
	});

	test('coalesces other users’ responses and cancels a pending refresh when leaving the list', async () => {
		const note = reactive({ ...fakeNote(), reactions: { '❤': 1 }, reactionCount: 1 });
		api.mockResolvedValue([]);
		const view = render(MkNoteDetailed, { props: { note, standalone: true, initialTab: 'reactions' }, global: detailOptions });
		const requests = () => api.mock.calls.filter(([path]) => path === 'notes/reactions');
		expect(requests()).toHaveLength(1);
		note.reactions['❤']++;
		await nextTick();
		note.reactions['❤']++;
		await waitFor(() => expect(requests()).toHaveLength(2));
		note.reactions['❤']--;
		await nextTick();
		await fireEvent.click(view.getByRole('button', { pressed: false, name: i18n.ts._community.comment }));
		await new Promise(resolve => window.setTimeout(resolve, 350));
		expect(requests()).toHaveLength(2);
	});

	test('keeps the expanded thread through the author filter and skips a redundant sort', async () => {
		const note = { ...fakeNote(), repliesCount: 1 };
		api.mockImplementation(async (endpoint, params) => {
			if (endpoint === 'notes/replies-thread') return response([{ ...comment(), id: 'child', replyId: 'comment', text: 'still open' }]);
			return endpoint === 'notes/replies' && !params.pinnedOnly ? [comment()] : [];
		});
		const view = render(MkNoteDetailed, { props: { note, standalone: true }, global: detailOptions });
		const toggle = await view.findByRole('button', { name: i18n.ts._community.authorOnly });
		expect(view.queryByRole('combobox', { name: i18n.ts.sort })).toBeNull();
		await fireEvent.click(view.getByRole('button', { name: i18n.tsx._community.expandReplies({ count: 1 }) }));
		const child = await view.findByText('still open');
		await fireEvent.click(toggle);
		await fireEvent.click(toggle);
		expect(view.getByText('still open')).toBe(child);
		expect(api.mock.calls.filter(([path, params]) => path === 'notes/replies' && !params.pinnedOnly)).toHaveLength(1);
	});

	test('only a new comment by the active reader switches back to the discussion', async () => {
		const note = { ...fakeNote(), id: 'parent', renoteCount: 1, repliesCount: 0 };
		api.mockImplementation(async path => path === 'notes/show' ? note : []);
		const view = render(MkNoteDetailed, { props: { note, standalone: true, initialTab: 'renotes' }, global: detailOptions });
		const posted = handlers.get('notePosted')!;
		posted({ ...comment(), userId: 'other' });
		await nextTick();
		expect(api.mock.calls.some(([path]) => path === 'notes/replies')).toBe(false);
		posted({ ...comment(), userId: 'me' });
		await waitFor(() => expect(api.mock.calls.some(([path]) => path === 'notes/replies')).toBe(true));
		expect(view.container.querySelector('[aria-pressed=true]')?.textContent).toContain(i18n.ts._community.comment);
	});

	test('distinguishes plain reposts and links to text and media-only quotes', async () => {
		const base = { ...comment(), replyId: null, renoteId: 'parent', fileIds: [], text: null };
		api.mockImplementation(async path => path === 'notes/renotes' ? [
			{ ...base, id: 'plain' },
			{ ...base, id: 'text', text: 'quote' },
			{ ...base, id: 'image', fileIds: ['image'] },
			{ ...base, id: 'hidden', text: 'hidden quote', isHidden: true },
		] : []);
		const view = render(MkNoteDetailed, {
			props: { note: { ...fakeNote(), renoteCount: 4 }, standalone: true, initialTab: 'renotes' },
			global: { ...detailOptions, stubs: { ...detailOptions.stubs, MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' } } },
		});
		await view.findByText(i18n.ts._communityViewing.directRepost);
		expect(view.getAllByRole('link', { name: i18n.ts.quote }).map(link => link.getAttribute('href'))).toEqual(['/notes/text', '/notes/image']);
	});

	test('keeps a deep roster within the API limit when removing our own reaction', async () => {
		const note = reactive({ ...fakeNote(), myReaction: '❤' as string | null, reactions: { '❤': 120 }, reactionCount: 120 });
		const rows = Array.from({ length: 105 }, (_, index) => ({ id: String(200 - index), user: { ...note.user, id: String(index) }, type: '❤' }));
		let finish!: () => void;
		const lastPage = new Promise<void>(resolve => { finish = resolve; });
		api.mockImplementation(async (path, params) => {
			if (path !== 'notes/reactions') return [];
			if (rows.length === 30) await lastPage;
			return rows.splice(0, params.limit);
		});
		const view = render(MkNoteDetailed, {
			props: { note, standalone: true, initialTab: 'reactions' },
			global: { ...detailOptions, stubs: { ...detailOptions.stubs, MkUserCardMini: { template: '<span data-reaction-user/>' } } },
		});
		const size = () => view.container.querySelectorAll('[data-reaction-user]').length;
		for (const expected of [15, 45, 75]) {
			await waitFor(() => expect(size()).toBe(expected));
			if (expected === 75) {
				noteEvents.emit(`unreacted:${note.id}`, { userId: '6', reaction: '❤' });
				await nextTick();
				expect(size()).toBe(74);
			}
			await fireEvent.click(await view.findByText(i18n.ts.loadMore));
		}
		// A response for rows 76–105 can predate removals in both the
		// already rendered page and the one still in flight.
		noteEvents.emit(`unreacted:${note.id}`, { userId: '5', reaction: '❤' });
		noteEvents.emit(`reacted:${note.id}`, { userId: '100', reaction: '🎉' });
		finish();
		await waitFor(() => expect(size()).toBe(102));
		noteEvents.emit(`unreacted:${note.id}`, { userId: '4', reaction: '🎉' });
		await nextTick();
		expect(size()).toBe(102);
		noteEvents.emit(`unreacted:${note.id}`, { userId: '4', reaction: '❤️' });
		await waitFor(() => expect(size()).toBe(101));
		note.myReaction = null;
		await waitFor(() => expect(size()).toBe(0));
		expect(api.mock.calls.filter(([path]) => path === 'notes/reactions').map(([, params]) => params.limit)).toEqual([15, 30, 30, 30, 15]);
	});

	test('opens a repost permalink without loading comments until requested', async () => {
		api.mockResolvedValue([]);
		const view = render(MkNoteDetailed, { props: { note: { ...fakeNote(), renoteCount: 1 }, standalone: true, initialTab: 'renotes' }, global: detailOptions });
		expect(api.mock.calls.some(([path]) => path === 'notes/replies')).toBe(false);
		await fireEvent.click(view.getByRole('button', { pressed: false, name: i18n.ts._community.comment }));
		expect(api.mock.calls.some(([path]) => path === 'notes/replies')).toBe(true);
	});
});
