/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { pleaseLogin, signin, signup } from '@/utility/please-login.js';

const { popup, target } = vi.hoisted(() => ({ popup: vi.fn(), target: vi.fn() }));
vi.mock('@/i.js', () => ({ $i: null }));
vi.mock('@/instance.js', () => ({ instance: { federation: 'none' } }));
vi.mock('@/os.js', () => ({ popupAsyncWithDialog: popup }));
vi.mock('@/utility/note-return.js', () => ({ setLoginNote: target }));
vi.mock('@/components/MkSigninDialog.vue', () => ({ default: {} }));

test('rapid guest clicks keep one dialog and the first destination until it closes', async () => {
	const trigger = document.createElement('button');
	const dispose = vi.fn();
	popup.mockResolvedValue({ dispose });
	await Promise.all([
		pleaseLogin({ noteId: 'first', trigger }),
		pleaseLogin({ noteId: 'second' }),
		signup(),
	]);
	expect(popup).toHaveBeenCalledOnce();
	expect(popup.mock.calls[0][1].returnFocusTo).toBe(trigger);
	expect(target).toHaveBeenCalledOnce();
	expect(target).toHaveBeenCalledWith('first', undefined);
	popup.mock.calls[0][2].cancelled();
	expect(target).toHaveBeenLastCalledWith();
	await signin();
	expect(popup).toHaveBeenCalledOnce();
	popup.mock.calls[0][2].closed();
	expect(dispose).toHaveBeenCalledOnce();
	popup.mockRejectedValueOnce(new Error('load failed'));
	await pleaseLogin({ noteId: 'third' });
	expect(target).toHaveBeenLastCalledWith();
	await signup();
	expect(popup).toHaveBeenCalledTimes(3);
	expect(popup.mock.calls[2][1].initialPage).toBe('signup');
	popup.mock.calls[2][2].closed();
});
