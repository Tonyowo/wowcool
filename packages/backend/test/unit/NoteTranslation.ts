/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test, vi } from 'vitest';
import Translate from '@/server/api/endpoints/notes/translate.js';
import type { MiLocalUser } from '@/models/User.js';

describe('note translation', () => {
	function translate(targetLang: string, isHidden = false) {
		const send = vi.fn().mockResolvedValue({ json: async () => ({ translations: [{ text: '翻譯', detected_source_language: 'JA' }] }) });
		const endpoint = new Translate(...[
			{ deeplAuthKey: 'fixture' },
			{ isVisibleForMe: async () => true, pack: async () => ({ isHidden }) },
			{ getNote: async () => ({ text: '翻訳' }) },
			{ send },
			{ getUserPolicies: async () => ({ canUseTranslator: true }) },
		] as unknown as ConstructorParameters<typeof Translate>);
		return { send, result: endpoint.exec({ noteId: 'n123', targetLang }, { id: 'me' } as MiLocalUser, null) };
	}

	test.each([
		['zh-TW', 'ZH-HANT'], ['zh-HK', 'ZH-HANT'], ['zh-MO', 'ZH-HANT'], ['zh-Hant-HK', 'ZH-HANT'],
		['zh-CN', 'zh'], ['zh-Hans', 'zh'], ['ja-JP', 'ja'], ['en-US', 'en'],
	])('passes the expected translation target for %s', async (locale, expected) => {
		const { result, send } = translate(locale);
		await expect(result).resolves.toEqual({ sourceLang: 'JA', text: '翻譯' });
		expect(new URLSearchParams(send.mock.calls[0][1].body).get('target_lang')).toBe(expected);
	});

	test('never submits a hidden post to the provider', async () => {
		const { result, send } = translate('zh-TW', true);
		await expect(result).rejects.toMatchObject({ code: 'CANNOT_TRANSLATE_INVISIBLE_NOTE' });
		expect(send).not.toHaveBeenCalled();
	});
});
