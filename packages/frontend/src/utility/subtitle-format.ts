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
	const drive = /^(?:pan\.baidu\.com|pan\.quark\.cn|www\.aliyundrive\.com|www\.alipan\.com|cloud\.189\.cn|pan\.xunlei\.com|www\.123pan\.com)$/i.test(url.hostname);
	const password = drive ? /(?:^|[\s，,])密[码碼]\s*[:：=]\s*([\w-]{1,32})(?![\w-])/.exec(rest)?.[1] ?? url.searchParams.get('pwd') : null;
	return { link, accessCode: code ?? (password && /^[\w-]{1,32}$/.test(password) ? password : '') };
}

export function isSubtitleLink(raw: string) {
	if (raw.length > 2048 || !/^https:\/\//i.test(raw) || /\s/.test(raw)) return false;
	try {
		const link = new URL(raw);
		return !link.username && !link.password && link.hostname.includes('.');
	} catch {
		return false;
	}
}
