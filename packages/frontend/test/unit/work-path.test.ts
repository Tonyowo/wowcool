/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { discussionTopic, editorialTitle, editorialSearchFallback, editorialSearchTerm, exactEditorialWork, exactSeasonWork, newsSeason, notePreviewCards, workPath } from '@/utility/work-path.js';

test('only local work links with valid routes become cards', () => {
	const origin = 'https://example.test';
	const id = '00000000-1234-5678-9000-000000000000';
	const path = '/works/' + id;
	for (const suffix of ['', '?section=discussion', '?section=subtitles', '?review=alice', '?review=' + id + '&reply=' + id]) {
		expect(workPath(origin + path + suffix, origin)).toBe(path + suffix);
	}
	for (const link of [origin + '.invalid' + path, origin + '@other.test' + path, origin + path + '/edit', origin + '/works/no', origin + path + '?section=other', origin + path + '?section=subtitles&redirect=x', origin + path + '?redirect=x']) {
		expect(workPath(link, origin)).toBe('');
	}
});

test('news reserves the last preview for the first exact work without displacing the lead source', () => {
	const sources = ['lead', 'trailer', 'third'].map(link => ({ link, path: '' }));
	const work = { link: 'work', path: '/works/00000000-1234-5678-9000-000000000000' };
	const cards = [...sources, work, { ...work, link: 'second' }];
	expect(notePreviewCards(cards, true)).toEqual([sources[0], sources[1], work]);
	expect(notePreviewCards(cards, false)).toEqual(sources);
	expect(notePreviewCards([sources[0], work, ...sources.slice(1)], true)).toEqual([sources[0], work, sources[1]]);
	expect(notePreviewCards(sources, true)).toEqual(sources);
	expect(cards).toHaveLength(5);
});

test('a search hint restores title spacing and preserves a specific season or part', () => {
	for (const [topic, text, title] of [
		['chillrepairshop', '《Chill Repair Shop》登陆移动端', 'Chill Repair Shop'],
		['进击的巨人', '《进击的巨人》最终季 完结篇 后篇', '进击的巨人最终季 完结篇 后篇'],
		['攻壳机动队第二季', '《攻壳机动队》第三季和第二季', '攻壳机动队第二季'],
		['examplepart2', '《Example》 Part 2 开播', 'Example Part 2'],
		['黎明', '《黎明》第二季', '黎明第二季'],
		['萤火虫的出嫁', '《萤火虫的出嫁》（ホタルの嫁入り）第2季确定', '萤火虫的出嫁第2季'],
		['青之芦苇', '《青之芦苇》第二季的后半部分', '青之芦苇第二季 后半部分'],
		['星空', '《星空》第3季（后篇）开播', '星空第3季 后篇'],
		['星空', '《星空》第三季（下）开播', '星空第三季 下'],
		['星空', '《星空》终章开播', '星空终章'],
		['星空', '《星空》外传上线', '星空外传'],
		['咒术回战', '《咒术回战》第四季「死灭回游 后篇」定档', '咒术回战第四季 死灭回游 后篇'],
		['间谍过家家', '《间谍过家家》第二部剧场版公开海报', '间谍过家家第二部剧场版'],
		['电锯人', '《电锯人 刺客篇》接续《蕾塞篇》的故事', '电锯人 刺客篇'],
		['复仇者联盟5', '《复仇者联盟 5：毁灭之日》上映', '复仇者联盟5'],
		['电影节', '独立电影《Memorial》在当地首映', 'Memorial'],
		['sunmoon', '配乐《光》与电影《Sun & Moon》', 'Sun & Moon'],
	]) {
		expect(editorialSearchTerm(topic, text)).toBe(title);
	}
});

test('ignore ambiguous topics, unavailable titles and already-linked news', () => {
	expect(editorialSearchTerm(null, '《作品》')).toBeNull();
	expect(editorialSearchTerm('2026', '年末总结')).toBeNull();
	expect(editorialSearchTerm('电影票房', '北美电影票房迎来里程碑 #电影票房')).toBeNull();
	expect(editorialSearchTerm('Steam', '同时发售《星空》和《银河》 #Steam')).toBeNull();
	expect(editorialSearchTerm('星空第二季', '《星空》第三季开播 #星空第二季')).toBeNull();
	expect(editorialSearchTerm('星空', '《星空》第一季与《星空》第二季')).toBeNull();
	expect(editorialSearchTerm('影视', '据《综艺》报道，首映现场人潮拥挤')).toBeNull();
	expect(editorialSearchTerm('电影资讯', '平台 https://example.test/《不可信》')).toBeNull();
	expect(editorialSearchTerm('作品', '《作品》 https://example.test/works/00000000-1234-5678-9000-000000000000', 'https://example.test')).toBeNull();
});

test('a mismatched season or part never becomes a quick subscription or a work search', () => {
	for (const [topic, body] of [
		['星空第二季', '《星空》第三季开播'],
		['星空第二季', '《星空》宣布第三季制作决定'],
		['星空_S2', '《星空 第三季》开播'],
		['星空前篇', '《星空》后篇公开'],
		['星空第二季上篇', '《星空》第2季（下）'],
		['星空后传', '《星空》宣布推出前传'],
		['星空_ep2', '《星空》第二集'],
	]) {
		const text = body + ' #番剧资讯 #' + topic;
		expect(discussionTopic(['番剧资讯', topic], undefined, text)).toBeNull();
		expect(editorialSearchTerm(topic, text)).toBeNull();
		expect(editorialTitle('anime', text)).toBeNull();
	}
	const matching = '《星空》第二季（后篇）开播 #番剧资讯 #星空_S2';
	expect(discussionTopic(['番剧资讯', '星空_S2'], undefined, matching)).toBe('星空_S2');
	expect(editorialSearchTerm('星空_S2', matching)).toBe('星空第二季 后篇');
	expect(discussionTopic(['星空', '星空_S2'], '星空')).toBeNull();
	expect(editorialSearchTerm('星空', '《星空》宣布第三季开播')).toBe('星空 第三季');
});

test('Latin aliases and credits must match whole words even when surrounded by Chinese', () => {
	const query = { query: '星空', category: 'game' };
	const work = { title: '星空', category: 'game', mediaInfo: '开发：Itch', aliases: 'Tea' };
	const text = '《星空》登陆 Steam 和 Switch';
	expect(exactEditorialWork(query, [work], text)).toBeUndefined();
	expect(exactEditorialWork(query, [work], text + '，由Itch开发')).toBe(work);
	expect(exactEditorialWork(query, [work], text + '，英文名为 Tea。')).toBe(work);
});

test('TV announcements are distinct from film adaptations and ambiguous crossovers', () => {
	for (const kind of ['电视剧', '网飞剧', '真人剧', '港剧', '台剧', '泰剧']) {
		expect(editorialTitle('movie', kind + '《星空》首播 #电影资讯')?.category).toBe('tv');
		expect(editorialTitle('movie', kind + '《星空》将登上大银幕')).toBeNull();
	}
	expect(editorialTitle('movie', '《星空》重返大银幕')?.category).toBe('film');
	expect(editorialTitle('movie', '《沙丘3》的中国首映礼定档。导演和主演聊了这次怎么拍保罗的终章。')?.query).toBe('沙丘3');
	expect(editorialTitle('movie', '《勇敢者游戏3：失控世界》今天在美国、日本院线上映，系列迎来最终章！')?.category).toBe('film');
	expect(editorialTitle('movie', '《星空》公布海报，宣布推出最终章')).toBeNull();
});

test('only unique same-medium exact titles resolve after a catalogue sync', () => {
	const query = editorialTitle('game', '今天发售《Lunar Legend》！ #游戏资讯')!;
	const text = 'Example Studio 开发的《Lunar Legend》';
	const work = { title: 'Lunar Legend', category: 'action', parent: 'game', mediaInfo: '开发：Example Studio', aliases: '' };
	expect(query).toEqual({ category: 'game', query: work.title });
	expect(exactEditorialWork(query, [work], text)).toEqual(work);
	expect(exactEditorialWork(query, [work, work], text)).toBeUndefined();
	expect(exactEditorialWork(query, [{ ...work, title: 'Lunar Legend II' }], text)).toBeUndefined();
	expect(exactEditorialWork(query, [{ ...work, category: 'film' }], text)).toBeUndefined();
	expect(exactEditorialWork(query, [work], '射击游戏《Lunar Legend》在 Steam 发售 #LunarLegend')).toBeUndefined();
	expect(exactEditorialWork(query, [{ ...work, aliases: 'Lunar Legend' }], '《Lunar Legend》')).toBeUndefined();
	expect(exactEditorialWork(query, [{ ...work, aliases: '月之传说' }], '《Lunar Legend》（月之传说）')).toBeTruthy();
	expect(editorialTitle('movie', '电视剧《漫长的季节》首播')?.category).toBe('tv');
	expect(editorialTitle('movie', '网剧《漫长的季节》开播 #电影资讯')?.category).toBe('tv');
	expect(editorialTitle('movie', '日剧《星空》要拍成全新电影了')).toBeNull();
	expect(editorialTitle('movie', '据《综艺》报道，新片将于周五公映')).toBeNull();
	expect(editorialTitle('alice', '《Lunar Legend》')).toBeNull();
});

test('do not infer series, seasons, episodes, adaptations, multi-title or split-part news', () => {
	for (const suffix of ['前传', '后传', '终章', '的终章', '新动画', '电影版', '（原名）前传', ' 预告 #星空终章', ' 预告 #星空前传',
		'宣布推出前传', '确认制作后传', '将推出电影版', '终于迎来了最终章', '预告 #星空_S2', '预告 #星空_ep2']) {
		expect(editorialTitle('anime', '《星空》' + suffix)).toBeNull();
	}
	for (const suffix of ['最终季', ' 第 2 季', '第二季度', '第三集', '（后篇）', '完結編', '第2部', ' Part 2', 'Part2', '第2クール', 'S2', ' 预告 #进击的巨人第二季', ' 预告 #进击的巨人S2', ' Ⅱ', '剧场版', '动画化', '联动', '和《另一部》']) {
		expect(editorialTitle('anime', '《进击的巨人》' + suffix)).toBeNull();
	}
});

test('untagged news offers search without guessing the parent or crossing editions', () => {
	const hint = (text: string, tags: string[] = []) => editorialSearchFallback(text, tags, 'https://example.test');
	expect(hint('《银河》第二季公开新图')).toBe('银河第二季');
	expect(hint('《银河》「决战篇」第一章即将上映')).toBe('银河 决战篇第一章');
	expect(hint('《银河》S3', ['银河第二季'])).toBeNull();
	expect(hint('《银河》后篇', ['银河前篇'])).toBeNull();
	expect(hint('《银河》与《旅人》')).toBeNull();
	expect(hint('《银河》', ['银河_ep2'])).toBeNull();
	expect(hint('《银河》 https://example.test/works/already')).toBeNull();
});

test('season cards require matching copy, tag, edition and category', () => {
	const text = '《迷宫饭》第二季公开消息。 #番剧资讯 #迷宫饭第二季';
	const tag = '迷宫饭第二季';
	const query = newsSeason('anime', text, tag)!;
	const work = { title: '迷宫饭 第二季', tag, category: 'anime', mediaInfo: '季：2' };
	expect(query).toMatchObject({ query: tag, category: 'anime' });
	expect(exactSeasonWork(query, [work])).toBe(work);
	expect(exactSeasonWork(query, [work, work])).toBeUndefined();
	for (const change of [{ category: 'game', parent: 'anime' }, { title: '迷宫饭 第一季' }, { title: '迷宫饭 第二季 下篇' }, { tag: '迷宫饭' }, { mediaInfo: '季：1' }]) {
		expect(exactSeasonWork(query, [{ ...work, ...change }])).toBeUndefined();
	}
	for (const tail of ['第3集', '（后篇）', ' Part 2', ' 剧场版', '的下部', '与《其他作品》', ' 动画化', '前半', '特别篇', '和第三季', '续作']) {
		expect(newsSeason('anime', '《迷宫饭》第二季' + tail, tag)).toBeNull();
	}
	expect(newsSeason('movie', '电视剧' + text, tag)?.category).toBe('tv');
	expect(newsSeason('movie', text, tag)).toBeNull();
	expect(newsSeason('game', text, tag)).toBeNull();
	expect(newsSeason('anime', text, '迷宫饭')).toBeNull();
	expect(newsSeason('anime', text, '迷宫饭第一季')).toBeNull();
});
