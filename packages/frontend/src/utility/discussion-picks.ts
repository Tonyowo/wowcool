/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { extract, parse } from 'mfm-js';
import { parseEpisode } from './watchlist.js';
import { editionTitle } from './work-path.js';

type Post = {
	id: string; userId: string; tags?: string[]; text?: string | null; fileIds?: string[]; repliesCount?: number;
	replyId?: string | null; renoteId?: string | null; hasReplyVisibleContent?: boolean;
	visibility?: string; privateAudience?: unknown; isHidden?: boolean; deletedAt?: string | null;
	files?: readonly { isSensitive?: boolean }[];
	cw?: string | null; poll?: unknown; channelId?: string | null;
	user?: { host?: string | null; username?: string; isBot?: boolean; verification?: { kind: string } | null };
};
type TimedPost = Post & {
	createdAt: string; repliesCount: number;
};
const day = 86400000;

// Keep explicit subscriptions useful even when a formerly active topic goes quiet.
export function rankInterests<T extends TimedPost>(posts: T[], subscriptions: readonly string[], participated: readonly string[], now = Date.now()) {
	const preferred = new Set(subscriptions.map(normalizeTag));
	const recent = new Set(participated.map(normalizeTag));

	function score(post: T) {
		const tags = post.tags ?? [];
		const affinity = tags.some(tag => matchesTopic(tag, preferred)) ? 3 : tags.some(tag => matchesTopic(tag, recent)) ? 1 : 0;
		const age = Math.max(0, (now - Date.parse(post.createdAt)) / day);
		// Only boost original contributions to an existing interest, never gated replies.
		const peer = affinity > 0 && post.user && !post.user.isBot && post.user.verification?.kind !== 'official' &&
			!post.replyId && !post.renoteId && !post.hasReplyVisibleContent && age < 7;
		const conversation = post.hasReplyVisibleContent ? 0 : Math.min(2, Math.log2(1 + post.repliesCount));
		return (2 + affinity + conversation + (peer && post.repliesCount === 0 ? 1 : 0)) / (1 + age / 3);
	}

	return posts.map(post => ({ post, score: score(post) })).sort((a, b) => b.score - a.score).map(row => row.post);
}

type Options = { displayed?: readonly Post[]; hidden?: readonly string[]; viewed?: Set<string>; reduced?: Set<string>; limit: number };

function normalizeTag(tag: string) {
	return tag.normalize('NFKC').toLowerCase();
}

export function matchesTopic(tag: string, values?: Set<string>) {
	const name = normalizeTag(tag);
	return values?.has(name) || values?.has(name.replace(/_ep[1-9][0-9]{0,3}$/u, ''));
}

function keys(post: Post, allSources = false) {
	const text = (post.text ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ');
	const result = ['id:' + post.id];
	// Matching captions alone do not make two different drawings the same post.
	if (text.length >= 32) {
		result.push('text:' + JSON.stringify([text, post.fileIds ?? []]));
	} else if (text.length >= 8 && !post.fileIds?.length && !post.replyId && !post.renoteId &&
		!post.hasReplyVisibleContent && post.cw == null && !post.poll && !/https?:\/\//iu.test(text)) {
		// For short standalone posts only collapse exact repeats by the same author.
		result.push('short:' + JSON.stringify([post.userId, post.text?.trim(), post.tags ?? [], post.channelId]));
	}
	if (!/https?:\/\//iu.test(text)) return result;
	// Keep independent member perspectives, even if both authors cite the same source.
	// Bare links and short shares are still treated as one story.
	if (post.user?.verification?.kind !== 'official' &&
		(post.fileIds?.length || text.replace(/https?:\/\/\S+|[#＃]\S+|\s/giu, '').length >= 24)) return result;
	const links = text.includes('](')
		? extract(parse(post.text ?? ''), node => node.type === 'link' || node.type === 'url')
			.flatMap(node => node.type === 'link' || node.type === 'url' ? [node.props.url] : [])
		: text.match(/https?:\/\/[^\s<>]+/giu) ?? [];
	// Official posts often include both the source and a catalogue link.
	const sources: string[] = [];
	let storePage: string | undefined;
	if (!allSources && links.length !== 1 && !newsDesk(post)) return result;
	for (const link of links) {
		try {
			const url = new URL(link);
			// The composer adds the same catalogue link to independent reviews.
			if (/^\/works\/[0-9a-f-]{36}/iu.test(url.pathname)) continue;
			for (const key of [...url.searchParams.keys()]) {
				if (/^(utm_.+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
			}
			url.searchParams.sort();
			// A store listing is shared by previews, release news and patches.
			if (newsDesk(post) && url.hostname === 'store.steampowered.com' && /^\/app\/\d+(?:\/|$)/u.test(url.pathname)) {
				storePage ??= 'url:' + url.href;
			} else if (url.pathname !== '/' || url.search) sources.push('url:' + url.href);
		} catch { /* Ignore malformed links. */ }
	}
	if (!sources.length && storePage) sources.push(storePage);
	// Two films can share the same release calendar. For known desks,
	// scope the lead source to the work and edition. A shared trailer
	// or series page alone cannot suppress a different article.
	const title = newsDesk(post) && storyTitle((post.text ?? '').normalize('NFKC'));
	if (title && sources.length) {
		// When multiple sources document separate updates on a shared
		// landing page, keep independent combinations of evidence.
		result.push(sources[0] + '\n' + JSON.stringify([title, ...sources.slice(1).sort()]));
	} else if (allSources || sources.length === 1) result.push(...sources);
	return result;
}

// A plain share matches any story at its URL. Two named works on the
// same release calendar match only when their editions agree. URL.href
// never contains a literal newline.
function storyIndex(initial: string[]) {
	const seen = new Set<string>();
	const sources = new Set<string>();

	function add(key: string) {
		seen.add(key);
		if (key.startsWith('url:')) sources.add(key.split('\n', 1)[0]);
	}

	function has(key: string) {
		if (seen.has(key)) return true;
		if (!key.startsWith('url:')) return false;
		return key.includes('\n') ? seen.has(key.split('\n', 1)[0]) : sources.has(key);
	}

	initial.forEach(add);
	return { has, add, get size() { return seen.size; } };
}

// Within the current candidate pool only. Do not persist text or URLs, or
// treat different stories about the same title as already read.
export function includeViewedCopies(posts: readonly Post[], viewed: Set<string>) {
	if (!viewed.size) return viewed;
	const seen = storyIndex(posts.filter(post => viewed.has(post.id)).flatMap(post => keys(post)));
	if (!seen.size) return viewed;
	const result = new Set(viewed);
	for (const post of posts) {
		if (!result.has(post.id) && keys(post).some(key => seen.has(key))) result.add(post.id);
	}
	return result;
}

function newsDesk(post: Post) {
	const user = post.user;
	return !!user?.username && user.host === null && isEditorial({ ...user, username: user.username, host: user.host });
}

// A discovery preview is not a timeline. Give one nearby public original a
// chance to lead a run of news, without overriding an explicit preference.
function memberOriginal(post: Post) {
	if (post.user?.host !== null || post.user.isBot || post.user.verification?.kind === 'official' ||
		post.visibility !== 'public' || post.replyId || post.renoteId || post.channelId || post.privateAudience ||
		post.hasReplyVisibleContent || post.cw != null || post.deletedAt || post.isHidden || post.tags?.some(tag => parseEpisode(tag)) || post.files?.some(file => file.isSensitive)) return false;
	const body = (post.text ?? '').replace(/(?:https?:\/\/|[#@＃])\S+|\s/giu, '');
	return !!post.fileIds?.length || (body.length >= 8 && new Set(body).size >= 6);
}

export function leadWithDiscussion<T extends Post>(posts: T[], interests: readonly string[] = []) {
	if (!posts.length || !newsDesk(posts[0])) return posts;
	const preferred = new Set(interests.map(normalizeTag));
	const match = (post: T) => post.tags?.some(tag => matchesTopic(tag, preferred));
	const subscribed = match(posts[0]);
	const index = posts.slice(1, 8).findIndex(post => memberOriginal(post) && (!subscribed || match(post)));
	if (index < 0) return posts;
	const result = posts.slice();
	result.unshift(...result.splice(index + 1, 1));
	return result;
}

// Mixed search offers two complementary previews. Keep chronology, filtering
// and pagination in the full Posts tab independent of this selection.
export function searchHighlights<T extends Post>(rows: T[], byAuthor = false) {
	const seen = storyIndex([]);
	const unique = rows.filter(post => {
		if (post.fileIds?.length || post.files?.length || post.poll || post.renoteId || post.replyId || post.cw != null || post.hasReplyVisibleContent || !post.text) return true;
		const identities = keys(post);
		identities.push('exact:' + JSON.stringify([post.userId, post.text.trim()]));
		if (identities.some(key => seen.has(key))) return false;
		identities.forEach(key => seen.add(key));
		return true;
	});
	return byAuthor ? unique : leadWithDiscussion(unique);
}

// Only skip previously displayed cards when there is a useful alternative.
// Two new items fill the lead slots. Older reading history needs a full page.
export function freshDiscovery<T extends Post>(rows: T[], preferences: Feedback, recent: Set<string>) {
	const fresh = unreadRecommendations(rows, preferences);
	if (fresh.length >= discoveryMinimum) return rows.filter(post => !preferences.viewed.has(post.id));
	if (fresh.length < 2 || !recent.size) return rows;
	return rows.filter(post => !recent.has(post.id));
}

// Keep the API's order within each group. Only promote alternatives when available.
export function discussionPicks<T extends Post>(pool: readonly T[], { displayed = [], hidden = [], viewed, reduced, limit }: Options): T[] {
	const excluded = new Set(hidden.map(normalizeTag));
	const seen = storyIndex(displayed.flatMap(post => keys(post)));
	const pending = pool.map(post => ({
		post, news: newsDesk(post), keys: keys(post), tags: post.tags?.map(normalizeTag) ?? [],
		priority: (viewed?.has(post.id) ? 16 : 0) + (post.tags?.some(tag => matchesTopic(tag, reduced)) ? 8 : 0),
	})).filter(row => !row.tags.some(tag => matchesTopic(tag, excluded)))
		.sort((a, b) => a.priority - b.priority)
		.filter(row => {
			if (row.keys.some(key => seen.has(key))) return false;
			for (const key of row.keys) seen.add(key);
			return true;
		});
	const result: T[] = [];
	while (pending.length && result.length < limit) {
		const last = result.at(-1);
		const previous = result.at(-2);
		const streak = last && previous && newsDesk(last) && newsDesk(previous);
		// Break a run across different desks only within the same preference tier.
		const cost = (row: typeof pending[number]) => row.priority * 2 +
			(streak && (row.news || row.post.user?.isBot) ? 6 : 0) +
			(row.post.userId === last?.userId ? 4 : 0) +
			(row.priority === 0 && previous && row.post.userId === previous.userId ? 2 : 0) +
			(row.tags.some(tag => last?.tags?.includes(tag)) ? 1 : 0);
		const best = pending.reduce((a, b) => cost(a) <= cost(b) ? a : b);
		result.push(best.post);
		pending.splice(pending.indexOf(best), 1);
	}
	return result;
}

// Snapshot only loaded posts. Never imply that this is a complete unread count.
export function catchUp<T extends TimedPost>(notes: T[], lastVisit: number, viewed: Set<string>, hidden: string[], now = Date.now()) {
	if (!Number.isSafeInteger(lastVisit) || now - lastVisit < day / 2) return [];
	const since = Math.max(lastVisit, now - 7 * day);
	const seen = includeViewedCopies(notes, viewed);
	const unread = notes.filter(post => !seen.has(post.id) && Date.parse(post.createdAt) > since && Date.parse(post.createdAt) <= now);
	if (unread.length < 5) return [];
	const displayed = notes.slice(0, 2);
	const discussions = rankInterests(unread.filter(post => post.repliesCount > 0), [], [], now);
	return discussionPicks(discussions, { displayed, hidden, limit: 2 });
}

type Desk = { host: string | null; username: string; verification?: { kind: string } | null };
export function isEditorial(user: Desk) {
	return !user.host && user.verification?.kind === 'official' && ['movie', 'anime', 'game'].includes(user.username.toLowerCase());
}

type TimelinePost = { user: Desk; renoteId?: string | null; replyId?: string | null };

export function editorialRun(notes: readonly TimelinePost[]) {
	return notes.length >= 4 && notes.slice(0, 4).every(n => isEditorial(n.user) && !n.renoteId && !n.replyId);
}

type NewsPost = TimelinePost & Post & {
	createdAt: string; visibility: string; privateAudience?: unknown; isHidden?: boolean;
	deletedAt?: string | null; _shouldInsertAd_?: boolean;
};

// Keep a complete sentence, even on a narrow screen. Don't print markup as a title.
export function newsTitle(text?: string | null) {
	const first = text?.trim().split(/\r?\n/u, 1)[0].trim() ?? '';
	if (first.length < 8 || /https?:\/\/|\$\[|[#＃@＠`]|:[\w+-]+:/iu.test(first)) return '';
	const sentence = first.match(/^.{8,}?[。！](?![」』”》])/u)?.[0] ?? first;
	return sentence.length <= 110 ? sentence : '';
}

// Keep one anchor per post. Appending an older page cannot change an existing
// item's presentation. Keep short bursts together, never across a calendar day.
export function newsRows(notes: readonly NewsPost[], viewer?: string, breakAfter = -1, hasAds = false) {
	const rows = new Set<string>();
	let lead: NewsPost | undefined;
	let count = 0;
	for (const [index, note] of notes.entries()) {
		if (!isEditorial(note.user) || note.userId === viewer || note.visibility !== 'public' ||
			note.channelId || note.renoteId || note.replyId || note.cw != null || note.hasReplyVisibleContent ||
			note.privateAudience || note.isHidden || note.deletedAt || note.poll || note.fileIds?.length ||
			note.repliesCount || (hasAds && note._shouldInsertAd_) || !newsTitle(note.text)) {
			lead = undefined;
			continue;
		}
		const elapsed = lead ? Date.parse(lead.createdAt) - Date.parse(note.createdAt) : NaN;
		if (lead && count < 5 && index !== breakAfter + 1 &&
			elapsed >= 0 && elapsed <= 120 * 60000 && new Date(lead.createdAt).toDateString() === new Date(note.createdAt).toDateString()) {
			rows.add(note.id);
			count++;
		} else {
			lead = note;
			count = 1;
		}
	}
	return rows;
}

export const plazaPageSize = 20;

// Only move a single already delivered post within its own date section.
// Retain the original cursor, latest item, and relative order of every desk.
export function plazaOrder<T extends TimelinePost & { id: string; createdAt: string }>(notes: T[], pick?: string, anchor = notes[0]?.id, size = plazaPageSize) {
	if (!pick || !anchor) return notes;
	// Never split a batch of newer posts when the live queue is released.
	const start = notes.findIndex(row => row.id === anchor);
	if (start < 0 || !editorialRun(notes.slice(start, start + 4))) return notes;
	const index = notes.findIndex(row => row.id === pick);
	if (index < start + 4 || index >= start + size || new Date(notes[start].createdAt).toDateString() !== new Date(notes[index].createdAt).toDateString()) return notes;
	return [...notes.slice(0, start + 1), notes[index], ...notes.slice(start + 1, index), ...notes.slice(index + 1)];
}

// One compact break near the top, even when a member has just posted.
// Never count a reply, a repost or a remote namesake as a desk article.
export function plazaBreak(notes: readonly TimelinePost[]) {
	if (editorialRun(notes)) return 0;
	if (notes.length >= 5 && !isEditorial(notes[0].user) && editorialRun(notes.slice(1, 5))) return 1;
	return -1;
}

// Merge by position, not raw reaction counts. The two sources have different scoring scales.
export function recommendationFeed<T extends Post>(popular: T[], discussions: T[], preferences: { interests: string[]; hidden: string[]; viewed: Set<string>; reduced?: Set<string>; returnRank?: ReadonlyMap<string, number> }, subscribed: T[] = []) {
	const interests = new Set(preferences.interests.map(normalizeTag));
	const hidden = new Set(preferences.hidden.map(normalizeTag));
	const ranked = [popular, discussions].flatMap((list, source) => list.map((post, index) => {
		const affinity = post.tags?.some(tag => matchesTopic(tag, interests));
		// Give a matching unanswered discussion a small head start to
		// enter the first screen. Keep non-matches in the regular rotation.
		const unanswered = source === 1 && post.repliesCount === 0 && post.user && !post.user.isBot && post.user.verification?.kind !== 'official';
		const boost = affinity ? (unanswered ? 7 : 5) : 0;
		return { post, rank: index * (source ? 3 : 1) + source - boost };
	})).sort((a, b) => a.rank - b.rank);
	// Supplement sparse charts without crowding out community discussions.
	const primary = ranked.map(row => row.post).filter(post => !post.tags?.some(tag => matchesTopic(tag, hidden)));
	const seen = storyIndex(subscribed.length ? [...primary, ...subscribed.filter(post => preferences.viewed.has(post.id))].flatMap(storyKeys) : []);
	const extra = discussionPicks(subscribed.filter(post => !preferences.viewed.has(post.id) &&
		!post.tags?.some(tag => matchesTopic(tag, preferences.reduced))), {
		hidden: preferences.hidden, limit: subscribed.length,
	}).filter(post => {
		const identities = storyKeys(post);
		if (identities.some(key => seen.has(key))) return false;
		identities.forEach(key => seen.add(key));
		return true;
	}).slice(0, 3);
	for (const [index, post] of extra.entries()) primary.splice(2 + index * 4, 0, post);
	// A newly read anchor could fall outside the first 60 on the way back.
	const rank = preferences.returnRank;
	if (!rank?.size) return discussionPicks(primary, { ...preferences, limit: 60 });
	// Restore the same representative of each duplicate group, not a
	// different author whose copy overtook the old anchor since the visit.
	primary.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
	return discussionPicks(primary, { ...preferences, limit: primary.length })
		.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size))
		.slice(0, 60);
}

// Keep the first few recommendations useful when almost nobody has voted.
// Only the optional supplement uses a one-story-per-title rule. The full chart,
// discussions and timeline keep separate stories, editions and episodes.
function storyKeys(post: Post) {
	if (post.user?.verification?.kind !== 'official') return keys(post);
	const result = keys(post, true);
	const title = storyTitle((post.text ?? '').normalize('NFKC'));
	if (title) result.push('title:' + title);
	return result;
}

function storyTitle(text: string) {
	const title = /《([^《》\n]{1,100})》/u.exec(text);
	return title && editionTitle(title[1], text.slice(title.index + title[0].length)).toLowerCase().replace(/\s+/gu, '');
}

export const discoveryMinimum = 5;

type Feedback = { hidden: string[]; reduced: Set<string>; viewed: Set<string> };

export function unreadRecommendations<T extends Post>(posts: T[], { viewed, reduced }: Feedback) {
	return posts.filter(post => !viewed.has(post.id) && !post.tags?.some(tag => matchesTopic(tag, reduced)));
}

export function fillRecommendations<T extends Post>(primary: T[], rows: T[], preferences: Feedback) {
	const { hidden, viewed } = preferences;
	const preferred = unreadRecommendations(primary, preferences);
	if (preferred.length >= discoveryMinimum) return primary;
	const seen = storyIndex([...primary, ...rows.filter(post => viewed.has(post.id))].flatMap(storyKeys));
	const candidates = discussionPicks(unreadRecommendations(rows, preferences), {
		hidden, limit: rows.length,
	}).map(post => ({ post, keys: storyKeys(post), news: post.user?.verification?.kind === 'official' }))
		.filter(row => {
			const text = row.post.text ?? '';
			const body = text.replace(/(?:https?:\/\/|[#@＃])\S+|\s/giu, '');
			if (new Set(body).size < 7) return false;
			return row.news ? body.length >= 40 && row.keys.some(key => key.startsWith('title:')) && row.keys.some(key => key.startsWith('url:https://')) : body.length >= 12;
		});
	const result = [...preferred];
	while (result.length < discoveryMinimum) {
		const last = result.at(-1)?.userId;
		const count = (id: string) => result.filter(post => post.userId === id).length;
		const choices = candidates.filter(row => !row.keys.some(key => seen.has(key)) &&
			row.post.userId !== last && count(row.post.userId) < 2);
		if (!choices.length) break;
		const cost = (row: typeof choices[number]) => Number(row.news) * 2 + count(row.post.userId);
		const next = choices.reduce((a, b) => cost(a) <= cost(b) ? a : b);
		result.push(next.post);
		next.keys.forEach(key => seen.add(key));
	}
	return result.concat(primary.filter(post => !preferred.includes(post))).slice(0, 60);
}
