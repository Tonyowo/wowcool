/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { fillRecommendations, recommendationFeed, editorialRun, catchUp, discussionPicks, rankInterests } from '@/utility/discussion-picks.js';

const pool = ['film', 'film', 'anime', 'game'].map((tag, i) => ({ id: String(i), userId: String(i), tags: [tag] }));

test('prefers unread posts and a different topic, retaining the full feed', () => {
	const result = discussionPicks(pool, { limit: 4, viewed: new Set(['3']) });
	expect(result.map(post => post.id)).toEqual(['0', '2', '1', '3']);
	expect(pool[1].id).toBe('1');
});

test('suppresses duplicate articles across cards, keeping distinct episodes', () => {
	const posts = ['1&utm_source=test', '1', '2', '2&fbclid=x'].map((q, i) => ({ ...pool[i], text: 'https://example.org/watch?episode=' + q }));
	expect(discussionPicks(posts, { displayed: [posts[0]], limit: 2 })).toEqual([posts[2]]);
});

test('independent comments on the same work are not duplicate articles', () => {
	const link = '[月光](https://wowcool.moe/works/12345678-1234-1234-1234-123456789abc)';
	const a = { ...pool[0], text: '最后十分钟让我想起一件很久以前的事。\n' + link };
	const b = { ...pool[1], text: '画面质感很棒，内嵌字幕对新手很友好。\n' + link };
	const options = { hidden: [], reduced: new Set<string>(), viewed: new Set<string>(), interests: ['film'] };
	expect(recommendationFeed([a, b, { ...a, id: 'copy' }], [], options)).toEqual([a, b]);
	expect(fillRecommendations([], [a, b], { ...options, viewed: new Set([a.id]) })).toEqual([b]);
});

test('respects hidden episode series and repeated text even when authors differ', () => {
	const text = '这是同一篇反复发布的文章，虽然来自不同账号，也只需要展示一条完整的内容。';
	const posts = pool.map(item => ({ ...item, text }));
	posts[0].tags = ['film_ep12'];
	expect(discussionPicks(posts, { hidden: ['film'], limit: 2 })).toEqual([posts[2]]);
});

const now = Date.parse('2026-12-23T12:00:00Z');
const day = 86400000;
const returning = Array.from({ length: 7 }, (_, i) => ({
	id: String(i), userId: String(i), tags: ['tag' + i], createdAt: new Date(now - i * 3600000).toISOString(), repliesCount: i === 3 ? 4 : 1,
}));

test('catch-up stays quiet on short visits, small backlogs or stale feeds', () => {
	expect(catchUp(returning, now - 3600000, new Set(), [], now)).toEqual([]);
	expect(catchUp(returning.slice(0, 4), now - day, new Set(), [], now)).toEqual([]);
	expect(catchUp(returning, now - day, new Set(['1', '2', '3']), [], now)).toEqual([]);
	expect(catchUp(returning, now - day, new Set(), [], now + 8 * day)).toEqual([]);
	expect(catchUp(returning.map(row => ({ ...row, repliesCount: 0 })), now - day, new Set(), [], now)).toEqual([]);
});

test('catch-up excludes read and hidden discussions and leaves chronology intact', () => {
	expect(catchUp(returning, now - day, new Set(['0']), ['tag3'], now).map(row => row.id)).toEqual(['2', '4']);
	expect(catchUp(returning, now - day, new Set(), [], now)[0].id).toBe('3');
	expect(returning[0].id).toBe('0');
});

test('recent participation matters, explicit follows weigh more, stale popularity fades', () => {
	const posts = [...returning.slice(0, 3), { ...returning[3], repliesCount: 500, createdAt: new Date(now - day * 30).toISOString() }];
	expect(rankInterests(posts, ['tag2', 'tag3'], ['tag1'], now).map(row => row.id)).toEqual(['2', '1', '0', '3']);
});

test('only suggests discussion on a local official streak without moving the posts', () => {
	const account = { user: { username: 'movie', host: null, verification: { kind: 'official' } } };
	const list = Array(4).fill(account);
	expect(editorialRun(list)).toBe(true);
	expect(editorialRun(list.slice(1))).toBe(false);
	expect(editorialRun([{ user: { username: 'other', host: null } }, ...list])).toBe(false);
	expect(editorialRun([{ user: { ...account.user, host: 'test.example' } }, ...list])).toBe(false);
	expect(editorialRun([{ ...account, renoteId: 'id' }, ...list])).toBe(false);
});

test('combines charts with original discussion without losing the author or repeating the same link', () => {
	const a = { ...pool[0], text: 'https://example.org/news?utm_source=test' };
	const b = { ...pool[1], text: 'https://example.org/news' };
	const options = { interests: ['game'], hidden: ['anime'], viewed: new Set<string>() };
	expect(recommendationFeed([a, ...pool.slice(2)], [b, a], options).map(n => n.id)).toEqual(['3', '0']);
	expect(recommendationFeed([a, ...pool.slice(2)], [b, a], { ...options, reduced: new Set(['game']) }).map(n => n.id)).toEqual(['0', '3']);
	expect(recommendationFeed([a, ...pool.slice(2)], [b, a], { ...options, viewed: new Set(['3']) }).map(n => n.id)).toEqual(['0', '3']);
});

test('adds unseen subscriptions without displacing the first discussion or repeating its source', () => {
	const options = { interests: ['film'], hidden: ['anime'], reduced: new Set(['game']), viewed: new Set(['read']) };
	const chart = { ...pool[0], text: 'https://example.org/story' };
	const extra = ['read', 'new', 'another', 'third', 'fourth'].map(id => ({ ...pool[0], userId: id, id }));
	const result = recommendationFeed([chart], [pool[1]], options, [
		{ ...chart, id: 'same', text: chart.text + '?utm_source=press' },
		{ ...pool[3], tags: ['game_ep12'] }, pool[2], ...extra,
	]);
	expect(result.map(post => post.id)).toEqual(['0', '1', 'new', 'another', 'third']);
});

test('gives unanswered originals a chance within a shared interest only', () => {
	const base = { ...returning[0], repliesCount: 0 };
	const news = { ...base, user: { verification: { kind: 'official' } } };
	const peer = { ...base, id: 'peer', user: { isBot: false } };
	const posts = [news, { ...peer, id: 'quote', renoteId: 'other' }, { ...peer, id: 'locked', hasReplyVisibleContent: true, repliesCount: 99 }, peer];
	expect(rankInterests(posts, ['tag0'], [], now)[0]).toBe(peer);
	expect(rankInterests(posts, [], [], now)[0]).toBe(news);
});

test('reduced topics do not leapfrog a fresh post just for a change of author', () => {
	const options = { interests: [], hidden: [], viewed: new Set<string>(), reduced: new Set(['game']) };
	const [a, b, , c] = pool;
	const repeated = { ...b, userId: a.userId };
	expect(recommendationFeed([a, c, repeated], [], options)).toEqual([a, repeated, c]);
	const url = 'https://example.org/film';
	expect(recommendationFeed([{ ...a, text: url }], [], { ...options, hidden: ['film'] },
		[{ ...pool[2], text: url }])).toHaveLength(1);
});

test('fills sparse feeds with varied, sourced stories, respecting title, edition, hidden and feedback', () => {
	const options = { hidden: ['hidden'], viewed: new Set(['read']), reduced: new Set(['skip']) };
	const story = (id: string, userId: string, title: string, tags: string[] = []) => ({
		id, userId, user: { verification: { kind: 'official' } }, tags,
		text: title + '今天放出首张制作海报，预计会在明年五月上映。这是导演的第一部长片，采用了传统的手绘技法。 https://example.org/story/' + id,
	});
	const rows = [
		story('a', 'film', '《月光》第1季'), story('duplicate', 'anime', '《月光》第1季'), story('b', 'anime', '《月光》第2季'),
		story('skip', 'game', '《游戏》', ['skip']), story('read', 'game', '《竞技》'), story('old', 'film', '《竞技》'),
		story('generic', 'film', '新资讯汇总'), story('hidden', 'game', '《月光》', ['hidden']), story('c', 'film', '《海边》'),
	];
	const other = { id: 'member', userId: 'new', text: '这个周末去看了一个新展览，推荐给喜欢漫画的朋友。' };
	expect(fillRecommendations([other], rows, options).map(row => row.id)).toEqual(['member', 'a', 'b', 'c']);
	expect(fillRecommendations(rows.slice(0, 5), [], { ...options, viewed: new Set(), reduced: new Set() })).toEqual(rows.slice(0, 5));
});

test('related multi-source stories use the external article, keeping a shared catalogue page available', () => {
	const options = { interests: ['film'], hidden: [], viewed: new Set<string>(), reduced: new Set<string>() };
	const link = 'https://example.org/works/12345678-1234-1234-1234-123456789abc';
	const source = 'https://press.test/news/one?utm_source=social';
	const news = (id: string, article: string) => ({
		id, userId: id, text: '《' + id + '》新预告 ' + article + ' ' + link, tags: ['film'], user: { verification: { kind: 'official' } },
	});
	const original = news('电影版', source);
	const followup = news('电视剧', 'https://press.test/news/two');
	const same = news('电影预告', 'https://press.test/news/one');
	expect(recommendationFeed([original], [], options, [same, followup])).toEqual([original, followup]);
	expect(recommendationFeed([], [], { ...options, viewed: new Set([original.id]) }, [original, same, followup])).toEqual([followup]);
});

test.each([
	['《月光》（Moon）第一季', '《月光》（Moon）第二季'],
	['《月光》第 1 季', '《月光》第 2 季'],
	['《进击的巨人》最终季 完结篇 前篇', '《进击的巨人》最终季 完结篇 后篇'],
	['《月光》「冬之篇」', '《月光》「春之篇」'],
])('preserves different editions of %s and %s in sparse recommendations', (first, second) => {
	const rows = [first, second].map((title, index) => ({
		id: String(index), userId: 'author-' + index, user: { verification: { kind: 'official' } },
		text: title + '公开了新一版预告和最新主视觉图，同时宣布下周将公布制作团队的长篇访谈和全新制作花絮。 https://example.org/' + index,
	}));
	expect(fillRecommendations([], rows, { hidden: [], viewed: new Set(), reduced: new Set() })).toEqual(rows);
});

test('interleaves different news desks without dropping stories or promoting read entries', () => {
	const news = ['movie', 'game', 'anime', 'movie', 'game', 'anime'].map((username, i) => ({
		id: 'news' + i, userId: username, user: { username, host: null, verification: { kind: 'official' } },
	}));
	const rows = [...news, ...pool.slice(0, 2)];
	const order = discussionPicks(rows, { limit: 8 });
	expect(order).toEqual([news[0], news[1], pool[0], news[2], news[3], pool[1], news[4], news[5]]);
	expect(discussionPicks(rows, { limit: 6, viewed: new Set(['0', '1']) })).toEqual(news);
});

test('deduplicates a news source even with a catalogue link but keeps distinct episodes', () => {
	const rows = ['1&utm_medium=social', '1', '2'].map((ep, i) => ({
		id: String(i), userId: 'movie', user: { username: 'movie', host: null, verification: { kind: 'official' } },
		text: 'https://news.example/story?ep=' + ep + ' https://wowcool.moe/works/12345678-1234-1234-1234-123456789abc',
	}));
	expect(discussionPicks(rows, { limit: 3 })).toEqual([rows[0], rows[2]]);
});
