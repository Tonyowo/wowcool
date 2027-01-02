/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, it } from 'vitest';
import { isSetupEntry, normalizeEmailInput, normalizeSigninIdentifier, signupIssue } from '@/utility/first-steps.js';

describe('first visit', () => {
	it('defers setup until browsing', () => {
		for (const path of ['/', '/explore', '/timeline']) expect(isSetupEntry(path)).toBe(true);
		for (const path of ['/notes/1', '/settings', '/reset-password', '/gallery/1', '/chat']) expect(isSetupEntry(path)).toBe(false);
	});

	it('accepts pasted local handles without rewriting email addresses or remote handles', () => {
		expect(normalizeSigninIdentifier(' @A_b12 ')).toBe('A_b12');
		expect(normalizeSigninIdentifier(' ＠Ａ＿ｂ１２ ')).toBe('A_b12');
		expect(normalizeSigninIdentifier('Ａlice')).toBe('Alice');
		expect(normalizeSigninIdentifier('Ａlice@example.org')).toBe('Ａlice@example.org');
		expect(normalizeSigninIdentifier('＠①')).toBe('＠①');
		expect(normalizeSigninIdentifier(' a+b@example.org ')).toBe('a+b@example.org');
		expect(normalizeSigninIdentifier('@a@example.org')).toBe('@a@example.org');
	});

	it('normalizes Chinese keyboard separators without folding the mailbox or a remote handle', () => {
		expect(normalizeSigninIdentifier(' Ａlice．a+b＠example。org ')).toBe('Ａlice．a+b@example.org');
		expect(normalizeSigninIdentifier('alice@example．org')).toBe('alice@example.org');
		expect(normalizeSigninIdentifier('@alice＠example．org')).toBe('@alice＠example．org');
	});

	it('waits for IME commit and keeps the cursor when correcting separators', () => {
		const field = document.createElement('input');
		field.addEventListener('input', normalizeEmailInput);
		field.value = 'rain＠example。org';
		field.setSelectionRange(5, 5);
		field.dispatchEvent(new InputEvent('input', { isComposing: true }));
		expect(field.value).toBe('rain＠example。org');
		field.dispatchEvent(new Event('input'));
		expect(field.value).toBe('rain@example.org');
		expect(field.selectionStart).toBe(5);
	});

	it('keeps retry advice specific to the registration failure', () => {
		expect(signupIssue(undefined, true)).toBe('network');
		expect(signupIssue(429, true)).toBe('limit');
		expect(signupIssue(400, true)).toBe('invalid');
		expect(signupIssue(400, false)).toBe('signupError');
		expect(signupIssue(500, true)).toBe('signupError');
	});
});
