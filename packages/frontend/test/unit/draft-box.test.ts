/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, fireEvent } from '@testing-library/vue';
import { ref, nextTick } from 'vue';
import MkNoteDraftsList from '@/components/MkNoteDraftsList.vue';
import { i18n } from '@/i18n.js';
import { cleanPublishedDraft } from '@/utility/published-drafts.js';

const { api, reload, misskeyApi } = vi.hoisted(() => ({
	api: vi.fn().mockResolvedValue(undefined),
	reload: vi.fn(),
	misskeyApi: vi.fn(),
}));

const rows = ref<Record<string, unknown>[]>([]);
vi.mock('@/os.js', () => ({ apiWithDialog: api, confirm: vi.fn().mockResolvedValue({ canceled: false }) }));
vi.mock('@/instance.js', () => ({ instance: { federation: 'none' } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi }));
vi.mock('@/utility/paginator.js', () => ({ Paginator: class {
	items = rows;
	reload = reload;
	removeItem(id: string) {
		rows.value = rows.value.filter(row => row.id !== id);
	}
	updateItem(id: string, update: (row: Record<string, unknown>) => Record<string, unknown>) {
		rows.value = rows.value.map(row => row.id === id ? update(row) : row);
	}
} }));
vi.mock('@/utility/get-note-summary.js', () => ({ getNoteSummary: (draft: { text: string }) => draft.text }));
vi.mock('@/components/MkPagination.vue', () => ({ default: {
	props: ['paginator', 'withControl'],
	template: '<div :data-sort="withControl"><slot v-if="paginator.items.value.length" :items="paginator.items.value"/><slot v-else name="empty"/></div>',
} }));

const global = {
	stubs: {
		MkButton: { template: '<button><slot/></button>' },
		MkResult: { props: ['text'], template: '<span>{{ text }}</span>' },
		Mfm: { props: ['text'], template: '<span>{{ text }}</span>' },
		MkInfo: true, MkTime: true,
	},
	directives: { tooltip: {} },
} as const;

const draft = { id: 'd1', userId: 'author', text: 'summer', revision: 5, visibility: 'public' };

afterEach(() => {
	cleanup();
	rows.value = [];
	vi.clearAllMocks();
});

test.each([true, false])('empty list identifies the selected draft queue (scheduled: %s)', scheduled => {
	const view = render(MkNoteDraftsList, { props: { scheduled }, global });
	expect(view.getByText(scheduled ? i18n.ts._drafts.noScheduledPosts : i18n.ts._drafts.noDrafts)).toBeTruthy();
});

test('one draft offers direct editing without sorting, with filters retained if a larger list becomes empty', async () => {
	const view = render(MkNoteDraftsList, { props: { scheduled: false }, global });
	rows.value = [draft];
	await nextTick();
	expect(view.container.querySelector('[data-sort="false"]')).toBeTruthy();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.resume }));
	expect(view.emitted('restore')).toEqual([[draft, expect.any(MouseEvent)]]);
	rows.value.push({ ...draft, id: 'd2' });
	await nextTick();
	rows.value = [];
	await nextTick();
	expect(view.container.querySelector('[data-sort="true"]')).toBeTruthy();
});

test.each([{ cw: 'spoilers' }, { visibility: 'followers' }, { privateAudience: 'friends' }, { visibility: 'specified' }, { text: '$[replyVisible summer]' }])('cloud preview conceals protected content (%j)', change => {
	rows.value = [{ ...draft, ...change }];
	const view = render(MkNoteDraftsList, { props: { scheduled: false }, global });
	expect(view.container.textContent).not.toContain('summer');
	expect(view.getByText(i18n.ts._community.privateDraft)).toBeTruthy();
});

test('scheduled posts require cancellation before editing, with the original revision', async () => {
	rows.value = [{ ...draft, scheduledAt: 123, isActuallyScheduled: true }];
	const view = render(MkNoteDraftsList, { props: { scheduled: true }, global });
	expect(view.queryByRole('button', { name: i18n.ts._community.resume })).toBeNull();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._drafts.cancelSchedule }));
	expect(api).toHaveBeenCalledWith('notes/drafts/update', { draftId: 'd1', ifRevision: 5, scheduledAt: null, isActuallyScheduled: false });
});

test('publishing locks only the affected draft until cleanup finishes, including a save before publication', async () => {
	rows.value = [draft, { ...draft, id: 'd2', text: 'winter' }];
	const view = render(MkNoteDraftsList, { props: { scheduled: false }, global });
	const deletion = Promise.withResolvers<void>();
	misskeyApi.mockReturnValueOnce(deletion.promise);
	const pending = cleanPublishedDraft('author', 'd1', 6);
	await nextTick();
	const buttons = view.getAllByRole('button', { name: i18n.ts._community.resume });
	expect(buttons.map(button => button.hasAttribute('disabled'))).toEqual([true, false]);
	deletion.resolve();
	await pending;
	expect(view.queryByText('summer')).toBeNull();
	expect(view.getByText('winter')).toBeTruthy();
	expect(view.emitted('deleted')).toHaveLength(1);
});

test('a cleanup conflict fetches the newer cloud copy without removing it or decrementing the count', async () => {
	rows.value = [draft];
	const view = render(MkNoteDraftsList, { props: { scheduled: false }, global });
	const newer = { ...draft, revision: 6, text: 'winter' };
	misskeyApi.mockRejectedValueOnce({ code: 'DRAFT_CHANGED' }).mockResolvedValueOnce([newer]);
	await cleanPublishedDraft('author', 'd1', 5);
	expect(await view.findByText('winter')).toBeTruthy();
	expect(view.emitted('deleted')).toBeUndefined();
});

test('cleanup cannot remove another owner’s draft or a newer revision', async () => {
	rows.value = [draft];
	const view = render(MkNoteDraftsList, { props: { scheduled: false }, global });
	misskeyApi.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
	await cleanPublishedDraft('other', 'd1', 5);
	await cleanPublishedDraft('author', 'd1', 4);
	expect(view.getByText('summer')).toBeTruthy();
	expect(view.emitted('deleted')).toBeUndefined();
});
