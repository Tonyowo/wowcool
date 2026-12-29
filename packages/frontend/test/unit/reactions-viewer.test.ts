/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { ref } from 'vue';
import MkReactionsViewer from '@/components/MkReactionsViewer.vue';

const mocks = vi.hoisted(() => ({
	submit: vi.fn(), popup: vi.fn(), api: vi.fn(),
	tooltip: vi.fn(),
}));
vi.mock('@/i.js', () => ({ $i: { id: 'me' } }));
vi.mock('@/os.js', () => ({ popup: mocks.popup }));
vi.mock('@/composables/use-note-reaction.js', () => ({ useNoteReaction: () => ({ submit: mocks.submit, likePending: ref(false) }) }));
vi.mock('@/composables/use-tooltip.js', () => ({ useTooltip: mocks.tooltip }));
vi.mock('@/custom-emojis.js', () => ({ customEmojisMap: new Map() }));
vi.mock('@/preferences.js', () => ({ prefer: { s: { animation: false } } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/utility/please-login.js', () => ({ pleaseLogin: vi.fn() }));
vi.mock('@/components/MkReactionIcon.vue', () => ({ default: { props: ['reaction'], template: '<span>{{ reaction }}</span>' } }));
vi.mock('@/components/MkReactionEffect.vue', () => ({ default: {} }));
vi.mock('@/components/MkReactionsViewer.details.vue', () => ({ default: {} }));
vi.mock('@/components/MkCustomEmojiDetailedDialog.vue', () => ({ default: {} }));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

function renderRow(reactions: Record<string, number>, myReaction: string | null) {
	return render(MkReactionsViewer, {
		props: { noteId: 'post', reactions, reactionEmojis: {}, myReaction, maxNumber: 3 },
		slots: { more: '<a>More</a>' },
		global: { directives: { ripple: {} } },
	});
}

test('only shows the more link for hidden reactions, including when my emoji is outside the first three', async () => {
	const view = renderRow({ '🎉': 5, '✨': 3, '🥰': 2, '🥳': 1, '🤣': 0 }, '🥳');
	expect(view.getAllByRole('button')).toHaveLength(4);
	expect(view.queryByText('More')).toBeNull();
	await view.rerender({ myReaction: '🎉' });
	expect(view.getAllByRole('button')).toHaveLength(3);
	expect(view.queryByText('More')).not.toBeNull();
});

test('a removed custom emoji can be undone but cannot be newly added', async () => {
	const view = renderRow({ ':removed@.:': 2 }, ':removed@.:');
	const chip = view.getByRole('button');
	expect(chip.getAttribute('aria-pressed')).toBe('true');
	await fireEvent.click(chip);
	expect(mocks.submit).toHaveBeenCalledExactlyOnceWith(':removed@.:', undefined);
	await view.rerender({ myReaction: null });
	expect(chip.getAttribute('aria-disabled')).toBe('true');
	await fireEvent.click(chip);
	expect(mocks.submit).toHaveBeenCalledOnce();
});

test('hover failure or moving away before a slow response never opens a stale tooltip', async () => {
	const view = renderRow({ '🎉': 2 }, null);
	const button = view.getByRole('button');
	const rects = vi.spyOn(button, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 36, 32)] as unknown as DOMRectList);
	const show = mocks.tooltip.mock.calls[0][1];
	const showing = ref(true);
	mocks.popup.mockReturnValue({ dispose: vi.fn() });
	mocks.api.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue([{ user: { id: 'reader' } }]);
	await show(showing);
	const request = show(showing);
	showing.value = false;
	await request;
	expect(mocks.popup).not.toHaveBeenCalled();
	showing.value = true;
	const hidden = show(showing);
	rects.mockReturnValueOnce([] as unknown as DOMRectList);
	await hidden;
	expect(mocks.popup).not.toHaveBeenCalled();
	await show(showing);
	expect(mocks.popup).toHaveBeenCalledOnce();
});
