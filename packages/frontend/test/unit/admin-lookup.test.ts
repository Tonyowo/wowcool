/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, expect, test, vi } from 'vitest';
import { lookupFile, lookupUser } from '@/utility/admin-lookup.js';

const { inputText, misskeyApi, apiWithDialog, pageWindow, alert } = vi.hoisted(() => ({
	inputText: vi.fn(), misskeyApi: vi.fn(), apiWithDialog: vi.fn(), pageWindow: vi.fn(), alert: vi.fn(),
}));
vi.mock('@/os.js', () => ({ inputText, apiWithDialog, pageWindow, alert }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi }));

beforeEach(() => {
	vi.resetAllMocks();
});

test('a matching username opens exactly one user, even when it looks like an ID', async () => {
	inputText.mockResolvedValue({ result: '  abc123  ' });
	misskeyApi.mockResolvedValue({ id: 'first' });
	await lookupUser();
	expect(misskeyApi).toHaveBeenCalledTimes(1);
	expect(misskeyApi.mock.calls[0][1].username).toBe('abc123');
	expect(pageWindow).toHaveBeenCalledExactlyOnceWith('/admin/user/first');
});

test('a missing username falls back to ID, but a network failure does not', async () => {
	inputText.mockResolvedValue({ result: 'abc123' });
	misskeyApi.mockRejectedValueOnce({ code: 'NO_SUCH_USER' }).mockResolvedValueOnce({ id: 'abc123' });
	await lookupUser();
	expect(misskeyApi).toHaveBeenLastCalledWith('users/show', { userId: 'abc123' }, undefined, undefined);
	expect(pageWindow).toHaveBeenCalledExactlyOnceWith('/admin/user/abc123');
	misskeyApi.mockRejectedValueOnce(new Error());
	await lookupUser();
	expect(misskeyApi).toHaveBeenCalledTimes(3);
	expect(alert).toHaveBeenCalledTimes(1);
});

test('explicit accounts and blank input never fall back to ID', async () => {
	inputText.mockResolvedValueOnce({ result: '@alice' }).mockResolvedValueOnce({ result: '   ' });
	misskeyApi.mockRejectedValueOnce({ code: 'NO_SUCH_USER' });
	await lookupUser();
	await lookupUser();
	expect(misskeyApi).toHaveBeenCalledTimes(1);
	expect(alert).toHaveBeenCalledTimes(1);
	expect(pageWindow).not.toHaveBeenCalled();
});

test('pasted URLs are trimmed before choosing the file lookup method', async () => {
	inputText.mockResolvedValue({ result: ' https://example.test/image.png ' });
	apiWithDialog.mockResolvedValue({ id: 'file1' });
	await lookupFile();
	expect(apiWithDialog.mock.calls[0][1]).toEqual({ url: 'https://example.test/image.png' });
	expect(pageWindow).toHaveBeenCalledExactlyOnceWith('/admin/file/file1');
});

test('a late file result does not open a window after access is revoked', async () => {
	const controller = new AbortController();
	inputText.mockResolvedValue({ result: 'file1' });
	apiWithDialog.mockImplementationOnce(async () => {
		controller.abort();
		return { id: 'file1' };
	});
	await lookupFile(controller.signal);
	expect(apiWithDialog.mock.calls[0][4]).toBe(controller.signal);
	expect(pageWindow).not.toHaveBeenCalled();
});
