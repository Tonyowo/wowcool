/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { interfaceLanguages } from '@/utility/community-languages.js';
import { matchesMenuLabel } from '@/utility/menu-search.js';

test('the supported languages stay easy to find and a saved legacy language stays selectable', () => {
	const choices = [['zh-CN', '简体中文'], ['fr-FR', 'Français'], ['de-DE', 'Deutsch']];
	expect(interfaceLanguages('zh-CN', choices).map(item => item[0])).toEqual(['zh-CN', 'zh-TW', 'en-US', 'ja-JP']);
	expect(interfaceLanguages('de-DE', choices)).toHaveLength(5);
	expect(interfaceLanguages('de-DE', choices).at(-1)).toEqual(['de-DE', 'Deutsch']);
	expect(interfaceLanguages('unknown', choices)).toHaveLength(4);
});

test('common terms find only the relevant settings and moderation destinations', () => {
	for (const [path, label, term] of [
		['/settings/privacy', '隐私与私聊', '私信'],
		['/settings/drive', '媒体管理', '上传'],
		['/settings/other', '数据与缓存', '高级设置'],
		['/settings/accounts', '账号管理', '切换账号'],
		['/settings/accounts', '账号管理', '删除账号'],
		['/settings/security', '账号安全', '密码'],
		['/admin/verification', '账号认证', '字幕组'],
		['/admin/team', '管理团队', '站务'],
		['/admin/email-settings', '邮件', 'smtp'],
		['/admin/community-pulse', '运营数据', '留存'],
	]) {
		expect(matchesMenuLabel(path, label, term)).toBe(true);
		expect(matchesMenuLabel('/settings/profile', '个人资料', term)).toBe(false);
	}
	expect(matchesMenuLabel(undefined, '退出登录', '站务')).toBe(false);
});
