/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import Form from '@/components/MkSignupDialog.form.vue';
import Rules from '@/components/MkSignupDialog.rules.vue';
import { i18n } from '@/i18n.js';

const { api, alert, instance } = vi.hoisted(() => ({
	api: vi.fn(),
	alert: vi.fn(),
	instance: { emailRequiredForSignup: true, disableRegistration: false, serverRules: ['Be kind'], tosUrl: '/terms', privacyPolicyUrl: '/privacy' },
}));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/utility/autocomplete.js', () => ({}));
vi.mock('@/os.js', () => ({ alert }));
vi.mock('@/accounts.js', () => ({ login: vi.fn() }));
vi.mock('@/instance.js', () => ({ instance }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkCaptcha.vue', () => ({ default: { template: '<div/>' } }));

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

function setup() {
	vi.useFakeTimers();
	api.mockResolvedValue({ available: true });
	const fetch = vi.fn();
	vi.stubGlobal('fetch', fetch);
	const view = render(Form, { global: { stubs: { MkLoading: true } } });
	const input = (name: string) => view.getByTestId('signup-' + name).querySelector('input')!;
	const fill = async () => {
		await fireEvent.update(input('username'), 'alice');
		await fireEvent.update(input('email'), 'alice@example.org');
		await fireEvent.update(input('password'), 'pw');
		await fireEvent.update(input('password-retype'), 'pw');
		await vi.advanceTimersByTimeAsync(500);
	};
	return { ...view, fetch, fill, input, submit: view.getByTestId('signup-submit') as HTMLButtonElement };
}

test('only local usernames fold full-width characters after composition and retain the caret', async () => {
	const page = setup();
	const field = page.input('username');
	field.value = 'Ａｏｉ＿１２';
	field.setSelectionRange(2, 2);
	await fireEvent.compositionStart(field);
	await fireEvent.input(field, { isComposing: true });
	expect(field.value).toBe('Ａｏｉ＿１２');
	await fireEvent.compositionEnd(field);
	await vi.advanceTimersByTimeAsync(500);
	expect(field.value).toBe('Aoi_12');
	expect(field.selectionStart).toBe(2);
	expect(api.mock.calls.filter(([path]) => path === 'username/available').map(([, data]) => data.username)).toEqual(['Aoi_12']);
	await fireEvent.update(page.input('nickname'), 'Ａｏｉ');
	expect(page.input('nickname').value).toBe('Ａｏｉ');
});

test('a replaced email invalidates the previous check immediately and recovers from a timeout', async () => {
	const page = setup();
	await page.fill();
	expect(page.submit.disabled).toBe(false);
	const slow = Promise.withResolvers<{ available: boolean }>();
	api.mockReturnValueOnce(slow.promise);
	await fireEvent.update(page.input('email'), 'new@example.org');
	expect(page.submit.disabled).toBe(true);
	await vi.advanceTimersByTimeAsync(16000);
	await fireEvent.click(page.getByText(i18n.ts.retry));
	await vi.advanceTimersByTimeAsync(1);
	expect(page.submit.disabled).toBe(false);
	slow.resolve({ available: false });
	await vi.advanceTimersByTimeAsync(1);
	expect(page.submit.disabled).toBe(false);
});

test('a gateway response cannot report a sent email or leave signup locked', async () => {
	const page = setup();
	await page.fill();
	page.fetch.mockResolvedValueOnce(new Response('<html>offline</html>'));
	await fireEvent.submit(page.container.querySelector('form')!);
	await vi.advanceTimersByTimeAsync(1);
	expect(page.emitted('signupEmailPending')).toBeUndefined();
	expect(page.emitted('signup')).toBeUndefined();
	expect(page.submit.disabled).toBe(false);
	expect(alert).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
	page.fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
	await fireEvent.submit(page.container.querySelector('form')!);
	await vi.advanceTimersByTimeAsync(1);
	expect(page.emitted('signupEmailPending')).toHaveLength(1);
});

test('concurrent submissions are blocked and late username conflicts invalidate the field', async () => {
	const page = setup();
	await page.fill();
	const pending = Promise.withResolvers<Response>();
	page.fetch.mockReturnValueOnce(pending.promise);
	const form = page.container.querySelector('form')!;
	await fireEvent.submit(form);
	await fireEvent.submit(form);
	expect(page.fetch).toHaveBeenCalledTimes(1);
	pending.resolve(Response.json({ message: 'DUPLICATED_USERNAME' }, { status: 400 }));
	await vi.advanceTimersByTimeAsync(1);
	expect(page.getByText(i18n.ts._firstSteps.unavailable)).toBeTruthy();
	expect(page.submit.disabled).toBe(true);
	await fireEvent.update(page.input('username'), 'alice2');
	await vi.advanceTimersByTimeAsync(350);
	expect(page.submit.disabled).toBe(false);
});

test('committed Chinese nicknames and agreement switches survive validation without a second submission', async () => {
	const rules = render(Rules);
	const proceed = rules.getByTestId('signup-rules-continue') as HTMLButtonElement;
	const [community, legal] = rules.getAllByRole('switch');
	expect(proceed.disabled).toBe(true);
	await fireEvent.click(community);
	expect(proceed.disabled).toBe(true);
	await fireEvent.click(legal);
	expect(proceed.disabled).toBe(false);
	await fireEvent.click(proceed);
	expect(rules.emitted('done')).toHaveLength(1);
	rules.unmount();

	const page = setup();
	await page.fill();
	const name = page.input('nickname');
	await fireEvent.compositionStart(name);
	await fireEvent.update(name, 'feng');
	await fireEvent.update(name, '风铃');
	await fireEvent.compositionEnd(name);
	expect(page.fetch).not.toHaveBeenCalled();
	page.fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
	await fireEvent.submit(page.container.querySelector('form')!);
	await vi.advanceTimersByTimeAsync(1);
	expect(JSON.parse(page.fetch.mock.calls[0][1].body).name).toBe('风铃');
});

test('a pasted local handle works like sign-in without submitting an address or a remote handle as a username', async () => {
	const page = setup();
	const field = page.input('username');
	field.value = '　＠Ａｏｉ＿１２　';
	field.setSelectionRange(3, 6, 'backward');
	await fireEvent.input(field);
	expect(field.value).toBe('Aoi_12');
	expect([field.selectionStart, field.selectionEnd, field.selectionDirection]).toEqual([1, 4, 'backward']);
	await vi.advanceTimersByTimeAsync(500);
	expect(api.mock.lastCall?.[1]).toEqual({ username: 'Aoi_12' });
	for (const value of ['alice@example.org', '@alice@example.org', '@@alice', 'a b']) {
		await fireEvent.update(field, value);
		await vi.advanceTimersByTimeAsync(500);
		expect(field.value).toBe(value);
	}
	expect(api).toHaveBeenCalledOnce();
});
