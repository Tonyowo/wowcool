/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import Form from '@/components/MkForgotPassword.form.vue';
import Signup from '@/pages/signup-complete.vue';
import Verify from '@/pages/verify-email.vue';
import { i18n } from '@/i18n.js';

const { api, login } = vi.hoisted(() => ({ api: vi.fn(), login: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/accounts.js', () => ({ login }));
vi.mock('@/i.js', () => ({ $i: null }));
vi.mock('@/router.js', () => ({ mainRouter: { replace: vi.fn() } }));
vi.mock('@/utility/please-login.js', () => ({ signin: vi.fn(), signup: vi.fn() }));
vi.mock('@/instance.js', () => ({ instance: { enableEmail: true } }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkGuestBackground.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/components/MkModalWindow.vue', () => ({ default: { template: '<div><slot/></div>' } }));
const global = { stubs: { teleport: true, MkEllipsis: true } };

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('recovery blocks double submits and retains the address for correction', async () => {
	const page = render(Form);
	const pending = Promise.withResolvers<void>();
	api.mockReturnValueOnce(pending.promise);
	await fireEvent.update(page.getByRole('textbox'), 'user@example.org');
	const form = page.container.querySelector('form')!;
	await fireEvent.submit(form);
	await fireEvent.submit(form);
	expect(api).toHaveBeenCalledTimes(1);
	pending.resolve();
	await fireEvent.click(await page.findByTestId('recover-edit'));
	expect(page.getByDisplayValue('user@example.org')).toBeTruthy();
});

test('reset preserves input on network loss and discards secrets on expiry', async () => {
	const page = render(Form, { props: { token: 'x'.repeat(64) } });
	const form = page.container.querySelector('form')!;
	for (const input of form.querySelectorAll('input')) await fireEvent.update(input, 'new secret');
	api.mockRejectedValueOnce(new TypeError('offline')).mockRejectedValueOnce({ code: 'INVALID_RESET_REQUEST' });
	await fireEvent.submit(form);
	expect(await page.findByText(i18n.ts._communityLayout.networkFailure)).toBeTruthy();
	expect(page.getAllByDisplayValue('new secret')).toHaveLength(2);
	await fireEvent.submit(form);
	expect((await page.findByText(i18n.ts._communityLayout.recoverTitle)).getAttribute('href')).toBe('/reset-password');
	expect(page.queryByDisplayValue('new secret')).toBeNull();
});

test('mail verification allows network retries but stops on invalid codes', async () => {
	const page = render(Verify, { props: { code: 'old' }, global });
	api.mockRejectedValueOnce(new TypeError('offline')).mockRejectedValueOnce({ code: 'NO_SUCH_CODE' });
	await fireEvent.submit(page.container.querySelector('form')!);
	expect(await page.findByText(i18n.ts._firstSteps.network)).toBeTruthy();
	await fireEvent.submit(page.container.querySelector('form')!);
	expect(await page.findByText(i18n.ts.emailVerificationFailedError)).toBeTruthy();
	expect(page.container.querySelector('form')).toBeNull();
	expect(page.getByText(i18n.ts.home)).toBeTruthy();
});

test('a confirmed registration cannot be resubmitted after automatic login fails', async () => {
	const page = render(Signup, { props: { code: 'valid' }, global });
	api.mockResolvedValueOnce({ i: 'test' });
	login.mockRejectedValueOnce(new TypeError('offline'));
	await fireEvent.submit(page.container.querySelector('form')!);
	expect(await page.findByRole('alert')).toBeTruthy();
	expect(login).toHaveBeenCalledTimes(1);
	expect(page.container.querySelector('form')).toBeNull();
	expect(page.getByText(i18n.ts.login)).toBeTruthy();
	expect(page.queryByText(i18n.ts._communityLayout.newAccount)).toBeNull();
});

test('switching verification links discards late success from the old code', async () => {
	const pending = Promise.withResolvers<void>();
	api.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(undefined);
	const page = render(Verify, { props: { code: 'old' }, global });
	await fireEvent.submit(page.container.querySelector('form')!);
	await page.rerender({ code: 'new' });
	pending.resolve();
	await fireEvent.submit(page.container.querySelector('form')!);
	expect(api.mock.calls.map(call => call[1].code)).toEqual(['old', 'new']);
	expect(await page.findByText(i18n.ts.home)).toBeTruthy();
});

test('a rejected signup link offers login and registration instead of asking to submit the same code again', async () => {
	const page = render(Signup, { props: { code: 'expired' }, global });
	api.mockRejectedValueOnce('Bad Request');
	await fireEvent.submit(page.container.querySelector('form')!);
	expect(await page.findByText(i18n.ts._communityLayout.signupExpired)).toBeTruthy();
	expect(page.container.querySelector('form')).toBeNull();
	expect(page.getByText(i18n.ts.login)).toBeTruthy();
	expect(page.getByText(i18n.ts._communityLayout.newAccount)).toBeTruthy();
	expect(login).not.toHaveBeenCalled();
});
