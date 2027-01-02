/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { ref } from 'vue';
import { note } from '../../.storybook/fakes.js';
import { useNote } from '@/composables/use-note.js';
import { i18n } from '@/i18n.js';
import type { UseNoteProps } from '@/composables/use-note.js';

const mocks = vi.hoisted(() => ({
	popupMenu: vi.fn(), contextMenu: vi.fn(), submit: vi.fn(), pick: vi.fn(), subscribe: vi.fn(),
}));
vi.mock('@/utility/please-login.js', () => ({ pleaseLogin: async () => true }));
vi.mock('@/os.js', () => mocks);
vi.mock('@/utility/reaction-picker.js', () => ({ reactionPicker: { show: mocks.pick } }));
vi.mock('@/i.js', () => ({ $i: { id: 'me' } }));
vi.mock('@/instance.js', () => ({ instance: { federation: 'none', enableUrlPreview: true } }));
vi.mock('@/events.js', () => ({ useGlobalEvent: vi.fn() }));
vi.mock('@/preferences.js', () => ({ prefer: { s: { useReactionPickerForContextMenu: true }, r: { dataSaver: { value: { disableUrlPreview: false } } } } }));
vi.mock('@/plugin.js', () => ({ getPluginHandlers: () => [] }));
vi.mock('@/utility/get-note-menu.js', () => ({
	getNoteMenu: () => [],
	getRenoteMenu: () => ({ menu: [] }),
	getDeleteNoteMenu: () => ({ text: i18n.ts.unrenote }),
	getCopyNoteLinkMenu: () => ({ text: i18n.ts.copyLinkRenote }),
}));
vi.mock('@/composables/use-note-capture.js', () => ({
	useNoteCapture: (props: UseNoteProps) => ({ $note: props.note, subscribe: mocks.subscribe }),
}));
vi.mock('@/composables/use-note-reaction.js', () => ({ useNoteReaction: () => ({ likePending: ref(false), submit: mocks.submit }) }));

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

function mount(options: Partial<UseNoteProps> = {}) {
	let card!: ReturnType<typeof useNote>;
	render({
		setup() {
			const target = note();
			target.user.host = null;
			card = useNote({ note: target, ...options }, { menuButton: ref(null), renoteButton: ref(null) });
			return {};
		},
		template: '<div/>',
	});
	return card;
}

test.each([true, false])('comments keep their inline links without loading cards (compact: %s)', compact => {
	const target = note();
	target.replyId = 'parent';
	target.text = 'https://example.org/season?episode=1';
	const card = mount({ compact, note: target });
	expect(card.previews.value).toEqual([]);
	expect(card.parsed.value).toMatchObject([{ type: 'url', props: { url: target.text } }]);
});

test('a compact standalone post in the inbox still has its preview', () => {
	const target = note();
	target.replyId = null;
	target.renoteId = null;
	target.text = 'https://example.org/story';
	const card = mount({ compact: true, note: target });
	expect(card.previews.value.map(item => item.link)).toEqual([target.text]);
});

test('right-click never toggles a like on a like-only post', async () => {
	const card = mount();
	card.appearNote.reactionAcceptance = 'likeOnly';
	mocks.contextMenu.mockResolvedValue(undefined);
	card.onContextmenu(new MouseEvent('contextmenu') as PointerEvent);
	await Promise.resolve();
	expect(mocks.contextMenu).toHaveBeenCalledOnce();
	expect(mocks.submit).not.toHaveBeenCalled();
	expect(mocks.pick).not.toHaveBeenCalled();
});

test('a second keyboard shortcut cannot stack menus while a repost menu opens or closes', async () => {
	const card = mount();
	const close = Promise.withResolvers<void>();
	mocks.popupMenu.mockReturnValueOnce(close.promise).mockResolvedValue(undefined);
	const opening = card.renote();
	await card.renote();
	card.showMenu();
	expect(mocks.popupMenu).toHaveBeenCalledOnce();
	close.resolve();
	await opening;
	card.showMenu();
	card.showMenu();
	expect(mocks.popupMenu).toHaveBeenCalledTimes(2);
});

test('repost shortcuts and compact menus follow live access changes', async () => {
	const card = mount({ compact: true });
	mocks.popupMenu.mockResolvedValue(undefined);
	expect(card.canRenote.value).toBe(true);
	card.appearNote.visibility = 'followers';
	expect(card.canRenote.value).toBe(false);
	await card.renote();
	expect(mocks.popupMenu).not.toHaveBeenCalled();
	card.showMenu();
	expect(mocks.popupMenu.mock.calls[0][0]).not.toContainEqual(expect.objectContaining({ text: i18n.ts._community.reposts }));
	card.appearNote.visibility = 'public';
	expect(card.canRenote.value).toBe(true);
	card.isDeleted.value = true;
	expect(card.canRenote.value).toBe(false);
});

test('only my own unrestricted follower thread can be reposted', () => {
	const card = mount();
	card.appearNote.visibility = 'followers';
	card.appearNote.userId = 'me';
	expect(card.canRenote.value).toBe(true);
	card.appearNote.audienceOwnerId = 'thread-author';
	expect(card.canRenote.value).toBe(false);
	card.appearNote.visibility = 'specified';
	expect(card.canRenote.value).toBe(false);
});

test('the repost detail menu does not link back to itself or duplicate the header share action', async () => {
	const source = note();
	source.user.host = null;
	const wrapper = { ...note('wrapper'), text: null, renoteId: source.id, renote: source, userId: 'me' };
	mocks.popupMenu.mockResolvedValue(undefined);
	await mount({ standalone: true, note: wrapper }).showRenoteMenu();
	expect(mocks.popupMenu.mock.calls[0][0]).toEqual([{ text: i18n.ts.unrenote }]);
	await mount({ note: wrapper }).showRenoteMenu();
	expect(mocks.popupMenu.mock.calls[1][0]).toContainEqual(expect.objectContaining({ to: '/notes/wrapper' }));
	expect(mocks.popupMenu.mock.calls[1][0]).toContainEqual({ text: i18n.ts.copyLinkRenote });
});

test('comments keep a repost submenu and a like shortcut when the footer already changes the emoji', async () => {
	const card = mount({ compact: true });
	card.$appearNote.myReaction = '🎉';
	mocks.popupMenu.mockResolvedValue(undefined);
	card.showMenu();
	const menu = mocks.popupMenu.mock.calls[0][0];
	expect(menu).toEqual([
		expect.objectContaining({ text: i18n.ts._community.like }),
		expect.objectContaining({ type: 'parent', text: i18n.ts._community.reposts }),
	]);
	card.clickLike(new MouseEvent('click'));
	await Promise.resolve();
	expect(mocks.pick).toHaveBeenCalledOnce();
	expect(mocks.submit).not.toHaveBeenCalled();
});
