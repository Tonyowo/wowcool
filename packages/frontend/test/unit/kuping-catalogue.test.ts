/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { gameVersionSearch, titleHasSeason, workHighlights } from '@/pages/kuping-media.js';
import { i18n } from '@/i18n.js';
import { catalogueCategories, discussionWorks, starterCategories, unrankedSuggestions, workCategories } from '@/utility/interest-directory.js';

test('Kuping shows four ordered media categories without changing community interests', () => {
	const rows = starterCategories();
	const ids = catalogueCategories(rows).map(row => row.id);
	expect(ids).toEqual(['film', 'tv', 'anime', 'game']);
	expect(rows.some(row => row.id === 'screen')).toBe(true);
	expect(workCategories.bangumi).toEqual(['anime']);
	expect(workCategories.neodb).toEqual(ids);
	expect(catalogueCategories(rows.map(row => ({ ...row, hidden: row.id === 'tv' }))).map(row => row.id))
		.toEqual(['film', 'anime', 'game']);
});

test('discussion posters skip the active work, other post tags, hidden categories and missing covers', () => {
	const anime = starterCategories().find(row => row.id === 'anime')!;
	const works = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(tag => ({
		tag, title: tag, cover: tag === 'c' ? '' : 'cover', characters: [], description: '', featured: false, episodes: 1,
	}));
	const row = { ...anime, works };
	expect(discussionWorks([row], ['a', 'b']).map(work => work.tag)).toEqual(['d', 'e', 'f']);
	expect(discussionWorks([{ ...row, hidden: true }], ['a'])).toEqual([]);
	expect(discussionWorks([row], [])).toEqual([]);
});

test('empty boards suggest distinct works even without daily picks', () => {
	const works = Array.from('abcdef', id => ({ id }));
	expect(unrankedSuggestions([], undefined, [], works)).toEqual(works.slice(0, 5));
	expect(unrankedSuggestions([works[2]], works, works)).toEqual([works[2], works[0], works[1], works[3], works[4]]);
	expect(unrankedSuggestions(undefined, [])).toEqual([]);
});

test('game highlights use known genre names and keep platform order and unmapped types', () => {
	const data = workHighlights('类型：indie、casual、simulation、sports、sport、custom · 平台：windows、win、ps5 · 开发：Studio', 'game');
	const kp = i18n.ts._kuping;
	expect(data.subtitle).toBe([kp.mediaGenreIndie, kp.mediaGenreCasual, kp.mediaGenreSim, kp.mediaGenreSport, 'custom'].join('、'));
	expect(data.platforms).toEqual(['Windows', 'PS5']);
	expect(data.remaining).toHaveLength(0);
});

test('a short cast preview retains every full credit in details', () => {
	const data = workHighlights('主演：A、B、C、D · 导演：E · 时长：2h 16m', 'film');
	expect(data.highlights.map(row => row.value)).toEqual(['E', 'A、B、C…']);
	expect(data.remaining.map(row => row.value)).toEqual(['A、B、C、D']);
	expect(data.summary).toContain(i18n.tsx._kuping.mediaMinutesLong({ n: 136 }));
});

test('season headings suppress only matching season numbers and never merge parts', () => {
	for (const title of ['第三季', '第 3 季 下篇', 'S03', 'Season 3', '第３季']) expect(titleHasSeason(title, 3)).toBe(true);
	for (const title of ['Season 30', 'S31', '第三十季', '第三部']) expect(titleHasSeason(title, 3)).toBe(false);
	expect(workHighlights('季：3', 'tv', '第三季').summary.filter(Boolean)).toEqual([]);
});

test('version discovery keeps the sequel number and named expansions', () => {
	expect(gameVersionSearch('星海 2 重制版')).toBe('星海 2');
	expect(gameVersionSearch('星海重制版')).toBe('星海');
	expect(gameVersionSearch('Star Sea III Deluxe Edition')).toBe('Star Sea III');
	expect(gameVersionSearch('星海 DLC 月光')).toBe('星海 DLC 月光');
});
