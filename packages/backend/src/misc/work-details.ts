/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { MiCommunityWork } from '@/models/CommunityWork.js';

export type Edition = Pick<MiCommunityWork, 'title' | 'category' | 'year' | 'total' | 'mediaInfo'>;

function label(part: string) {
	const index = part.indexOf('：');
	return index > 0 && part.slice(index + 1).trim() ? part.slice(0, index) : '';
}

function attribute(text: string, key: string) {
	return text.split(' · ').find(part => label(part) === key)?.slice(key.length + 1).trim();
}

export function titleSeason(title: string) {
	return title.normalize('NFKC').toLowerCase().match(/第\s*([一二三四五六七八九十0-9]+)\s*[季期]|第\s*([一二三四五六七八九十0-9]+)\s*部(?!分)|(?:season|(?<![a-z])s)\s*0*(\d+)(?=$|[^a-z0-9]|[ep]\d)/);
}

function seasonNumbers(work: Edition) {
	const match = titleSeason(work.title);
	const values = [match?.[1] ?? match?.[2] ?? match?.[3], attribute(work.mediaInfo, '季')];
	return values.flatMap(value => {
		if (!value) return [];
		const digit = value.length === 1 ? '一二三四五六七八九十'.indexOf(value) : -1;
		return digit >= 0 ? String(digit + 1) : value.replace(/^0+(?=\d)/, '');
	});
}

// A numbered part is not a season. Keep specials and theatrical cuts separate
// even if a provider points both at the same series.
function segment(title: string) {
	const text = title.normalize('NFKC').toLowerCase();
	const part = text.match(/(?:part|cour|(?<=(?<![a-z])s\d{1,3})p)[ ._-]*0*(\d+)(?!\d)|第\s*([一二三四五六七八九十0-9]+)\s*部分/u);
	const n = part?.[1] ?? part?.[2] ?? '';
	const digit = n.length === 1 ? '一二三四五六七八九十'.indexOf(n) : -1;
	return [
		digit < 0 ? n : String(digit + 1),
		text.match(/前[篇編编]|[後后][篇編编]|前半|後半|后半|上篇|中篇|下篇|上半|下半/)?.[0].replace('後', '后').replace(/[編编]/, '篇'),
		text.match(/第\s*([一二三四五六七八九十百0-9]+)\s*([章篇])/u)?.slice(1).join(''),
		text.match(/(?:^|[^a-z])(ova|oad)(?:[^a-z]|$)/)?.[1],
		text.match(/[\p{Script=Han}ぁ-んァ-ヶ]+[篇編]/u)?.[0].replace(/編$/, '篇').replace(/^後篇$/, '后篇'),
		/特别篇|特別篇|特别編|特別編|\bspecials?\b/.test(text),
		/剧场版|劇場版|劇場総集編|剧场总集篇|\bmovie\b/.test(text),
		/最终季|最終季|final season/.test(text),
	].join('/');
}

// A shared year or platform is not evidence that two game releases are interchangeable.
const gameMarkers = {
	royal: /皇家版/u,
	portable: /携带版|攜帶版/u,
	golden: /黄金版|黃金版/u,
	special: /特别版|特別版|\bspecial edition\b/u,
	early: /抢先版|搶先版|\bearly access\b/u,
	remake: /重制|重製|リメイク|\bremake\b/u,
	remaster: /重置版|高清版|高清复刻|復刻|复刻|リマスター|\bremaster(?:ed)?\b/u,
	dlc: /资料片|資料片|扩展包|擴充包|追加内容|\b(?:dlc|expansion)\b/u,
	deluxe: /豪华版|豪華版|\bdeluxe\b/u,
	goty: /年度版|\b(?:goty|game of the year)\b/u,
	ultimate: /终极版|終極版|\bultimate\b/u,
	complete: /完整版|完全版|\bcomplete edition\b/u,
	demo: /试玩版|試玩版|体験版|\bdemo\b/u,
	definitive: /决定版|決定版|\bdefinitive edition\b/u,
	directorsCut: /导演剪辑版|導演剪輯版|\bdirector['’]?s cut\b/u,
	enhanced: /加强版|加強版|增强版|增強版|\benhanced edition\b/u,
};

export function gameEdition(title: string) {
	const text = title.normalize('NFKC').toLowerCase();
	return Object.entries(gameMarkers).filter(([, pattern]) => pattern.test(text)).map(([key]) => key).join(',');
}

function sameGameEdition(a: string, b: string) {
	const edition = gameEdition(a);
	if (edition !== gameEdition(b)) return false;
	const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim();
	const numbers = (value: string) => normalize(value).match(/\d+|\b(?:ii|iii|iv|v|vi{1,3}|ix|xi{0,3}|xiv|xvi?)\b/gu)?.join(',') ?? '';
	if (numbers(a) !== numbers(b)) return false;
	// Multiple expansions can share the same base title, year and DLC marker.
	return !edition.split(',').includes('dlc') || normalize(a) === normalize(b);
}

// Only veto contradictory metadata. Identity always comes from the stored link.
// A partial refresh of the same URL can omit the season of a known sequel.
export function compatibleEdition(a: Edition, b: Edition, mode: 'linked' | 'refresh' = 'linked') {
	if (a.category !== b.category || (a.year && b.year && a.year !== b.year) ||
		(a.total && b.total && a.total !== b.total)) return false;
	if (a.category === 'game' && !sameGameEdition(a.title, b.title)) return false;
	if (a.category === 'anime' || a.category === 'tv' || a.category === 'film') {
		if (segment(a.title) !== segment(b.title)) return false;
		const regions = [a, b].map(work => attribute(work.mediaInfo, '地区')?.split('、').map(s => s.trim().toUpperCase()));
		const [left, right] = regions;
		if (left?.length && right?.length && !left.some(region => right.includes(region))) return false;
	}
	const seasons = [a, b].flatMap(work => {
		const values = seasonNumbers(work);
		return values.length || mode === 'refresh' || /最终季|最終季|final season/i.test(work.title) ? values : ['1'];
	});
	if (new Set(seasons).size > 1) return false;
	const isbn = (w: Edition) => attribute(w.mediaInfo, 'ISBN')?.replace(/[- ]/g, '');
	const first = isbn(a);
	const second = isbn(b);
	return !first || !second || first === second;
}

// Preserve whole parts, including legacy free text. Do not truncate a name or
// concatenate unrelated plain-text descriptions from different providers.
export function supplementMedia(primary: string, extra: string, added?: (key: string) => void) {
	if (!extra.trim()) return primary;
	if (!primary.trim()) {
		added?.('mediaInfo');
		return extra;
	}
	const keys = new Set(primary.split(' · ').map(label));
	let result = primary;
	for (const part of extra.split(' · ')) {
		const key = label(part);
		if (!key || keys.has(key) || result.length + 3 + part.length > 320) continue;
		result += ' · ' + part;
		keys.add(key);
		added?.('mediaInfo.' + key);
	}
	return result;
}

// Resolve on read. Copying linked data into the primary would survive a split,
// a moderation action or a provider refresh, losing its original attribution.
export function workDetails(work: MiCommunityWork, linked: MiCommunityWork[]) {
	const linkedSources: string[] = [];
	const fieldSources: { field: string; sourceUrl: string }[] = [];
	const { lockedFields, castData } = work;
	const details = {
		id: work.id, sourceUrl: work.sourceUrl, tag: work.tag, category: work.category, parent: work.parent,
		categoryName: work.categoryName, title: work.title, mediaInfo: work.mediaInfo, aliases: work.aliases,
		cover: work.cover, description: work.description, year: work.year, total: work.total, episodes: work.episodes,
		characters: work.characters, featured: work.featured, releaseDate: work.releaseDate,
		nextEpisodeDate: work.nextEpisodeDate, episodeDay: work.episodeDay,
	};
	if (lockedFields.includes('year') && !work.releaseDate.startsWith(work.year + '-')) details.releaseDate = '';
	let cast = castData ?? [];
	for (const row of linked) {
		const sourceUrl = row.sourceUrl;
		if (!sourceUrl || !compatibleEdition(details, row)) continue;
		linkedSources.push(sourceUrl);
		const added = (field: string) => fieldSources.push({ field, sourceUrl });
		for (const key of ['aliases', 'cover', 'description', 'year', 'total', 'releaseDate'] as const) {
			if (details[key] || !row[key] || lockedFields.includes(key === 'releaseDate' ? 'year' : key)) continue;
			if (key === 'releaseDate' && details.year && !row.releaseDate.startsWith(details.year + '-')) continue;
			if (key === 'total' && row.total < work.episodes) continue;
			Object.assign(details, { [key]: row[key] });
			added(key);
		}
		if (!lockedFields.includes('mediaInfo')) {
			details.mediaInfo = supplementMedia(details.mediaInfo, row.mediaInfo, added);
		}
		if (!cast.length && row.castData?.length) {
			cast = row.castData;
			added('cast');
		}
	}
	return { ...details, cast, fieldSources, linkedSources };
}
