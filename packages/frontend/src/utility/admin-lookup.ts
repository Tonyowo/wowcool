/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as Misskey from 'misskey-js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';

export async function lookupUser(signal?: AbortSignal) {
	const { canceled, result } = await os.inputText({
		signal,
		title: i18n.ts.usernameOrUserId,
	});
	if (signal?.aborted || canceled || !result?.trim()) return;
	const query = result.trim();
	try {
		// A username can also look like an ID. Never open two accounts for a single action.
		const user = await misskeyApi('users/show', Misskey.acct.parse(query), undefined, signal).catch(error => {
			if (signal?.aborted || query.includes('@') || !['NO_SUCH_USER', 'INVALID_PARAM'].includes(error?.code)) throw error;
			return misskeyApi('users/show', { userId: query }, undefined, signal);
		});
		if (!signal?.aborted) os.pageWindow(`/admin/user/${user.id}`);
	} catch (error) {
		if (signal?.aborted) return;
		const missing = error instanceof Object && 'code' in error && (error.code === 'NO_SUCH_USER' || error.code === 'INVALID_PARAM');
		await os.alert({ type: 'error', text: missing ? i18n.ts.noSuchUser : i18n.ts.somethingHappened });
	}
}

export async function lookupUserByEmail(signal?: AbortSignal) {
	const { canceled, result } = await os.inputText({
		signal,
		title: i18n.ts.emailAddress,
		type: 'email',
	});
	if (signal?.aborted || canceled || !result?.trim()) return;

	await os.apiWithDialog('admin/accounts/find-by-email', { email: result.trim() }, undefined, {
		'cb865949-8af5-4062-a88c-ef55e8786d1d': {
			text: i18n.ts.noSuchUser,
		},
	}, signal).then(user => {
		if (!signal?.aborted) os.pageWindow(`/admin/user/${user.id}`);
	}, () => undefined);
}

export async function lookupFile(signal?: AbortSignal) {
	const { canceled, result: q } = await os.inputText({
		signal,
		title: i18n.ts.fileIdOrUrl,
		minLength: 1,
	});
	if (signal?.aborted || canceled || !q.trim()) return;
	const query = q.trim();
	await os.apiWithDialog('admin/drive/show-file', /^https?:\/\//i.test(query) ? { url: query } : { fileId: query }, undefined, {
		'caf3ca38-c6e5-472e-a30c-b05377dcc240': { text: i18n.ts.notFound },
	}, signal).then(file => {
		if (!signal?.aborted) os.pageWindow(`/admin/file/${file.id}`);
	}, () => undefined);
}
