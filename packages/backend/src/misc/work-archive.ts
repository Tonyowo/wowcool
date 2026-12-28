/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { editionQuery } from './work-query.js';
import { readWork, record } from './work-source.js';
import { compatibleEdition } from './work-details.js';
import { promotionalTitle } from './work-quality.js';

export const archiveQueue = 'wowcool:work-requests:v1';
export const archiveAge = 7 * 86400000;

const films = ['黑客帝国', '肖申克的救赎', '霸王别姬', '无间道', '楚门的世界', '泰坦尼克号', '花样年华', '这个杀手不太冷', '美丽人生', '大话西游之大圣娶亲', '让子弹飞', '阿甘正传'];
const series = ['绝命毒师', '神探夏洛克', '老友记', '武林外传', '请回答1988', '权力的游戏', '琅琊榜', '甄嬛传', '生活大爆炸', '东京爱情故事', '漫长的季节', '风骚律师'];

export type ArchiveRequest = { title: string; category: 'film' | 'tv' | '' };
export function archiveSeed(cursor: number): ArchiveRequest {
	const film = cursor % 2 === 1;
	const titles = film ? films : series;
	return { title: titles[Math.floor(cursor / 2) % titles.length], category: film ? 'film' : 'tv' };
}

export function safeRequest(input: string) {
	const title = input.normalize('NFKC').trim().replace(/ +/gu, ' ');
	return title.length >= 2 && title.length <= 64 && /\p{L}/u.test(title) &&
		/^[\p{L}\p{N} ·・:!?'’&《》()—-]+$/u.test(title) && !/\d{7}|https?:/iu.test(title) && !promotionalTitle(title) ? title : null;
}

type Item = NonNullable<ReturnType<typeof readWork>>;
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
export function archiveMatches(request: ArchiveRequest, item: Item) {
	if (item.category !== 'film' && item.category !== 'tv') return false;
	if (request.category && item.category !== request.category) return false;
	const query = editionQuery(request.title);
	const candidate = editionQuery(item.title);
	if (query.year && item.year && query.year !== item.year) return false;
	if (query.marker && query.marker !== candidate.marker) return false;
	if (candidate.marker && !query.marker && (item.category !== 'tv' || !/(季|season *\d+|s\d+)$/iu.test(item.title))) return false;
	return key(query.base) === key(candidate.base);
}

export function archiveHits(request: ArchiveRequest, data: unknown) {
	const rows = record(data).data;
	if (!Array.isArray(rows)) throw new Error('Invalid archive response');
	const hits = new Map<string, Item>();
	for (const row of rows.slice(0, 30)) {
		const item = readWork('neodb', row);
		if (item && archiveMatches(request, item)) hits.set(item.sourceUrl, item);
	}
	const list = [...hits.values()];
	// Never choose between homonyms using provider order.
	return list.filter(item => list.filter(other => key(other.title) === key(item.title)).length === 1);
}

export function archiveQuality(request: ArchiveRequest, item: Item, data: unknown) {
	if (!archiveMatches(request, item) || !item.cover || !item.description.trim() || !item.year ||
		item.year > new Date().getUTCFullYear() || (editionQuery(request.title).year && editionQuery(request.title).year !== item.year)) return false;
	if (item.category === 'film') return !/特别篇|特別篇|花絮|预告片/u.test(item.title);
	const season = record(data);
	return !!item.total && typeof season.parent_uuid === 'string' && /^[A-Za-z0-9]{22}$/.test(season.parent_uuid) &&
		Number.isInteger(season.season_number) && Number(season.season_number) > 0 &&
		compatibleEdition(item, { ...item, title: 'Season ' + String(season.season_number), mediaInfo: '' });
}
