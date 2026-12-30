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

export function normalizeSigninIdentifier(input: string): string {
	const value = input.trim();
	const username = normalizeUsernameWidth(value.replace(/^[@＠]/u, ''));
	return /^[a-zA-Z0-9_]{1,20}$/.test(username) ? username : value;
}

export function signupIssue(status: number | undefined, inviteOnly: boolean) {
	if (status == null) return 'network';
	if (status === 429) return 'limit';
	if (status === 400 && inviteOnly) return 'invalid';
	return 'signupError';
}
