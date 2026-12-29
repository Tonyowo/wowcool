/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { $i } from '@/i.js';
import { instance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import type { NoteAction } from '@/utility/note-return.js';
import { setLoginNote } from '@/utility/note-return.js';
import { popupAsyncWithDialog } from '@/os.js';

export type OpenOnRemoteOptions = {
	/**
	 * 外部のMisskey Webで特定のパスを開く
	 */
	type: 'web';

	/**
	 * 内部パス（例: `/settings`）
	 */
	path: string;
} | {
	/**
	 * 外部のMisskey Webで照会する
	 */
	type: 'lookup';

	/**
	 * 照会したいエンティティのURL
	 *
	 * （例: `https://misskey.example.com/notes/abcdexxxxyz`）
	 */
	url: string;
} | {
	/**
	 * 外部のMisskeyでノートする
	 */
	type: 'share';

	/**
	 * `/share` ページに渡すクエリストリング
	 *
	 * @see https://go.misskey-hub.net/spec/share/
	 */
	params: Record<string, string>;
};

let authOpen = false;

type AuthOptions = {
	trigger?: EventTarget | null;
	path?: string;
	noteId?: string;
	action?: NoteAction;
	message?: string;
	openOnRemote?: OpenOnRemoteOptions;
};

export async function pleaseLogin(opts: AuthOptions = {}): Promise<boolean> {
	if ($i != null) return true;

	const openOnRemote = instance.federation !== 'none' ? opts.openOnRemote : undefined;
	await openAuth('signin', {
		...opts,
		openOnRemote,
		message: opts.message ?? (openOnRemote ? i18n.ts.signinOrContinueOnRemote : i18n.ts.signinRequired),
	});
	return false;
}

async function openAuth(initialPage: 'signin' | 'signup', opts: AuthOptions) {
	// Claim the dialog and its return destination before the lazy import resolves.
	if (authOpen) return;
	authOpen = true;
	setLoginNote(opts.noteId, opts.action);
	try {
		const opener = opts.trigger instanceof HTMLElement ? opts.trigger : window.document.activeElement;
		const { dispose } = await popupAsyncWithDialog(import('@/components/MkSigninDialog.vue').then(x => x.default), {
			autoSet: true,
			returnFocusTo: opener instanceof HTMLElement ? opener : null,
			initialPage,
			message: opts.message,
			openOnRemote: opts.openOnRemote,
		}, {
			cancelled: () => {
				setLoginNote();
				if (opts.path) window.location.href = opts.path;
			},
			closed: () => {
				authOpen = false;
				dispose();
			},
		});
	} catch {
		// popupAsyncWithDialog already displays the load error.
		authOpen = false;
		setLoginNote();
	}
}

export async function signin(event?: Event) {
	await openAuth('signin', { trigger: event?.currentTarget });
}

export async function signup(event?: Event) {
	await openAuth('signup', { trigger: event?.currentTarget });
}
