/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// A pasted account can name another server. Only search the existing user index.
export function parseUserFilter(value: string, localHost: string) {
	const parts = /^@?([^@\s]+)@([^@\s/?#]+)$/u.exec(value.trim());
	if (!parts) return null;
	const hostname = parts[2].toLowerCase();
	const local = hostname === localHost.toLowerCase();
	return { username: parts[1], hostname: local ? '' : hostname, origin: local ? 'local' as const : 'remote' as const };
}
