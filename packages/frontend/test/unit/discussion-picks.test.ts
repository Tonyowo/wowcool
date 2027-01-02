/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { freshDiscovery, leadWithDiscussion, searchHighlights, newsTitle, newsRows, plazaOrder, fillRecommendations, recommendationFeed, editorialRun, plazaBreak, includeViewedCopies, catchUp, discussionPicks, rankInterests } from '@/utility/discussion-picks.js';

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

test('offers only one early break after the first desk post without changing plaza order', () => {
	const desk = { user: { username: 'game', host: null, verification: { kind: 'official' } } };
	const member = { user: { username: 'game', host: 'remote.test' } };
	const rows = [member, desk, desk, desk, desk];
	expect(plazaBreak(rows)).toBe(1);
	expect(plazaBreak(rows.slice(1))).toBe(0);
	expect(plazaBreak([member, ...rows])).toBe(-1);
	expect(plazaBreak([...rows.slice(0, 4), { ...desk, replyId: 'root' }])).toBe(-1);
	expect(rows[0]).toBe(member);
});

test('recognizes the same linked article with reordered parameters, preserving editions and different files', () => {
	const a = { ...pool[0], text: '[消息](https://example.org/story?season=2&ep=3&utm_source=feed)' };
	const b = { ...pool[1], text: 'https://example.org/story?ep=3&season=2' };
	const c = { ...pool[2], text: 'https://example.org/story?ep=4&season=2' };
	const viewed = new Set([a.id]);
	expect(includeViewedCopies([a, b, c], viewed)).toEqual(new Set([a.id, b.id]));
	expect(viewed.size).toBe(1);
	expect(discussionPicks([a, b, c], { limit: 3 })).toEqual([a, c]);
	const images = pool.slice(0, 2).map(post => ({ ...post, text: '同一场漫展的系列插画，每晚画完一张发到这里，欢迎大家分享自己的作品。', fileIds: [post.id] }));
	expect(discussionPicks(images, { limit: 2 })).toEqual(images);
});

test('rotates eligible authors and prioritizes unanswered matches only within the same feedback tier', () => {
	const options = { interests: ['ＦＩＬＭ'], hidden: [], viewed: new Set<string>() };
	const member = { ...pool[1], repliesCount: 0, user: { host: null } };
	const news = { ...member, ...pool[0], user: { host: null, verification: { kind: 'official' } } };
	expect(recommendationFeed([news], [member], options)).toEqual([member, news]);
	expect(recommendationFeed([news], [member], { ...options, interests: [] })).toEqual([news, member]);
	expect(recommendationFeed([news], [member], { ...options, viewed: new Set([member.id]) })).toEqual([news, member]);
	const repeat = { ...pool[2], userId: pool[0].userId };
	expect(discussionPicks([pool[0], pool[3], repeat, pool[1]], { limit: 4 })).toEqual([pool[0], pool[3], pool[1], repeat]);
});

test('a duplicate from a different author cannot resurface as an unread catch-up highlight', () => {
	const text = '最近在练《天空之城》，听过很多版本，还是最喜欢最初的钢琴独奏。 #音乐';
	const rows = returning.map((row, i) => ({ ...row, text: i === 0 || i === 3 ? text : null }));
	expect(catchUp(rows, now - day, new Set(['0']), [], now).map(post => post.id)).toEqual(['2', '4']);
});

test('the same article can prompt different member reviews and a duplicate never replaces the return anchor', () => {
	const source = ' https://example.org/story';
	const first = { ...pool[0], text: '看完这段介绍又去翻了一遍原作，发现动画在最后一个镜头里藏了个彩蛋。' + source };
	const other = { ...pool[1], text: '最喜欢原声里的木管乐器，画面里下起雨的时候，旋律也跟着慢了下来。' + source };
	const copy = { ...first, id: 'copy', userId: 'other' };
	const options = { interests: [], hidden: [], viewed: new Set<string>() };
	expect(recommendationFeed([copy, other, first], [], options)).toEqual([copy, other]);
	expect(recommendationFeed([copy, other, first], [], { ...options, returnRank: new Map([[first.id, 0]]) })).toEqual([first, other]);
});

test('only collapse short standalone repeats from one author in recommendations', () => {
	const a = { ...pool[0], text: '夏天的海边，想把日落画成一张明信片。🌅' };
	const copy = { ...a, id: 'copy' };
	const options = { hidden: [], reduced: new Set<string>(), viewed: new Set<string>(), interests: ['film'] };
	expect(recommendationFeed([a, copy], [], options)).toEqual([a]);
	expect(includeViewedCopies([a, copy], new Set([copy.id]))).toEqual(new Set([copy.id, a.id]));
	for (const extra of [
		{ fileIds: ['img'] }, { userId: 'other' }, { tags: ['film_ep2'] }, { poll: {} }, { channelId: 'other' },
		{ replyId: 'parent' }, { renoteId: 'quote' }, { cw: 'spoiler' }, { hasReplyVisibleContent: true },
	]) {
		expect(includeViewedCopies([a, { ...copy, ...extra }], new Set([a.id]))).toEqual(new Set([a.id]));
	}
});

const deskPost = (id: string, username = 'anime') => ({
	id, userId: username, createdAt: '2027-01-01T10:00:00Z', visibility: 'public',
	user: { username, host: null, verification: { kind: 'official' } },
});

test('a plaza break keeps first place, authors, episodes, cursor and date sections intact', () => {
	const news = Array.from({ length: 16 }, (_, i) => deskPost(String(i)));
	const second = { ...deskPost('ep2', 'artist'), user: { username: 'artist', host: null } };
	const first = { ...second, id: 'ep1' };
	const rows = [...news, second, first];
	expect(plazaOrder(rows, second.id)).toEqual([news[0], second, ...news.slice(1), first]);
	const incoming = [deskPost('newest'), deskPost('newer')];
	expect(plazaOrder([...incoming, ...rows], second.id, news[0].id)).toEqual([...incoming, ...plazaOrder(rows, second.id)]);
	expect(plazaOrder(rows, second.id, 'removed')).toBe(rows);
	expect(rows[16]).toBe(second);
	expect(plazaOrder(rows, 'deleted')).toBe(rows);
	expect(plazaOrder(rows.slice(13), second.id)).toEqual(rows.slice(13));
	expect(plazaOrder([...news, { ...second, createdAt: '2026-12-29T10:00:00Z' }], second.id)[1]).toBe(news[1]);
	expect(plazaOrder([...news, ...news.slice(0, 4), second], second.id)[1]).toBe(news[1]);
});

const article = (id: string, desk = 'game') => ({ ...deskPost(id, desk), text: '《星空》今日发布了新预告。下周上线。' });

test('news entries retain the complete opening sentence, including the work name after a question', () => {
	expect(newsTitle(article('1').text)).toBe('《星空》今日发布了新预告。');
	expect(newsTitle('如果星星会说话，会发生什么？《星空》开播。\n#星空')).toBe('如果星星会说话，会发生什么？《星空》开播。');
	expect(newsTitle('《今天也很可爱！》今日公映。下周上线。')).toBe('《今天也很可爱！》今日公映。');
	for (const text of [null, '短讯', 'https://example.org', '$[x2 星星亮晶晶]', '一'.repeat(111), ':smile: 作品上线了']) {
		expect(newsTitle(text)).toBe('');
	}
});

test('a plaza card keeps up to four labelled links, without shrinking earlier posts on pagination', () => {
	const rows = ['game', 'anime', 'movie', 'movie', 'game', 'game', 'game'].map((name, i) => article(String(i), name));
	expect([...newsRows(rows)]).toEqual(['1', '2', '3', '4', '6']);
	expect([...newsRows(rows.slice(0, 3))]).toEqual(['1', '2']);
	expect([...newsRows(rows, undefined, 1)]).toEqual(['1', '3', '4', '5', '6']);
	expect([...newsRows(rows, 'movie')]).toEqual(['1', '5', '6']);
	const now = new Date(2027, 0, 2, 11).getTime();
	const at = (minutes: number) => ({ ...article(String(minutes)), createdAt: new Date(now - minutes * 60000).toISOString() });
	expect([...newsRows([at(0), at(120), at(121), at(119)])]).toEqual(['120']);
	expect(newsRows([at(650), at(670)]).size).toBe(0);
});

test('members, protected posts, active conversations and ad slots break an editorial run', () => {
	const a = article('a');
	const b = article('b');
	const c = article('c');
	for (const change of [{ user: { ...b.user, host: 'other.example' } }, { user: { username: 'game', host: null } },
		{ visibility: 'followers' }, { replyId: 'reply' }, { renoteId: 'post' }, { channelId: 'room' }, { cw: '' },
		{ privateAudience: 'friends' }, { isHidden: true }, { hasReplyVisibleContent: true }, { deletedAt: 'now' },
		{ fileIds: ['image'] }, { repliesCount: 1 }, { poll: {} }, { text: null }, { _shouldInsertAd_: true }]) {
		expect(newsRows([a, { ...b, ...change }, c], undefined, -1, true).size).toBe(0);
	}
	expect(newsRows([a, { ...b, _shouldInsertAd_: true }]).has('b')).toBe(true);
});

test('featuring an original in the next page preserves the preceding page and every individual id', () => {
	const page = Array.from({ length: 20 }, (_, i) => article(String(i)));
	const member = deskPost('m', 'artist');
	const next = [...page, ...Array.from({ length: 29 }, (_, i) => article('n' + i)), member];
	expect(plazaOrder(next, member.id, 'n0')).toBe(next);
	const displayed = plazaOrder(next, member.id, 'n0', 30);
	expect(displayed.slice(0, 20)).toEqual(page);
	expect(displayed[21]).toBe(member);
	expect(new Set(displayed.map(post => post.id))).toEqual(new Set(next.map(post => post.id)));
});

test('a shared calendar preserves different works and editions while bare links and multi-source copies match', () => {
	const link = 'https://news.test/releases';
	const a = { ...deskPost('a'), text: '《月光》第1季 ' + link + '?utm_source=social https://example.net/trailer' };
	const b = { ...deskPost('b'), text: '《月光》第2季 ' + link };
	const c = { ...deskPost('c'), text: '《花火》 ' + link };
	const copy = { ...deskPost('copy'), text: '《月光》第1季 ' + link + ' https://example.net/trailer' };
	const bare = { ...pool[0], text: link };
	const rows = [a, b, copy, c, bare];
	expect(discussionPicks(rows, { limit: 5 })).toEqual([a, b, c]);
	expect(includeViewedCopies(rows, new Set(['a']))).toEqual(new Set(['a', 'copy', bare.id]));
	expect(discussionPicks([a], { displayed: [bare], limit: 1 })).toEqual([]);
});

test('keeps new reports about a game even when both posts lead with the Steam store listing', () => {
	const store = 'https://store.steampowered.com/app/1234/';
	const preview = { ...deskPost('preview', 'game'), text: '《踢罐子》即将发售 ' + store + ' https://press.test/preview' };
	const release = { ...deskPost('release', 'game'), text: '《踢罐子》今日发售 ' + store + ' https://press.test/release' };
	const copy = { ...deskPost('copy', 'game'), text: '《踢罐子》发售 https://press.test/release?utm_source=feed' };
	expect(discussionPicks([release, preview, copy], { limit: 3 })).toEqual([release, preview]);
	expect(includeViewedCopies([release, preview, copy], new Set(['preview']))).toEqual(new Set(['preview']));
});

const animeReport = {
	id: 'press', userId: 'desk', user: { username: 'anime', host: null, verification: { kind: 'official' } },
	visibility: 'public', tags: ['动画'], text: '《迷宫饭》第二季公布新消息。 https://example.org/news/2',
};
const peerPost = {
	id: 'original', userId: 'fan', user: { username: 'fan', host: null },
	visibility: 'public', tags: ['游戏'], text: '有人也在试四角农场吗？想看看大家怎么分区。',
};

test('discovery opens with a nearby member but respects subscribed interests and leaves source order intact', () => {
	const rows = [animeReport, peerPost];
	expect(leadWithDiscussion(rows)).toEqual([peerPost, animeReport]);
	expect(leadWithDiscussion(rows, ['动画'])).toEqual([animeReport, peerPost]);
	expect(leadWithDiscussion([animeReport, { ...peerPost, tags: ['动画'] }], ['动画'])[0].id).toBe(peerPost.id);
	expect(rows[0]).toBe(animeReport);
	expect(leadWithDiscussion([animeReport, { ...peerPost, text: '', fileIds: ['art'] }])[0].id).toBe(peerPost.id);
});

test('never boosts private, gated, reposted, automated, or bare link results as original discussion', () => {
	for (const patch of [
		{ visibility: 'followers' }, { privateAudience: {} }, { isHidden: true }, { hasReplyVisibleContent: true },
		{ replyId: 'reply' }, { renoteId: 'quote' }, { tags: ['动画_ep3'] }, { channelId: 'channel' }, { cw: '' }, { files: [{ isSensitive: true }] },
		{ user: { ...peerPost.user, isBot: true } }, { user: { ...peerPost.user, host: 'remote.example' } },
		{ text: 'https://example.org #游戏' },
	]) expect(leadWithDiscussion([animeReport, { ...peerPost, ...patch }])[0]).toBe(animeReport);
});

test('mixed previews avoid repeated sources while retaining distinct seasons and separate member perspectives', () => {
	const duplicate = { ...animeReport, id: 'again', text: animeReport.text + '?utm_source=test' };
	const other = { ...animeReport, id: 'other', text: animeReport.text.replace('第二季', '第一季') };
	expect(searchHighlights([animeReport, duplicate, other, peerPost])).toEqual([peerPost, animeReport, other]);
});

test('fresh discovery avoids recent copies while keeping sparse, reduced and all-read fallbacks usable', () => {
	const rows = [peerPost, animeReport, { ...peerPost, id: 'recent' }];
	const recent = new Set(['recent']);
	const prefs = { hidden: [], viewed: recent, reduced: new Set<string>() };
	expect(freshDiscovery(rows, prefs, recent)).toEqual(rows.slice(0, 2));
	expect(freshDiscovery(rows, prefs, new Set())).toEqual(rows);
	expect(freshDiscovery(rows, { ...prefs, reduced: new Set(['游戏']) }, recent)).toEqual(rows);
	expect(freshDiscovery(rows, { ...prefs, viewed: new Set(rows.map(row => row.id)) }, recent)).toEqual(rows);
});
