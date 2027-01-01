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

const films = ['黑客帝国', '肖申克的救赎', '霸王别姬', '无间道', '楚门的世界', '泰坦尼克号', '花样年华', '这个杀手不太冷', '美丽人生', '大话西游之大圣娶亲', '让子弹飞', '阿甘正传',
	'星际穿越', '盗梦空间', '蝙蝠侠：黑暗骑士', '海上钢琴师', '辛德勒的名单', '十二怒汉', '放牛班的春天', '少年派的奇幻漂流', '教父', '教父2', '低俗小说', '搏击俱乐部',
	'罗马假日', '天堂电影院', '闻香识女人', '控方证人', '入殓师', '忠犬八公的故事', '美丽心灵', '心灵捕手', '飞越疯人院', '七宗罪', '沉默的羔羊', '记忆碎片',
	'英雄本色', '重庆森林', '大话西游之月光宝盒', '功夫', '喜剧之王', '东邪西毒', '饮食男女', '一一', '甜蜜蜜', '活着', '阳光灿烂的日子', '鬼子来了',
	'情书', '小偷家族', '步履不停', '海街日记', '罗生门', '七武士', '东京物语', '寄生虫', '辩护人', '熔炉', '杀人回忆', '阳光姐妹淘',
];
const series = ['绝命毒师', '神探夏洛克', '老友记', '武林外传', '请回答1988', '权力的游戏', '琅琊榜', '甄嬛传', '生活大爆炸', '东京爱情故事', '漫长的季节', '风骚律师',
	'请回答1997', '请回答1994', '信号', '机智的医生生活', '我的大叔', '未生', '半泽直树', '非自然死亡', '白色巨塔', '重启人生', '孤独的美食家', '深夜食堂',
	'西游记', '红楼梦', '三国演义', '水浒传', '大明王朝1566', '走向共和', '士兵突击', '亮剑', '父母爱情', '山海情', '隐秘的角落', '沉默的真相',
	'黑镜', '疑犯追踪', '摩登家庭', '纸牌屋', '怪奇物语', '真探', '西部世界', '越狱', '火线', '冰血暴', '神秘博士', '唐顿庄园',
	'豪斯医生', '犯罪心理', '老爸老妈的浪漫史', '善地', '傲骨贤妻', '傲骨之战', '继承之战', '曼达洛人', '洛基', '最后生还者', '暗黑', '浴血黑帮',
];

export type ArchiveRequest = { title: string; category: 'film' | 'tv' | '' };
export function archiveSeed(cursor: number, knownFilms: ReadonlySet<string> = new Set()): ArchiveRequest {
	const film = cursor % 2 === 1;
	const titles = film ? films : series;
	const start = Math.floor(cursor / 2) % titles.length;
	// Only skip complete films. A known series can still have missing seasons.
	const title = film ? [...titles.slice(start), ...titles.slice(0, start)].find(name => !knownFilms.has(name)) : titles[start];
	return { title: title ?? titles[start], category: film ? 'film' : 'tv' };
}

export function archiveFilmTitles() {
	return films;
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
