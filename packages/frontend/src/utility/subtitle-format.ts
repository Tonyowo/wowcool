/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { i18n } from '@/i18n.js';

// Stable edition identifiers. Keep existing free-form subtitle file formats intact.
export const videoFormats = ['Video/Hardsub', 'Video/Softsub'] as const;
export type VideoFormat = typeof videoFormats[number];

export function isVideoFormat(format: string): format is VideoFormat {
	return videoFormats.some(value => value === format);
}

export function subtitleFormatLabel(format: string): string {
	if (!isVideoFormat(format)) return format;
	const labels = i18n.ts._subtitles;
	return labels.video + ' · ' + (format === videoFormats[0] ? labels.burned : labels.selectable);
}

export function isStandaloneSubtitle(work: { category?: string; parent?: string; total: number }) {
	return work.total === 1 || work.category === 'film' || work.parent === 'film';
}

// Never send clipboard prose, credentials or the raw share to a preview service.
export function parseSubtitleShare(text: string) {
	// Split explicit share labels, not commas or brackets in a filename.
	const input = text.trim().replace(/[,，;；](?=(?:提取[码碼]|[访訪][问問][码碼]|取件[码碼]|(?:分享)?密[码碼]|パスコード|access code)\s*[:：=])/gi, ' ');
	const links = input.match(/https?:\/\/[^\s<>"]+/gi);
	if (!links) return null;
	if (links.length !== 1 || /[,，;；、。]https?:\/\//i.test(links[0])) return 'multiple';
	const before = input.slice(0, input.indexOf(links[0]));
	let link = input === links[0] ? input : links[0].replace(/[,，;；。]+$/u, '');
	for (const [open, close] of ['（）', '()', '【】', '「」', '[]']) {
		if (before.endsWith(open) && link.endsWith(close)) link = link.slice(0, -1);
	}
	if (!isSubtitleLink(link)) return null;
	const url = new URL(link);
	const rest = input.replace(links[0], ' ');
	const code = /(?:提取[码碼]|[访訪][问問][码碼]|取件[码碼]|分享密[码碼]|パスコード|access code)\s*[:：=]?\s*([\w-]{1,32})(?![\w-])/i.exec(rest)?.[1];
	const drive = subtitleProvider(link).icon !== 'ti-link';
	const password = drive ? /(?:^|[\s，,])密[码碼]\s*[:：=]\s*([\w-]{1,32})(?![\w-])/.exec(rest)?.[1] ?? url.searchParams.get('pwd') : null;
	return { link, accessCode: code ?? (password && /^[\w-]{1,32}$/.test(password) ? password : '') };
}

export function isSubtitleLink(raw: string) {
	if (raw.length > 2048 || !/^https:\/\//i.test(raw) || /[\s\\]/.test(raw)) return false;
	try {
		const link = new URL(raw);
		return !link.username && !link.password && link.hostname.includes('.');
	} catch {
		return false;
	}
}

export function subtitleProvider(raw: string) {
	const host = isSubtitleLink(raw) ? new URL(raw).hostname.toLowerCase() : '';
	const l = i18n.ts._subtitles;
	const known: Record<string, [string, string]> = {
		'pan.baidu.com': [l.baidu, 'ti-brand-baidu'],
		'pan.quark.cn': [l.quark, 'ti-cloud'],
		'alipan.com': [l.aliyun, 'ti-cloud'],
		'aliyundrive.com': [l.aliyun, 'ti-cloud'],
		'115.com': [l.drive115, 'ti-cloud'],
		'115cdn.com': [l.drive115, 'ti-cloud'],
		'pan.xunlei.com': [l.xunlei, 'ti-cloud'],
		'cloud.189.cn': [l.ctyun, 'ti-cloud'],
		'123pan.com': [l.drive123, 'ti-cloud'],
		'drive.google.com': ['Google Drive', 'ti-brand-google-drive'],
		'mega.nz': ['MEGA', 'ti-cloud'],
	};
	const [name, icon] = known[host.replace(/^www\./, '')] ?? [host, 'ti-link'];
	return { host, name, icon };
}
