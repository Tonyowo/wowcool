/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { lang } from '@@/js/config.js';
import { i18n } from '@/i18n.js';

const kp = i18n.ts._kuping;
const fmt = i18n.tsx._kuping;
const labels = new Map([
	['地区', kp.mediaRegion], ['时长', kp.mediaRuntime], ['季', kp.mediaSeason], ['类型', kp.mediaGenre],
	['导演', kp.mediaDirector], ['制作', kp.mediaStudio], ['主演', kp.mediaActors], ['编剧', kp.mediaWriter],
	['作者', kp.mediaAuthor], ['原作', kp.mediaOriginal], ['作画', kp.mediaArt], ['插图', kp.mediaIllustrator],
	['出版社', kp.mediaPress], ['卷数', kp.mediaVolumes], ['话数', kp.mediaChapters], ['ISBN', kp.mediaIsbn],
	['页数', kp.mediaPages], ['开发', kp.mediaDeveloper], ['发行', kp.mediaPublisher], ['平台', kp.mediaPlatform],
]);
const genres = new Map([
	['rpg', kp.mediaGenreRpg],
	['action', kp.mediaGenreAction],
	['adventure', kp.mediaGenreAdventure],
	['drama', kp.mediaGenreDrama],
	['comedy', kp.mediaGenreComedy],
	['animation', kp.mediaGenreAnimation],
	['mystery', kp.mediaGenreMystery],
	['romance', kp.mediaGenreRomance],
	['sci-fi', kp.mediaGenreSciFi],
	['fantasy', kp.mediaGenreFantasy],
	['thriller', kp.mediaGenreThriller],
	['horror', kp.mediaGenreHorror],
	['crime', kp.mediaGenreCrime],
	['documentary', kp.mediaGenreDocumentary],
	['history', kp.mediaGenreHistory],
	['period-drama', kp.mediaGenrePeriodDrama],
	['family', kp.mediaGenreFamily],
	['war', kp.mediaGenreWar],
	['disaster', kp.mediaGenreDisaster],
	['sport', kp.mediaGenreSport],
	['sports', kp.mediaGenreSport],
	['casual', kp.mediaGenreCasual],
	['indie', kp.mediaGenreIndie],
	['simulation', kp.mediaGenreSim],
	['strategy', kp.mediaGenreStrategy],
	['puzzle', kp.mediaGenrePuzzle],
	['shooter', kp.mediaGenreShooter],
	['role-playing', kp.mediaGenreRolePlaying],
]);
const systems = new Map(Object.entries({
	'xbox-series': 'Xbox Series', pc: 'PC', win: 'Windows', windows: 'Windows', switch: 'Switch', ps5: 'PS5', ps4: 'PS4', xbox: 'Xbox', ios: 'iOS', android: 'Android', mac: 'Mac',
}));
const regions = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([lang], { type: 'region' }) : null;

function display(key: string, value: string) {
	if (key === '地区' && /^[A-Z]{2}$/.test(value)) return regions?.of(value) ?? value;
	if (key === '类型') return genres.get(value.toLowerCase()) ?? value;
	if (key === '平台') return systems.get(value.toLowerCase()) ?? value;
	const duration = key === '时长' && /^(\d+)h(?: (\d+)m)?$/.exec(value);
	if (duration) return fmt.mediaMinutesLong({ n: Number(duration[1]) * 60 + Number(duration[2] ?? 0) });
	if (/^\d+$/.test(value)) {
		if (key === '时长') return fmt.mediaMinutesLong({ n: Number(value) });
		if (key === '季') return fmt.mediaSeasonNumber({ n: Number(value) });
	}
	return value;
}

const chineseDigits = '零一二三四五六七八九';

export function titleHasSeason(title: string, season: number) {
	if (!Number.isInteger(season) || season < 1) return false;
	const name = title.normalize('NFKC').replaceAll(/\s/g, '');
	if (new RegExp('第0*' + season + '[季期]').test(name) || new RegExp('(?:^|[^a-z])(?:season|s)\\s*0*' + season + '(?![0-9])', 'i').test(title.normalize('NFKC'))) return true;
	if (season > 99) return false;
	const tens = Math.floor(season / 10);
	const cn = (tens > 1 ? chineseDigits[tens] : '') + (tens ? '十' : '') + (season % 10 ? chineseDigits[season % 10] : '');
	return name.includes('第' + cn + '季') || name.includes('第' + cn + '期');
}

function explicitSeason(title: string) {
	return /第\s*[一二三四五六七八九十0-9]+\s*[季期]|(?:^|[^a-z])(?:season|s)\s*\d+/iu.test(title.normalize('NFKC'));
}

export function mediaProfile(text: string, title = '') {
	const fields = new Map<string, string>();
	const plain: string[] = [];
	for (const part of text.split(' · ')) {
		const index = part.indexOf('：');
		const key = part.slice(0, index);
		if (index <= 0 || !labels.has(key) || fields.has(key)) {
			plain.push(part);
			continue;
		}
		if (key === '季' && explicitSeason(title)) continue;
		fields.set(key, [...new Set(part.slice(index + 1).split('、').map(value => display(key, value.trim())).filter(Boolean))].join('、'));
	}
	const summary = ['地区', '季', '时长'].map(key => fields.get(key)).filter(Boolean);
	const rows = [...fields].filter(([key]) => !['地区', '季', '时长', '类型'].includes(key))
		.map(([key, value]) => ({ label: labels.get(key), value }));
	const subtitle = [fields.get('类型'), ...plain].filter(Boolean).join(' · ');
	const platforms = fields.get('平台')?.split('、').filter(Boolean) ?? [];
	return { summary, subtitle, rows, platforms, fields };
}

// Search assistance only. Titles, records and links always use the exact work ID.
export function gameVersionSearch(title: string) {
	const unwrapped = title.trim().replace(/(?:（([^（）]+)）|\(([^()]+)\)|【([^【】]+)】|\[([^\]]+)\])$/u, ' $1$2$3$4').trim();
	const stem = unwrapped.replace(/(?:[\s:：·-]+|(?<=[\p{Script=Han}\d]))(?:皇家版|携带版|攜帶版|黄金版|黃金版|特别版|特別版|加强版|加強版|增强版|增強版|决定版|決定版|导演剪辑版|導演剪輯版|重制版|重製版|复刻版|復刻版|豪华版|豪華版|年度版|终极版|終極版|完整版|高清版|完全版|remake|remaster(?:ed)?|(?:deluxe|ultimate|complete|definitive|special|enhanced|game of the year) edition|dlc)$/iu, '').trim();
	return stem !== unwrapped && stem.length >= 2 ? stem : title;
}

export function seasonLabel(work: { title: string; mediaInfo?: string }) {
	const season = Number(/(?:^| · )季：(\d+)(?: · |$)/u.exec(work.mediaInfo ?? '')?.[1]);
	return season && !explicitSeason(work.title) ? fmt.mediaSeasonNumber({ n: season }) : '';
}

export function editionTitle(work: { title: string; mediaInfo?: string }) {
	return [work.title, seasonLabel(work)].filter(Boolean).join(' · ');
}

export function seriesSearch(title: string, mediaInfo: string) {
	const name = title.normalize('NFKC').trim();
	// Theatre subtitles are search hints only, never work identities.
	const movie = /^(?:剧场版|劇場版)\s*[:·-]?\s*(.+)$/u.exec(name);
	const family = movie ? movie[1].split(/\s+(?=代[号號]|code\b|第[一二三四五六七八九十0-9]+[章节篇]|[^ ]+篇(?: |$))|\s*[:：]\s*/iu)[0].trim()
		: /^(.+?)\s*(?:剧场版|劇場版)(?:$|[ :·-])/u.exec(name)?.[1].trim();
	const stem = (family && family.length >= 2 ? family : name)
		.replace(/(?:第\s*[一二三四五六七八九十0-9]+\s*(?:部分|章|篇)|(?<![a-z])part[ ._-]*\d+|(?<=(?<![a-z])s\s*\d+)\s*p\s*\d+)$/iu, '').trim()
		.replace(/(?:第\s*[一二三四五六七八九十0-9]+\s*[季期]|(?<![a-z])(?:season|s)\s*\d+)$/iu, '').trim();
	return stem.length >= 2 && (stem !== name || seasonLabel({ title, mediaInfo })) ? stem : '';
}

export function workHighlights(text: string, category?: string, title?: string) {
	const profile = mediaProfile(text, title);
	const keys = category === 'game' ? ['平台', '开发'] : category === 'anime' ? ['制作', '导演'] : ['导演', '主演'];
	const highlights = keys.flatMap(key => {
		const value = profile.fields.get(key);
		if (!value) return [];
		const parts = value.split('、');
		const limit = key === '主演' ? 3 : 2;
		return [{ label: labels.get(key), value: parts.slice(0, limit).join('、') + (parts.length > limit ? '…' : '') }];
	});
	const remaining = profile.rows.filter(row => !highlights.some(h => h.label === row.label && h.value === row.value));
	return { ...profile, highlights, remaining };
}

export function mediaLine(text: string, title = '') {
	const { summary, subtitle, rows, fields } = mediaProfile(text, title);
	const details = rows.filter(row => row.label !== kp.mediaPlatform).map(row => row.value);
	return [fields.get('平台'), ...summary, subtitle, ...details].filter(Boolean).join(' · ');
}

const jobs = new Map([
	['director', kp.mediaDirector], ['actor', kp.creditActor], ['writer', kp.mediaWriter],
	['author', kp.mediaAuthor], ['original', kp.mediaOriginal], ['art', kp.mediaArt],
	['illustrator', kp.mediaIllustrator], ['voice', kp.voiceCast],
	['characterDesign', kp.creditCharacterDesign], ['seriesComposition', kp.creditSeriesComposition],
	['music', kp.creditMusic], ['artDirector', kp.creditArtDirector],
	['chiefAnimationDirector', kp.creditChiefAnimationDirector], ['animationDirector', kp.creditAnimationDirector],
	['storyboard', kp.creditStoryboard], ['episodeDirector', kp.creditEpisodeDirector],
	['producer', kp.creditProducer], ['soundDirector', kp.creditSoundDirector],
	['colorDesign', kp.creditColorDesign], ['photographyDirector', kp.creditPhotographyDirector],
	['editing', kp.creditEditing], ['keyAnimation', kp.creditKeyAnimation],
	['design', kp.creditDesign], ['themeSong', kp.creditThemeSong],
]);

export function creditLabel(job: string) {
	return jobs.get(job) ?? job;
}

const relations = new Map([
	['prequel', kp.relationPrequel], ['sequel', kp.relationSequel], ['sideStory', kp.relationSideStory],
	['theatrical', kp.relationTheatrical], ['original', kp.relationOriginal], ['adaptation', kp.relationAdaptation],
	['series', kp.relationSeries], ['compilation', kp.relationCompilation], ['alternative', kp.relationAlternative],
	['sameWorld', kp.relationSameWorld], ['differentWorld', kp.relationDifferentWorld],
]);

export function relationLabel(relation: string) {
	return relations.get(relation) ?? relation;
}

export type RelationGroup = 'series' | 'crossMedia';

// Bangumi uses these explicit relations for source works and adaptations.
// Keep every other relation in the series group instead of guessing from titles.
const crossMediaRelations = new Set(['original', 'adaptation']);

export function relationGroup(relation: string): RelationGroup {
	return crossMediaRelations.has(relation) ? 'crossMedia' : 'series';
}
