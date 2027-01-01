/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Search syntax only. Never use the simplified title as a merge key or sync keyword.
export function workQuery(input: string) {
	const raw = input.normalize('NFKC').trim().toLowerCase();
	// Digits inside title brackets belong to the title, not the release date.
	const dated = /^(.+?)\s*\(((?:18|19|20)\d{2})\)$/u.exec(raw) ?? /^(.+?)\s+((?:18|19|20)\d{2})$/u.exec(raw);
	const term = dated?.[1].trim() || raw;
	const title = term.replace(/^《([^《》]+)》$/u, '$1').trim() || term;
	const year = dated ? Number(dated[2]) : 0;
	// Split only internal separators. Keep punctuation like C++, literal % and _ intact.
	const tokens = [...new Set(title.replace(/([\p{L}\p{N}])\s*[:·・•]\s*(?=[\p{L}\p{N}])/gu, '$1 ').split(/\s+/u))];
	return { raw, title, year, words: tokens.length <= 6 ? tokens : [title] };
}

// Controlled patterns only. Keep chapters, parts and seasons in separate namespaces.
export function editionQuery(input: string) {
	const term = workQuery(input);
	const match = /(?:第\s*([一二三四五六七八九十]|[1-9]\d?)\s*(季|章|篇|部分)|(?:^|(?<=[^a-z]))(s|season|part)\s*0?([1-9]\d?))$/u.exec(term.title);
	if (!match || !match.index) return { ...term, base: term.title, marker: null };
	const digits = '一二三四五六七八九十';
	const value = match[1] || match[4];
	const number = Number(value) || (value.length === 1 ? digits.indexOf(value) + 1 : 0);
	if (!number) return { ...term, base: term.title, marker: null };
	const n = number <= 10 ? '(' + number + '|' + digits[number - 1] + ')' : String(number);
	const unit = match[2] || (match[3] === 'part' ? '部分' : '季');
	const cn = '第 *' + n + ' *' + unit;
	const en = unit === '季' ? '(season|s)' : unit === '部分' ? 'part' : '';
	const marker = en ? '(' + cn + '|(^|[^a-z])' + en + ' *0?' + number + '([^0-9]|$))' : cn;
	const base = term.title.slice(0, match.index).trim();
	return { ...term, base, words: workQuery('《' + base + '》').words, marker };
}

// User-facing search only. Do not broaden the rules used for importing or linking works.
const numerals = '零一二三四五六七八九';

function chineseNumber(value: number) {
	const tens = Math.floor(value / 10);
	return (tens > 1 ? numerals[tens] : '') + (tens ? '十' : '') + (value % 10 ? numerals[value % 10] : '');
}

const chineseNumbers = new Map(Array.from({ length: 99 }, (_, i) => [chineseNumber(i + 1), i + 1]));
const ordinal = /(?:第\s*(0?[1-9]\d?|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])\s*(季|期|章|篇|部分)|(?<![a-z])(season|s|part|p)[ ._-]*0?([1-9]\d?))$/u;

function suffix(title: string) {
	const match = ordinal.exec(title);
	if (!match?.index) return null;
	const base = title.slice(0, match.index).trim();
	const unit = match[2] || (match[3].startsWith('p') ? '部分' : '季');
	// Only interpret compact P2 as a part in S1P2, not in a game name.
	if (match[3] === 'p' && !/(?<![a-z])s\s*0?[1-9]\d?$/u.test(base)) return null;
	const value = match[1] || match[4];
	const number = Number(value) || chineseNumbers.get(value);
	if (!number || !base) return null;
	const digits = '(0?' + number + '|' + chineseNumber(number) + ')';
	const season = unit === '季' || unit === '期';
	const cn = '第 *' + digits + ' *' + (season ? '[季期]' : unit);
	const en = season ? '(season|s)' : unit === '部分' ? 'part' : '';
	const compact = unit === '部分' ? '|(^|[^a-z])s *[0-9]+ *p *0?' + number + '([^0-9]|$)' : '';
	const marker = en ? '(' + cn + '|(^|[^a-z])' + en + '[ ._-]*0?' + number + '([^0-9]|$)' + compact + ')' : cn;
	return { base, season, marker, number };
}

const editionNames = '皇家版|携带版|攜帶版|黄金版|黃金版|特别版|特別版|加强版|加強版|增强版|增強版|决定版|決定版|年度版|高清版|完全版|导演剪辑版|導演剪輯版|definitive edition|special edition|enhanced edition|complete edition|重制版|重製版|复刻版|復刻版|豪华版|豪華版|完整版|标准版|標準版|终极版|終極版|remake|remastered|deluxe edition|ultimate edition';
const editionSuffix = new RegExp('^(.+?)(?:\\s*\\((' + editionNames + ')\\)|(?:[ :·-]+|(?<=[\\p{Script=Han}0-9]))(' + editionNames + '))$', 'u');

export function catalogueQuery(input: string) {
	const term = workQuery(input);
	const last = suffix(term.title);
	const previous = last && !last.season ? suffix(last.base) : null;
	const season = last?.season ? last : previous?.season ? previous : null;
	const base = (season ?? last)?.base ?? term.title;
	const name = base.replace(/^《([^《》]+)》$/u, '$1');
	// Keep edition words mandatory even when the title uses different brackets.
	const version = editionSuffix.exec(name);
	const edition = version && (version[2] || version[3]);
	const sequel = version && /([0-9]+)$/u.exec(version[1].trim())?.[1];
	const words = version && edition ? [...workQuery('《' + version[1].trim() + '》').words, edition]
		: last ? workQuery('《' + name + '》').words : term.words;
	return {
		...term, words,
		edition: edition ? (sequel ? '(^|[^0-9])' + sequel + '[ :·-]*' : '') + '[(]?' + edition + '[)]?$' : null,
		part: last && !last.season ? last.marker : null,
		season: season?.marker ?? null,
		seasonField: season ? '(^| · )季：0?' + season.number + '( · |$)' : null,
	};
}

// Share the same precedence for search and the private library. A stale alias
// or a metadata field must not override an explicit season in the primary title.
const explicitPart = '第 *[一二三四五六七八九十0-9]+ *(部分|章|篇)|(^|[^a-z])(part|s *[0-9]+ *p)[ ._-]*[0-9]+';
const explicitSeason = '第 *[一二三四五六七八九十0-9]+ *[季期]|(^|[^a-z])(season|s)[ ._-]*[0-9]+';

export function catalogueFilter(table: 'work' | 'latest', part: string, season: string, field: string, edition: string) {
	const title = `lower(normalize(${table}.title, NFKC))`;
	const alias = 'variant.alias_name';
	// When only one marker comes from the alias, its other marker must agree too.
	// Never combine a season from one alias with a part from another.
	return `((${part}::text IS NULL AND ${season}::text IS NULL AND ${edition}::text IS NULL) OR EXISTS (
	SELECT 1 FROM regexp_split_to_table(lower(normalize(${table}.aliases, NFKC)), '[/|;、,[:cntrl:]]+') AS variant(alias_name)
	WHERE (${part}::text IS NULL OR CASE
		WHEN ${title} ~ '${explicitPart}' THEN ${title} ~ ${part}
		ELSE ${alias} ~ ${part} AND (${season}::text IS NULL OR ${alias} !~ '${explicitSeason}' OR ${alias} ~ ${season}) END)
	AND (${season}::text IS NULL OR CASE
		WHEN ${title} ~ '${explicitSeason}' THEN ${title} ~ ${season}
		WHEN ${table}."mediaInfo" ~ '(^| · )季：[0-9]+( · |$)' THEN ${table}."mediaInfo" ~ ${field}
		ELSE ${alias} ~ ${season} AND (${part}::text IS NULL OR ${alias} !~ '${explicitPart}' OR ${alias} ~ ${part}) END)
	AND (${edition}::text IS NULL OR CASE
		WHEN ${title} ~ '(${editionNames})[)]?$' THEN ${title} ~ ${edition}
		ELSE trim(${alias}) ~ ${edition} END)))`;
}
