/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export function isSetupEntry(path: string): boolean {
	return ['/', '/explore', '/timeline'].includes(path);
}

// Fold only the full-width equivalents of characters allowed in a local username.
export function normalizeUsernameWidth(value: string): string {
	return value.replace(/[Ａ-Ｚａ-ｚ０-９＿]/gu, char => char.normalize('NFKC'));
}

// Only fold separators in a single email address, never the mailbox or an @handle.
function normalizeEmailSeparators(value: string): string {
	const parts = value.split(/[@＠]/u);
	if (parts.length !== 2 || !parts[0]) return value;
	return parts[0] + '@' + parts[1].replace(/[．。]/gu, '.');
}

// Capture before v-model and native email validation. Vue replays input on compositionend.
export function normalizeEmailInput(event: Event): void {
	const input = event.target;
	if (!(input instanceof HTMLInputElement) || (event instanceof InputEvent && event.isComposing)) return;
	const value = normalizeEmailSeparators(input.value);
	if (value === input.value) return;
	const { selectionStart, selectionEnd, selectionDirection } = input;
	input.value = value;
	if (selectionStart != null && selectionEnd != null) input.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? 'none');
}

export function normalizeSigninIdentifier(input: string): string {
	const value = normalizeEmailSeparators(input.trim());
	const username = normalizeUsernameWidth(value.replace(/^[@＠]/u, ''));
	return /^[a-zA-Z0-9_]{1,20}$/.test(username) ? username : value;
}

export function signupIssue(status: number | undefined, inviteOnly: boolean) {
	if (status == null) return 'network';
	if (status === 429) return 'limit';
	if (status === 400 && inviteOnly) return 'invalid';
	return 'signupError';
}
