/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import Edit from '@/pages/gallery/edit.vue';

const { api, replace, deleted } = vi.hoisted(() => ({
	api: vi.fn(), replace: vi.fn(), deleted: vi.fn(),
}));
vi.mock('@/i.js', () => ({ $i: { id: 'creator' } }));
vi.mock('@/router.js', () => ({ useRouter: () => ({ replace }) }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/events.js', () => ({ useGlobalEvent: deleted }));
vi.mock('@/pages/gallery/edit.root.vue', () => ({ default: {
	props: ['post'], template: '<form>{{ post?.id ?? "new" }}</form>',
} }));

function open(postId?: string) {
	return render(Edit, { props: { postId }, global: { stubs: {
		MkLoading: true, MkError: { template: '<button @click="$emit(\'retry\')">retry</button>' },
	} } });
}

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('new work needs no fetch and only its creator can enter an existing editor', async () => {
	const view = open();
	expect(view.getByText('new')).toBeTruthy();
	expect(api).not.toHaveBeenCalled();
	api.mockResolvedValueOnce({ id: 'other', userId: 'another' });
	await view.rerender({ postId: 'other' });
	await waitFor(() => expect(replace).toHaveBeenCalledWith('/gallery/:postId', { params: { postId: 'other' } }));
	expect(view.container.querySelector('form')).toBeNull();
});

test('a late response cannot redirect another editor and deletion invalidates only the matching form', async () => {
	const previous = Promise.withResolvers<unknown>();
	api.mockReturnValueOnce(previous.promise).mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ id: 'own', userId: 'creator' });
	const view = open('other');
	await view.rerender({ postId: 'own' });
	await fireEvent.click(await view.findByText('retry'));
	await view.findByText('own');
	previous.resolve({ id: 'other', userId: 'another' });
	await previous.promise;
	expect(replace).not.toHaveBeenCalled();
	const remove = deleted.mock.calls[0][1];
	remove('creator', 'different');
	expect(view.getByText('own')).toBeTruthy();
	remove('creator', 'own');
	await waitFor(() => expect(view.container.querySelector('form')).toBeNull());
});
