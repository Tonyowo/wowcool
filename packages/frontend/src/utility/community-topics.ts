/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { parse } from 'mfm-js';
import { parseEpisode } from './watchlist.js';

export const topicLimit = 100;

// Use the same tag boundaries as the composer. Chinese input often surrounds the tag with #.
export function topicName(input: string): string | null {
	const tag = input.trim().replace(/^[#＃]/u, '').replace(/[#＃]$/u, '').trim().normalize('NFKC').toLowerCase();
	if (!tag || [...tag].length > 128 || tag.includes('\0')) return null;
	const nodes = parse('#' + tag);
	return nodes.length === 1 && nodes[0].type === 'hashtag' && nodes[0].props.hashtag === tag ? tag : null;
}

export function topicNames(values: unknown[]): string[] {
	const result = new Set<string>();
	for (const value of values) {
		const tag = typeof value === 'string' ? topicName(value) : null;
		if (tag) result.add(tag);
	}
	return [...result];
}

// Only a public group explicitly named for one work can suggest a return to its topic.
export function roomTopic(name: string): string | null {
	const title = /^(?:哇酷\s*)?《([^《》]+)》\s*(?:交流|同好|讨论|討論)群$/u.exec(name.trim())?.[1];
	const tag = title && topicName(title);
	return tag && [...tag].length >= 2 && !parseEpisode(tag) ? tag : null;
}

// Group discovery only. Do not use the parent name for work identity,
// subscriptions, episode progress or the actual discussion feed.
export function seriesRoomTopic(tag: string, work?: { title: string; category: string; parent?: string } | null) {
	if (!work || ['film', 'game'].includes(work.category)) return null;
	if (!['anime', 'tv'].includes(work.category) && !['anime', 'tv'].includes(work.parent ?? '')) return null;
	const name = work.title.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
	if (name !== tag || parseEpisode(tag)) return null;
	return seasonFamily(name);
}

export function seasonFamily(name: string) {
	const stem = /^(.{2,})第[一二三四五六七八九十1-9][一二三四五六七八九十0-9]?季$/u.exec(name)?.[1];
	return stem && !/(?:剧场版|劇場版|电影版|第[\d一二三四五六七八九十]+[季期篇章集部]|_ep\d+|part\d+)/iu.test(stem) ? topicName(stem) : null;
}

export function topicPath(tag: string) {
	return '/tags/' + encodeURIComponent(tag);
}

export function topicQuery(tags: readonly string[]) {
	return tags.map(tag => [tag]);
}

export type TopicActivity = {
	tag: string;
	authors: number;
	posts: number;
	latest: number;
	created: number | null;
	participated: boolean;
};

export function singleDeskTopic(row: TopicActivity) {
	return row.authors === 1 && /^(?:番剧|游戏|电影)资讯$/u.test(row.tag);
}

export function topicBoards(rows: readonly TopicActivity[], hidden: readonly string[]) {
	const excluded = new Set(hidden);
	const visible = rows.filter(row => !excluded.has(row.tag));
	// Keep multi-author conversations first. For ties, generic one-desk
	// labels yield to more specific topics without changing server rotation.
	const desk = (row: TopicActivity) => Number(singleDeskTopic(row));
	const hot = [...visible].sort((a, b) => b.authors - a.authors || desk(a) - desk(b));
	const active = [...visible].sort((a, b) => b.latest - a.latest);
	const fresh = visible.filter(row => row.created != null).sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
	return { hot, active, fresh };
}

export function suggestedTopics(candidates: string[], hidden: readonly string[], subscribed: readonly string[], hot: readonly TopicActivity[]) {
	const excluded = new Set([...hidden, ...subscribed, ...hot.map(row => row.tag)]);
	return topicNames(candidates).filter(tag => !excluded.has(tag)).slice(0, 5);
}
