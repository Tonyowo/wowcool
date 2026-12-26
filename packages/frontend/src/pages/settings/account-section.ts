/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';

// Both the lazy route's placeholder and the loaded panel use this allowlist.
export function accountSection(path: string | undefined, section: unknown) {
	if (!section) return undefined;
	if (path === '/security') {
		const labels = i18n.ts._communityAccount;
		const title = section === 'password' ? i18n.ts.changePassword : section === 'twofa' ? labels.twofa : section === 'keys' ? labels.keys : undefined;
		if (title) return { title, parentPath: '/settings/security' } as const;
	}
	if (path === '/mute-block') {
		const labels = i18n.ts._communityProtection;
		const entry = [
			{ id: 'words', title: labels.words },
			{ id: 'muted', title: labels.muted },
			{ id: 'blocked', title: labels.blocked },
			{ id: 'hidden', title: i18n.ts._communitySafety.manage },
			{ id: 'hard', title: labels.hard },
			{ id: 'renotes', title: labels.renotes },
			{ id: 'emoji', title: i18n.ts.emojiMute },
			...instance.federation !== 'none' ? [{ id: 'instance', title: i18n.ts.instanceMute }] : [],
		].find(item => item.id === section);
		if (entry) return { title: entry.title, parentPath: '/settings/mute-block' } as const;
	}
	return undefined;
}
