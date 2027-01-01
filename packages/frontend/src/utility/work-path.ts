/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Only turn canonical local catalog links into internal cards.
export function workPath(value: string, origin = window.location.origin): string {
	if (!value.startsWith(origin + '/works/')) return '';
	const path = value.slice(origin.length);
	return /^\/works\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\?(?:section=(?:discussion|subtitles)|review=[a-zA-Z0-9-]{1,36}(?:&reply=[a-f0-9-]{36})?))?$/.test(path) ? path : '';
}

// Keep the lead source and original order. Any displaced URL stays in the post.
export function notePreviewCards<T extends { path: string }>(cards: T[], editorial: boolean) {
	const visible = cards.slice(0, 3);
	if (editorial && cards.length > visible.length && !visible.some(card => card.path)) {
		const work = cards.find(card => card.path);
		if (work) visible[2] = work;
	}
	return visible;
}

function topicKey(value: string) {
	return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '');
}

// A news discussion points to an existing hashtag, never a guessed work ID.
// Only disambiguate when the article itself passed editorialTitle's edition checks.
export function discussionTopic(tags: readonly string[], title?: string, text = '') {
	if (tags.some(tag => /_ep\d+$/iu.test(tag))) return null;
	const specific = [...new Set(tags.filter(tag => tag && !/(?:资讯|新闻)$|^(?:电影|番剧|游戏|动漫|动画|漫画)$/u.test(tag)))];
	if (specific.length === 1) return conflictingEdition(specific[0], articleBody(text)) ? null : specific[0];
	if (!title) return null;
	const key = topicKey(title);
	if (!key || specific.some(tag => editionTag(topicKey(tag), key))) return null;
	const matches = specific.filter(tag => topicKey(tag) === key);
	return matches.length === 1 ? matches[0] : null;
}

const edition = /^(?:第\s*[一二三四五六七八九十\d]+\s*(?:季度?|期|部分?|篇|章|集|話|话|クール)|最[终終]季|完[结結][篇編]|最?[终終]章|[上下前后後](?:[篇編部卷]|半(?:部分|季|部)?|(?=[）)]))|剧场版|电影版|真人版|重制版|特[别別][篇編]|番外篇|外传|前传|后传|(?:part\.?|season|cour|s)\s*\d+|(?:[ivx]+|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|ova|oad|dlc)(?![a-z\d]))/iu;
const reference = /(?:据|来自|杂志|主题曲|片尾曲|片头曲|插曲|专辑|单曲)\s*$/u;

function editionTag(tag: string, base: string) {
	return tag.startsWith(base) && edition.test(tag.slice(base.length).replace(/^_/u, ''));
}

function articleBody(text: string) {
	return text.replace(/https?:\/\/\S+|(?:^|\s)[#＃]\S+/gu, ' ');
}

// Check the copy independently of the hashtag. Keep its original spelling for
// navigation, but compare S2, 第2季 and 第二季 as the same season.
function editions(value: string): string[] {
	const normalized = value.normalize('NFKC').toLowerCase()
		.replace(/(?:season|s)\s*(\d+)/gu, '第$1季')
		.replace(/\(([上下前后後])\)/gu, '$1篇')
		.replace(/第\s*([一二三四五六七八九十])\s*季/gu, (_, digit: string) => '第' + '零一二三四五六七八九十'.indexOf(digit) + '季');
	return normalized.replace(/\s+/gu, '').match(/第[\d一二三四五六七八九十]+(?:季|期|部|篇|章|集|话|話|クール)|最[终終]季|完[结結][篇編]|最?[终終]章|[上下前后後](?:[篇編部卷]|半)|前传|后传|外传|剧场版|电影版|(?:part\.?|cour)\d+/gu) ?? [];
}

function conflictingEdition(topic: string, body: string) {
	const requested = editions(topic);
	if (!requested.length) return false;
	const mentioned = editions(body);
	return mentioned.length > 0 && requested.some(label => !mentioned.includes(label));
}

export function editionTitle(title: string, tail: string): string {
	// A translated name may separate the title from the season, e.g. 《朱音落语》（あかね噺）第二季.
	const aside = /^[ \t]*[（(]([^（）()\n]{1,90})[）)]/u.exec(tail);
	if (aside && !edition.test(aside[1] + ')')) tail = tail.slice(aside[0].length);
	let result = title;
	while (tail) {
		const prefix = /^[ \t]*(?:的(?=[前后後上下]半|最?[终終]章|[前后]传|电影版)|新(?=剧场版)|(?:宣布|确认)(?:推出)?|迎来|_)?[（(]?/u.exec(tail)?.[0] ?? '';
		const qualifier = edition.exec(tail.slice(prefix.length))?.[0];
		if (!qualifier) break;
		result += prefix.trim() ? ' ' + qualifier : prefix + qualifier;
		tail = tail.slice(prefix.length + qualifier.length).replace(/^[）)]/u, '');
	}
	const chapter = /^[ \t]*「([^「」\n]{1,40}[篇編])」/u.exec(tail);
	return chapter ? editionTitle(result + ' ' + chapter[1], tail.slice(chapter[0].length)) : result;
}

// A tag is only a search hint. Preserve season and part labels in searches.
// Restore spaces and punctuation lost in hashtags.
export function editorialSearchTerm(topic: string | null, text: string, origin = window.location.origin) {
	if (!topic || /_ep\d+$/iu.test(topic) || text.includes(origin + '/works/')) return null;
	const key = topicKey(topic);
	if (key.length < 2 || /^\d+$/u.test(key)) return null;
	// A studio, platform or festival hashtag should not become a work search.
	// A single early title is still useful as a search hint, never as a direct link.
	const body = articleBody(text);
	if (conflictingEdition(topic, body)) return null;
	const titles = [...body.matchAll(/《([^《》\n]{1,120})》/gu)];
	const matching = new Set<string>();
	for (const match of titles) {
		const title = match[1].trim();
		const base = topicKey(title);
		if (base.length < 2 || !/\p{L}/u.test(base) || reference.test(body.slice(0, match.index))) continue;
		const full = editionTitle(title, body.slice(match.index + match[0].length));
		if (key === base || key === topicKey(full)) {
			matching.add(full);
		} else if (editionTag(key, base)) {
			const labels = editions(topic);
			const qualifiers = editions(full);
			if (labels.length && labels.every(label => qualifiers.includes(label))) matching.add(full);
			else if (full === title || topicKey(body).includes(key.slice(base.length))) matching.add(topic.replace(/_(?=s\d)/iu, ' '));
		} else if (/\d$/u.test(key) && full === title && topicKey(title.split(/[：:]/u)[0]) === key && !episode.test(title) && !part.test(title)) {
			// A numbered release may be catalogued without its regional subtitle.
			matching.add(topic);
		} else if (match.index <= 42 && (titles.length === 1 || base.startsWith(key))) {
			matching.add(full);
		}
	}
	const [query] = matching;
	return matching.size === 1 && query.length <= 120 ? query : null;
}

// Check editions in both the article and its hashtags. Only actual titles in
// the article can be candidates. Never link a sequel to the parent automatically.
const episode = /(?:第\s*)?[\d一二三四五六七八九十百]+\s*(?:季|期|部|篇|章|集|话|話|クール)|[上下前后後]半|[篇編]|最[终終]季|新季|新一季|新作|续作|续集|續作|續集|续季|続編/iu;
const derivative = /[复復]刻版|重制|翻拍|剧场版|特别版|真人版|动画化|电影化|外传|前传|后传|电影版|新动画(?!片段|档)|总集|联动|改编|资料片|手游|移动版|手机版|漫画|小说|主题曲|专辑|片尾曲|片头曲|杂志/iu;
// A later remark about a character's final chapter need not name a separate work.
const finalChapter = /[终終]章\s*《|》[^。！？!?,，；;\n]{0,24}[终終]章|(?:宣布|制作|推出|公开|上线)(?:将|制作|推出)?最?[终終]章/u;
const part = /(?:season|part\.?|cour)\s*(?:\d|[ivx]+\b)|(?:^|[^a-z])(?:s|ep)\s*\d+|\b(?:season|part|cour|ova|oad|dlc|edition|remake|remaster(?:ed)?)\b/iu;
const suffix = /》\s*(?:\d|:|\(\s*(?:[上下前后後]|\d|[IVX]+\))|[上下前后後]部|[IVX]+(?![a-z]))/iu;

// A season needs all three independent labels: the article, its exact tag
// and one matching catalogue edition. Never widen the general title matcher.
export function newsSeason(username: string, text: string, tag: string | null) {
	if (!tag || (username !== 'anime' && username !== 'movie')) return null;
	const body = articleBody(text.normalize('NFKC')).trim();
	const lead = /^([^《》\n]{0,20})《([^《》\n]{2,70})》\s*(第\s*[一二三四五六七八九十1-9][一二三四五六七八九十0-9]?\s*季)/u.exec(body);
	if (!lead || reference.test(lead[1]) || (username === 'movie' && !/电视剧|连续剧|剧集|[美日韩英网台港泰]剧/u.test(body))) return null;
	const tail = body.slice(lead[0].length);
	const rest = lead[1] + tail;
	if (/(?:第\s*)?[一二三四五六七八九十0-9]+\s*(?:話|集|章|部分)|[上中下前后後]部|[上下前后後]卷|特別編|\b(?:OVA|OAD|TVSP)\b/iu.test(rest)) return null;
	if (/[《》]/u.test(rest) || /(?:19|20)\d{2}年(?:版|重拍)|电影|電影|剧场|劇場|特別|番外|分割|前半|后半|後半|上下|完结|完結|外傳|續篇|季度/u.test(body) ||
		episode.test(rest) || episode.test(lead[2]) || derivative.test(body) || part.test(body) || finalChapter.test(body) || edition.test(tail.trim()) || /^\s*[（(:：]/u.test(tail)) return null;
	const query = (lead[2].trim() + lead[3]).replace(/\s+/gu, '');
	if (query.toLowerCase() !== tag.normalize('NFKC').toLowerCase()) return null;
	return { query, category: username === 'anime' ? 'anime' : 'tv', seasonTag: tag };
}

export function exactSeasonWork<T extends { tag: string; title: string; category: string; parent?: string; mediaInfo: string }>(
	query: { query: string; category: string; seasonTag: string }, rows: T[],
) {
	if (rows.length !== 1) return;
	const [work] = rows;
	const name = work.title.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
	const category = ['game', 'anime', 'tv', 'film'].includes(work.category) ? work.category : work.parent;
	if (work.tag !== query.seasonTag || name !== query.query.toLowerCase() || category !== query.category) return;
	const number = /(?:^| · )季：(\d+)(?: · |$)/u.exec(work.mediaInfo)?.[1];
	if (number && !editions(name).includes('第' + number + '季')) return;
	return work;
}

export function editorialTitle(username: string, text: string) {
	const article = text.normalize('NFKC').replace(/https?:\/\/\S+/gu, ' ');
	if (episode.test(article) || derivative.test(article) || part.test(article) || suffix.test(article) || finalChapter.test(article)) return null;
	const body = article.replace(/(?:^|\s)#\S+/gu, ' ');
	const match = /《([^《》\n]{2,80})》/u.exec(body);
	if (!match || match.index > 42 || reference.test(body.slice(0, match.index)) || body.replace(match[0], '').includes('《')) return null;
	const title = match[1].trim();
	const key = topicKey(title);
	if (key.length < 2 || !/\p{L}/u.test(title) || editionTitle(title, body.slice(match.index + match[0].length)) !== title) return null;
	for (const tag of article.matchAll(/(?:^|\s)#([\p{L}\p{N}_]+)/gu)) {
		const label = topicKey(tag[1]);
		if (editionTag(label, key)) return null;
	}
	if (username === 'game' || username === 'anime') return { query: title, category: username };
	if (username !== 'movie') return null;
	const context = body.replace(match[0], ' ').slice(0, 100);
	const series = /电视剧|连续剧|剧集|网飞剧|真人剧|[美日韩英网台港泰]剧/u.test(context);
	if (series && /电影|影片|院线|大银幕|公映|上映|长线放映/u.test(context)) return null;
	return { query: title, category: series ? 'tv' : 'film' };
}

// A unique result alone can still be a namesake from the wrong year.
// Require independent evidence in the copy (another name, a credited person
// or studio). A repeated title, hashtag or platform alone is insufficient.
export function exactEditorialWork<T extends { title: string; category: string; parent?: string; aliases: string; mediaInfo: string }>(
	query: { query: string; category: string }, rows: T[], text: string,
) {
	if (rows.length !== 1) return;
	const work = rows[0];
	const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim();
	if (normalize(work.title) !== normalize(query.query)) return;
	const category = ['game', 'anime', 'tv', 'film'].includes(work.category) ? work.category : work.parent;
	if (category !== query.category) return;
	const article = normalize(text).replace(/https?:\/\/\S+|#\S+/gu, ' ').replaceAll(normalize(query.query), ' ');
	const names = work.aliases.split(/[、,，;；|\n]/u);
	for (const field of work.mediaInfo.split(' · ')) {
		const credit = /^(?:导演|主演|开发|发行|制作|原作|编剧)[：:]\s*(.+)/u.exec(field);
		if (credit) names.push(...credit[1].split(/[、,，]/u));
	}
	const supported = names.some(name => {
		const value = normalize(name);
		const key = topicKey(value);
		if (key === topicKey(work.title) || key.length < 3 || !/\p{L}/u.test(key) || episode.test(value) || part.test(value)) return false;
		// A short credit such as "Tea" inside "Steam" is not independent evidence.
		for (let i = article.indexOf(value); i >= 0; i = article.indexOf(value, i + 1)) {
			if (/^[a-z\d]/u.test(value) && /[a-z\d]/u.test(article.charAt(i - 1))) continue;
			if (/[a-z\d]$/u.test(value) && /[a-z\d]/u.test(article.charAt(i + value.length))) continue;
			return true;
		}
		return false;
	});
	return supported ? work : undefined;
}

// A single lead title without a matching hashtag may still be searched.
// Never use this fallback to attach a card or infer a subscription.
export function editorialSearchFallback(text: string, tags: readonly string[], origin = window.location.origin) {
	if (text.includes(origin + '/works/') || tags.some(tag => /_ep\d+$/iu.test(tag))) return null;
	const body = articleBody(text);
	const titles = [...body.matchAll(/《([^《》\n]{2,80})》/gu)];
	if (titles.length !== 1 || titles[0].index > 42 || reference.test(body.slice(0, titles[0].index))) return null;
	const title = titles[0][1].trim();
	const full = editionTitle(title, body.slice(titles[0].index + titles[0][0].length));
	if (tags.some(tag => conflictingEdition(tag, body) || (editionTag(topicKey(tag), topicKey(title)) && full === title))) return null;
	if (editions(body).some(label => !editions(full).includes(label))) return null;
	return editorialSearchTerm(title, text, origin);
}
