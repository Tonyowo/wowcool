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
