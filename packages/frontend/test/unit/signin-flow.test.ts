/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import Signin from '@/components/MkSignin.vue';
import { login } from '@/accounts.js';
import { instance } from '@/instance.js';
import { i18n } from '@/i18n.js';

const { api, alert, auth, cancel } = vi.hoisted(() => ({
	api: vi.fn(), alert: vi.fn(), auth: vi.fn(), cancel: vi.fn(),
}));

vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/utility/show-suspended-dialog.js', () => ({ showSuspendedDialog: vi.fn() }));
vi.mock('@/accounts.js', () => ({ login: vi.fn(), getAccounts: async () => [] }));
vi.mock('@/os.js', () => ({ alert }));
vi.mock('@/instance.js', () => ({ instance: { federation: 'none', enableTestcaptcha: true } }));
vi.mock('@simplewebauthn/browser', () => ({
	startAuthentication: auth, browserSupportsWebAuthn: () => true, WebAuthnAbortService: { cancelCeremony: cancel },
}));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkInput.vue', () => ({ default: {
	props: ['modelValue', 'type'],
	methods: { focus(this: { $el: HTMLElement }) { this.$el.querySelector('input')?.focus(); } },
	template: `<div><input :type="type" :value="modelValue" @input="$emit('update:modelValue', $event.target.value); $emit('change', $event)"/><slot name="caption"/></div>`,
} }));
vi.mock('@/components/MkCaptcha.vue', () => ({ default: { template: '<span/>' } }));

const global = { stubs: { MkLoading: true, I18n: true, Mfm: true } };
const mount = () => render(Signin, { props: { initialUsername: 'alice' }, global });

afterEach(() => {
	cleanup();
	instance.enableTestcaptcha = true;
	vi.resetAllMocks();
});

test('server failures and timeouts do not report a nonexistent account or lose the identifier', async () => {
	api.mockRejectedValueOnce({ code: 'INTERNAL_ERROR' }).mockRejectedValueOnce({ name: 'TimeoutError' });
	const page = mount();
	const submit = page.getByTestId('signin-page-input-continue');
	await fireEvent.click(submit);
	await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.objectContaining({ text: i18n.ts.tryAgain })));
	await fireEvent.click(submit);
	await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.objectContaining({ text: i18n.ts._communityLayout.networkFailure })));
	expect(page.getByDisplayValue('alice')).toBeTruthy();
});

test('canceling a passkey prompt allows going back to the same identifier', async () => {
	api.mockResolvedValueOnce({ option: { challenge: 'first' }, context: 'one' });
	auth.mockRejectedValueOnce({ name: 'NotAllowedError' });
	const page = mount();
	await fireEvent.click(page.getByText(i18n.ts._communityLayout.passkeyLogin));
	await waitFor(() => expect(auth).toHaveBeenCalledOnce());
	await fireEvent.click(page.getByTestId('signin-back'));
	expect(page.getByDisplayValue('alice')).toBeTruthy();
	expect(alert).not.toHaveBeenCalled();
});

test('retry after dismissing a passkey prompt gets a new challenge and matching context', async () => {
	api.mockResolvedValueOnce({ option: { challenge: 'first' }, context: 'one' })
		.mockResolvedValueOnce({ option: { challenge: 'second' }, context: 'two' })
		.mockResolvedValueOnce({ signinResponse: { finished: true, i: 'test' } });
	auth.mockRejectedValueOnce({ name: 'NotAllowedError' }).mockResolvedValueOnce({ id: 'second-key' });
	const page = mount();
	await fireEvent.click(page.getByText(i18n.ts._communityLayout.passkeyLogin));
	await waitFor(() => expect((page.getByText(i18n.ts.retry) as HTMLButtonElement).disabled).toBe(false));
	await fireEvent.click(page.getByText(i18n.ts.retry));
	await waitFor(() => expect(page.emitted().login).toHaveLength(1));
	expect(auth.mock.calls.map(call => call[0].optionsJSON.challenge)).toEqual(['first', 'second']);
	expect(api.mock.calls.map(call => call[1])).toEqual([{}, {}, { credential: { id: 'second-key' }, context: 'two' }]);
	expect(alert).not.toHaveBeenCalled();
});

test.each(['932c904e-9460-45b7-9ce6-7ed33be7eb2c', '2d16e51c-007b-4edd-afd2-f7dd02c947f6'])('a rejected or expired passwordless challenge is not a password error (%s)', async id => {
	api.mockResolvedValueOnce({ option: { challenge: 'first' }, context: 'one' }).mockRejectedValueOnce({ id });
	auth.mockResolvedValueOnce({ id: 'first-key' });
	const page = mount();
	await fireEvent.click(page.getByText(i18n.ts._communityLayout.passkeyLogin));
	await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.objectContaining({ text: i18n.ts.passkeyVerificationFailed })));
	expect(page.getByDisplayValue('alice')).toBeTruthy();
	expect(api).toHaveBeenCalledTimes(2);
});

test.each([{ id: '93b86c4b-72f9-40eb-9815-798928603d1e' }, { name: 'TimeoutError' }])('a failed second factor never retries a consumed challenge (%o)', async error => {
	const retry = Promise.withResolvers<object>();
	api.mockResolvedValueOnce({ next: 'password' })
		.mockResolvedValueOnce({ next: 'passkey', authRequest: { challenge: 'first' } })
		.mockRejectedValueOnce(error)
		.mockReturnValueOnce(retry.promise)
		.mockResolvedValueOnce({ finished: true, i: 'test' });
	auth.mockResolvedValueOnce({ id: 'first-key' }).mockResolvedValueOnce({ id: 'second-key' });
	const page = mount();
	await fireEvent.click(page.getByTestId('signin-page-input-continue'));
	const form = (await page.findByTestId('signin-page-password')).querySelector('form')!;
	await fireEvent.update(form.querySelector('input[type=password]')!, 'test');
	await fireEvent.submit(form);
	await waitFor(() => expect(alert).toHaveBeenCalledOnce());
	expect(api).toHaveBeenCalledTimes(3);
	const button = page.getByText(i18n.ts.retry);
	await fireEvent.click(button);
	await fireEvent.click(button);
	expect(api).toHaveBeenCalledTimes(4);
	expect(api.mock.calls[3].slice(0, 2)).toEqual(['signin-flow', { username: 'alice', password: 'test' }]);
	expect(auth).toHaveBeenCalledOnce();
	retry.resolve({ next: 'passkey', authRequest: { challenge: 'second' } });
	await waitFor(() => expect(page.emitted().login).toHaveLength(1));
	expect(auth.mock.calls.map(call => call[0].optionsJSON.challenge)).toEqual(['first', 'second']);
	expect(api.mock.calls[4][1].credential).toEqual({ id: 'second-key' });
});

test('after canceling a second-factor prompt a one-time code still works', async () => {
	api.mockResolvedValueOnce({ next: 'password' })
		.mockResolvedValueOnce({ next: 'passkey', authRequest: { challenge: 'first' } })
		.mockResolvedValueOnce({ finished: true, i: 'test' });
	auth.mockRejectedValueOnce({ name: 'NotAllowedError' });
	const page = mount();
	await fireEvent.click(page.getByTestId('signin-page-input-continue'));
	const form = (await page.findByTestId('signin-page-password')).querySelector('form')!;
	await fireEvent.update(form.querySelector('input[type=password]')!, 'test');
	await fireEvent.submit(form);
	await waitFor(() => expect((page.getByText(i18n.ts.useTotp) as HTMLButtonElement).disabled).toBe(false));
	await fireEvent.click(page.getByText(i18n.ts.useTotp));
	const token = (await page.findByText(i18n.ts.useBackupCode)).closest('form')!;
	await fireEvent.update(token.querySelector('input')!, '123456');
	await fireEvent.submit(token);
	await waitFor(() => expect(page.emitted().login).toHaveLength(1));
	expect(api.mock.calls[2][1]).toEqual({ username: 'alice', password: 'test', token: '123456' });
	expect(alert).not.toHaveBeenCalled();
});

test('back cancels a pending browser prompt and ignores late results', async () => {
	const pending = Promise.withResolvers<object>();
	api.mockResolvedValueOnce({ option: { challenge: 'first' }, context: 'one' });
	auth.mockReturnValueOnce(pending.promise);
	const page = mount();
	await fireEvent.click(page.getByText(i18n.ts._communityLayout.passkeyLogin));
	await waitFor(() => expect(auth).toHaveBeenCalledOnce());
	await fireEvent.click(page.getByTestId('signin-back'));
	expect(cancel).toHaveBeenCalledOnce();
	pending.resolve({});
	await pending.promise;
	expect(api).toHaveBeenCalledOnce();
});

test('repeated submissions of a password or one-time code only send one request per step', async () => {
	const pw = Promise.withResolvers<object>();
	const otp = Promise.withResolvers<object>();
	api.mockResolvedValueOnce({ next: 'password' }).mockReturnValueOnce(pw.promise).mockReturnValueOnce(otp.promise);
	const page = mount();
	await fireEvent.click(page.getByTestId('signin-page-input-continue'));
	const form = (await page.findByTestId('signin-page-password')).querySelector('form')!;
	await fireEvent.update(form.querySelector('input[type=password]')!, 'test');
	await fireEvent.submit(form);
	await fireEvent.submit(form);
	expect(api).toHaveBeenCalledTimes(2);
	pw.resolve({ next: 'totp' });
	const token = (await page.findByText(i18n.ts.useBackupCode)).closest('form')!;
	await fireEvent.update(token.querySelector('input')!, '123456');
	await fireEvent.submit(token);
	await fireEvent.submit(token);
	expect(api).toHaveBeenCalledTimes(3);
	otp.resolve({ finished: true });
	await waitFor(() => expect(page.emitted().login).toHaveLength(1));
});

test('an interrupted account lookup keeps the login form open and allows retry', async () => {
	const page = render(Signin, { props: { autoSet: true, initialUsername: 'alice' }, global });
	api.mockResolvedValue({ finished: true, i: 'test' });
	vi.mocked(login).mockRejectedValueOnce(new TypeError('offline'));
	await fireEvent.click(page.getByTestId('signin-page-input-continue'));
	await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.objectContaining({ text: i18n.ts._communityLayout.networkFailure })));
	expect(page.emitted().login).toBeUndefined();
	await fireEvent.click(page.getByTestId('signin-page-input-continue'));
	await waitFor(() => expect(page.emitted().login).toHaveLength(1));
});

test('recovery reuses only a typed email, never a username or @handle', async () => {
	const page = render(Signin, { props: { inlineRecovery: true }, global });
	const identifier = page.container.querySelector('input')!;
	for (const value of ['alice', '@alice', 'alice@example.org']) {
		await fireEvent.update(identifier, value);
		await fireEvent.click(page.getByTestId('signin-recover'));
	}
	expect(page.emitted<unknown[]>('recover').map(args => args[1])).toEqual(['', '', 'alice@example.org']);
});

test.each([false, true])('a rejected password clears only that field and lets the user retry in place (separate password step: %s)', async separate => {
	instance.enableTestcaptcha = separate;
	const page = mount();
	if (separate) {
		api.mockResolvedValueOnce({ next: 'password' });
		await fireEvent.click(page.getByTestId('signin-page-input-continue'));
	}
	const field = (await page.findByTestId('signin-password')).querySelector('input')!;
	const form = field.closest('form')!;
	api.mockRejectedValueOnce({ id: '932c904e-9460-45b7-9ce6-7ed33be7eb2c' })
		.mockRejectedValueOnce({ name: 'TimeoutError' });
	await fireEvent.update(field, 'wrong');
	await fireEvent.submit(form);
	await waitFor(() => expect(page.getByRole('alert').textContent).toBe(i18n.ts.incorrectPassword));
	expect(alert).not.toHaveBeenCalled();
	expect(field.value).toBe('');
	expect(document.activeElement).toBe(field);
	await fireEvent.update(field, 'retry');
	expect(page.queryByRole('alert')).toBeNull();
	await fireEvent.submit(form);
	await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.objectContaining({ text: i18n.ts._communityLayout.networkFailure })));
	expect(field.value).toBe('retry');
	expect(api.mock.lastCall?.[1]).toMatchObject({ username: 'alice', password: 'retry' });
});
