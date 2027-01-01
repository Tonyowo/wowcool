/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomId } from '@/utility/random-id.js';
import { normalizeQuery } from '@/utility/community-history.js';
import { topicName } from '@/utility/community-topics.js';
import type { HistoryEntry } from '@/utility/community-history.js';

const modes = ['latest', 'popular', 'media', 'poll'] as const;
export type SearchFilter = typeof modes[number];

// Only persist an opaque reference to an existing, opt-in search history entry.
// Clearing that record also invalidates any browser history references to it.
export function readSearch(account: string | undefined, items: HistoryEntry[], tabs: { key: string }[]) {
	const saved = window.history.state?.communitySearch;
	if (!account || saved?.account !== account || typeof saved.session !== 'string') return null;
	const [id, tab, filter] = saved.session.split(':');
	const term = items.find(item => item.id && item.id === id)?.value;
	if (!term || searchPrompt(term) || !tabs.some(item => item.key === tab) || !modes.includes(filter)) return null;
	return { term, tab: tab as string, filter: filter as SearchFilter };
}

export function saveSearch(account: string | undefined, session?: string) {
	try {
		const state = { ...window.history.state };
		if (account && session) state.communitySearch = { account, session };
		else delete state.communitySearch;
		delete state.communityPosition;
		window.history.replaceState(state, '');
	} catch {
		// Private browsing can deny history writes. Searching must still work.
	}
}

// Bind a submitted term to this navigation only. Never put private queries in the URL.
const pending = new WeakMap<object, string>();

export function stageSearch(route: object, term: string) {
	pending.set(route, term);
}

export function takeSearch(route: object) {
	const term = pending.get(route);
	pending.delete(route);
	return term;
}

// Only keep public topic names in memory. Never cache typed searches or user results.
let suggestions: { account: string; expires: number; tags: string[] } | undefined;

export async function quickSearchTopics(account: string, load: () => Promise<string[]>, signal: AbortSignal) {
	if (suggestions?.account === account && performance.now() < suggestions.expires) return suggestions.tags;
	const tags = await load();
	if (!signal.aborted) suggestions = { account, expires: performance.now() + 30000, tags };
	return tags;
}

// Free text may contain several words. Only join them in a topic field
// when the user has explicitly delimited a single title or hashtag.
export function topicSearchName(input: string) {
	const raw = normalizeQuery(input);
	return /^《[^《》]+》$|^#[^#]+#$/u.test(raw) ? searchTerms(raw).tag : topicName(raw);
}

export function searchPrompt(input: string) {
	const raw = normalizeQuery(input);
	if (/^[@\s]+$/u.test(raw)) return 'user';
	if (/^[#\s]+$/u.test(raw)) return 'topic';
	if (/^《\s*》?$/u.test(raw)) return 'work';
	return null;
}

export function searchTerms(input: string) {
	const raw = normalizeQuery(input);
	const handle = raw.startsWith('@');
	const hashtag = raw.startsWith('#');
	const title = raw.match(/^《([^《》]+)》$/u)?.[1].trim();
	const tag = handle ? null : topicName(hashtag && !raw.endsWith('#') ? raw : (title || raw).replace(/\s+/gu, ''));
	const text = hashtag && tag ? tag : title || raw;
	const scopes = handle ? ['users', 'notes']
		: hashtag ? ['topics', 'notes']
			: title ? ['works', 'topics', 'notes']
				: ['works', 'topics', 'users', 'notes'];
	return { scopes, tag, handle, hashtag, quoted: !!title, workQuery: title ? raw : text, text: searchPrompt(raw) ? '' : text };
}

export function matchingHistory(items: HistoryEntry[], input: string) {
	const key = normalizeQuery(input).toLowerCase();
	const match = (item: HistoryEntry) => normalizeQuery(item.value).toLowerCase();
	return items.filter(item => match(item) !== key && match(item).includes(key))
		.sort((a, b) => Number(match(b).startsWith(key)) - Number(match(a).startsWith(key)))
		.slice(0, key ? 3 : 5).map(item => item.value);
}

// Mobile navigation may evict the discovery view. Keep one query in memory,
// keyed by an opaque history marker, never by a URL or a persisted search term.
let discoverySearch: { account: string; entry: string; query: string; path: string } | undefined;

export function rememberDiscoverySearch(account: string, query: string) {
	if (!query) {
		if (discoverySearch?.account === account) discoverySearch = undefined;
		return;
	}
	const entry = randomId();
	try {
		window.history.replaceState({ ...window.history.state, discoverySearchEntry: entry }, '');
		discoverySearch = { account, entry, query, path: window.location.href };
	} catch {
		// Navigation must still work when WebKit limits history writes.
	}
}

export function returningDiscoverySearch(account: string) {
	if (discoverySearch?.account === account && discoverySearch.path === window.location.href &&
		discoverySearch.entry === window.history.state?.discoverySearchEntry) return discoverySearch.query;
	return undefined;
}
