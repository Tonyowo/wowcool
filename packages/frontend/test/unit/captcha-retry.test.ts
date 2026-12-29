/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import Captcha from '@/components/MkCaptcha.vue';
import { i18n } from '@/i18n.js';

vi.mock('@/store.js', () => ({ store: { s: { darkMode: false } } }));

beforeEach(() => {
	// Dispatch load/error explicitly instead of asking the DOM shim to fetch an SDK.
	vi.spyOn(HTMLScriptElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLScriptElement) {
		this.type = 'text/plain';
	});
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	window.document.querySelectorAll('script[id^="script-"]').forEach(script => script.remove());
});

function setup(provider: 'turnstile' | 'hcaptcha' | 'recaptcha' | 'mcaptcha' | 'testcaptcha' = 'turnstile') {
	return render(Captcha, {
		container: provider === 'mcaptcha' || provider === 'testcaptcha' ? window.document.createElement('div') : undefined,
		props: { provider, sitekey: 'example', instanceUrl: 'https://captcha.example.org/' },
		global: { stubs: { MkEllipsis: true } },
	});
}

test('a failed script is removed and a shared retry renders only live widgets', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('ResizeObserver', undefined);
	const first = setup();
	const second = setup();
	const scripts = window.document.querySelectorAll('#script-turnstile');
	expect(scripts).toHaveLength(1);
	await fireEvent.error(scripts[0]);
	await vi.advanceTimersByTimeAsync(1);
	expect(scripts[0].isConnected).toBe(false);
	const retries = first.getAllByText(i18n.ts.retry);
	expect(retries).toHaveLength(2);
	await fireEvent.click(retries[0]);
	await fireEvent.click(retries[1]);
	first.unmount();
	expect(window.document.querySelectorAll('#script-turnstile')).toHaveLength(1);
	const sdk = { render: vi.fn(() => 'id'), remove: vi.fn() };
	vi.stubGlobal('turnstile', sdk);
	await fireEvent.load(window.document.getElementById('script-turnstile')!);
	await vi.advanceTimersByTimeAsync(1);
	expect(sdk.render).toHaveBeenCalledOnce();
	expect(second.queryByRole('alert')).toBeNull();
	second.unmount();
	expect(sdk.remove).toHaveBeenCalledWith('id');
});

test.each(['hcaptcha', 'recaptcha'] as const)('a stalled %s SDK can be retried without a reload', async provider => {
	vi.useFakeTimers();
	const page = setup(provider);
	await vi.advanceTimersByTimeAsync(15100);
	expect(window.document.getElementById('script-' + provider)).toBeNull();
	expect(page.getByRole('alert')).toBeTruthy();
});

test('a hidden signup form waits for its panel and clears a failed challenge before retry', async () => {
	vi.useFakeTimers();
	const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([] as unknown as DOMRectList);
	let resize!: () => void;
	vi.stubGlobal('ResizeObserver', class {
		constructor(fn: () => void) { resize = fn; }
		observe() {}
		disconnect() {}
	});
	let options!: { callback: (token: string) => void; 'error-callback': () => void };
	const sdk = { render: vi.fn((_el, config) => { options = config; return 'id'; }), remove: vi.fn() };
	vi.stubGlobal('turnstile', sdk);
	const page = setup();
	await vi.advanceTimersByTimeAsync(1);
	expect(sdk.render).not.toHaveBeenCalled();
	rects.mockReturnValue([new DOMRect()] as unknown as DOMRectList);
	resize();
	options.callback('ok');
	const previous = options;
	options['error-callback']();
	await vi.advanceTimersByTimeAsync(1);
	await fireEvent.click(page.getByText(i18n.ts.retry));
	await vi.advanceTimersByTimeAsync(1);
	previous.callback('stale');
	expect(page.emitted('update:modelValue')).toEqual([['ok'], [null]]);
	expect(sdk.render).toHaveBeenCalledTimes(2);
});

test('the local test challenge needs no third-party script', async () => {
	const page = setup('testcaptcha');
	await fireEvent.update(page.getByTestId('testcaptcha-input'), 'ai-chan-kawaii');
	await fireEvent.click(page.getByTestId('testcaptcha-submit'));
	expect(page.emitted('update:modelValue')).toEqual([['testcaptcha-passed']]);
	expect(window.document.getElementById('script-testcaptcha')).toBeNull();
});

test('each mCaptcha panel listens to its own iframe only', () => {
	const source = {} as Window;
	vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(source);
	const page = setup('mcaptcha');
	const frame = page.container.querySelector('iframe')!;
	const message = { origin: 'https://captcha.example.org', data: { token: 'ok' } };
	window.dispatchEvent(new MessageEvent('message', { ...message, source: window }));
	expect(page.emitted('update:modelValue')).toBeUndefined();
	window.dispatchEvent(new MessageEvent('message', { ...message, source: frame.contentWindow }));
	expect(page.emitted('update:modelValue')).toEqual([['ok']]);
});
