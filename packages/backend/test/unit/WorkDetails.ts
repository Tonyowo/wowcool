/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { MiCommunityWork } from '@/models/CommunityWork.js';
import { compatibleEdition, supplementMedia, workDetails } from '@/misc/work-details.js';

function work(fields: Partial<MiCommunityWork> = {}) {
	return Object.assign(new MiCommunityWork(), {
		title: '星月', category: 'anime', year: 0, total: 0, mediaInfo: '', releaseDate: '', description: '',
		cover: '', aliases: '', episodes: 0, lockedFields: [], castData: null, sourceUrl: null,
	}, fields);
}

describe('linked catalogue details', () => {
	test('compares combined seasons, parts and game editions independently', () => {
		const second = work({ title: '星海 S02P02' });
		expect(compatibleEdition(second, work({ title: '星海 第二季 第二部分' }))).toBe(true);
		for (const title of ['星海 S02P01', '星海 S03P02', '星海 S02', '星海 剧场版']) {
			expect(compatibleEdition(second, work({ title }))).toBe(false);
		}
		for (const edition of ['皇家版', '黄金版', '加强版', '携带版', '特别版']) {
			expect(compatibleEdition(work({ category: 'game' }), work({ category: 'game', title: '星月' + edition }))).toBe(false);
		}
	});

	test('keeps film chapters, specials and distinct cuts apart', () => {
		for (const [a, b] of [['第一章', '第一篇'], ['无限城篇', '游郭篇'], ['OVA', 'OAD'], ['第一章', '第二章'], ['前編', '後編'], ['OVA', ''], ['Part 1', 'Part 2'], ['S2', 'S3']]) {
			expect(compatibleEdition(work({ title: '星海 ' + a }), work({ title: '星海 ' + b }))).toBe(false);
		}
	});

	const source = work({
		sourceUrl: 'https://bgm.tv/subject/1', year: 2026, releaseDate: '2026-10-01', total: 12,
		cover: 'cover', aliases: '月', description: '简介', mediaInfo: '制作：甲 · 导演：乙',
	});

	test('fills gaps in stable order without mutating the primary or inventing extra episodes', () => {
		const primary = work({ mediaInfo: '旧资料 · 导演：丙', episodes: 13 });
		const next = work({ sourceUrl: 'https://bgm.tv/subject/2', year: 2025, mediaInfo: '原作：丁' });
		const details = workDetails(primary, [source, next]);
		expect(details).toMatchObject({ year: 2026, releaseDate: '2026-10-01', total: 0, mediaInfo: '旧资料 · 导演：丙 · 制作：甲' });
		expect(details.fieldSources.every(row => row.sourceUrl === source.sourceUrl)).toBe(true);
		expect(workDetails(primary, [source, next])).toEqual(details);
		expect(workDetails(primary, [])).toMatchObject({ mediaInfo: primary.mediaInfo, year: 0, fieldSources: [], cast: [] });
	});

	test('respects locked blanks and does not display a date contradicting a locked year', () => {
		const primary = work({
			lockedFields: ['cover', 'aliases', 'year', 'total', 'description', 'mediaInfo'], releaseDate: '2024-01-01',
		});
		expect(workDetails(primary, [source])).toMatchObject({
			cover: '', aliases: '', year: 0, total: 0, description: '', mediaInfo: '', releaseDate: '', fieldSources: [],
		});
		expect(workDetails(work({ year: 2025, lockedFields: ['year'], releaseDate: '2024-01-01' }), []).releaseDate).toBe('');
	});

	test('rejects conflicting editions even for identical titles', () => {
		for (const fields of [{ category: 'book' }, { year: 2025 }, { total: 24 }, { title: '星月第二季' }, { mediaInfo: '季：2' }]) {
			expect(workDetails(work(fields), [source]).fieldSources).toEqual([]);
		}
		expect(compatibleEdition(work({ mediaInfo: 'ISBN：1-2' }), work({ mediaInfo: 'ISBN：13' }))).toBe(false);
		expect(compatibleEdition(work({ title: '星月第二季' }), work({ title: '星月第二季', mediaInfo: '季：3' }))).toBe(false);
	});

	test('retains an omitted season only for a refresh of the same provider record', () => {
		const old = work({ mediaInfo: '季：2 · 导演：甲' });
		const fresh = work({ mediaInfo: '类型：animation' });
		expect(compatibleEdition(old, fresh)).toBe(false);
		expect(compatibleEdition(old, fresh, 'refresh')).toBe(true);
		expect(supplementMedia(fresh.mediaInfo, old.mediaInfo)).toBe('类型：animation · 季：2 · 导演：甲');
		expect(compatibleEdition(old, work({ mediaInfo: '季：3' }), 'refresh')).toBe(false);
	});

	test('adds whole labels once within the existing storage limit', () => {
		const text = '甲'.repeat(313);
		expect(supplementMedia(text, '主演：甲乙丙 · 导演：乙 · 导演：丙')).toBe(text + ' · 导演：乙');
		expect(supplementMedia('手工资料', '历史记录')).toBe('手工资料');
	});
});

describe('series identity', () => {
	test('matches equivalent season numbers and never crosses parts or cuts', () => {
		const third = work({ title: '进击的巨人 第三季' });
		expect(compatibleEdition(third, work({ title: '进击的巨人 第 3 季' }))).toBe(true);
		for (const suffix of [' Part.2', ' 第2部分', ' 特别篇', ' 剧场版', ' 前篇', ' 后篇']) {
			expect(compatibleEdition(third, work({ title: third.title + suffix }))).toBe(false);
		}
		expect(compatibleEdition(work({ title: '星海最终季 Part.2' }), work({ title: '星海最终季 第2部分', mediaInfo: '季：4' }))).toBe(true);
		expect(compatibleEdition(work({ title: '星海最终季 前篇' }), work({ title: '星海最终季 后篇' }))).toBe(false);
		expect(compatibleEdition(work({ title: '三体', mediaInfo: '地区：CN' }), work({ title: '三体 第一季', mediaInfo: '地区：US' }))).toBe(false);
	});
});

test('game variants and separate expansion names cannot supply missing records', () => {
	const game = (title: string) => work({ title, category: 'game', year: 2026, sourceUrl: 'https://neodb.social/game/example', description: 'test' });
	for (const suffix of [' Remake', ' Remastered', ' 豪华版', ' DLC', ' 2', ' II', ' 年度版', ' Demo']) {
		expect(compatibleEdition(game('星海'), game('星海' + suffix), 'refresh')).toBe(false);
		expect(workDetails(game('星海'), [game('星海' + suffix)]).linkedSources).toEqual([]);
	}
	expect(compatibleEdition(game('星海 DLC 海岸'), game('星海 DLC 风暴'))).toBe(false);
	expect(compatibleEdition(game('星海 2 重制版'), game('Star Sea 2 Remake'))).toBe(true);
	expect(compatibleEdition(work({ title: '星海 S02E01' }), work({ title: '星海 S03E01' }))).toBe(false);
	expect(compatibleEdition(work({ title: '星海 S02 Cour 1' }), work({ title: '星海 S02 Cour 2' }))).toBe(false);
});
