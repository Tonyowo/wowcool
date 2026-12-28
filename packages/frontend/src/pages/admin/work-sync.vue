<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkFolder>
	<template #icon><i class="ti ti-arrows-exchange-2" aria-hidden="true"></i></template>
	<template #label>{{ kp.sync }}</template>
	<div class="_gaps">
		<div v-if="rows[0]?.published != null" class="_panel" :class="$style.summary">
			<div><strong>{{ rows[0].published }}</strong>{{ copy.live }}</div>
			<MkA to="/admin/work-links" class="_link"><strong>{{ rows[0].pending }}</strong>{{ copy.review }} ›</MkA>
			<div><strong>{{ rows[0].incomplete }}</strong>{{ copy.missing }}</div>
			<small>{{ copy.hint }}</small>
		</div>
		<div v-if="monitor" class="_gaps_s" :class="$style.monitor">
			<strong>{{ monitorLabels[0] }}</strong>
			<div :class="$style.stats">
				<span v-for="(value, i) in monitor" :key="i">{{ monitorLabels[i + 1] }} <b>{{ value }}</b></span>
			</div>
			<small>{{ monitorLabels[7] }}</small>
		</div>
		<MkInfo>{{ kp.notice }}</MkInfo>
		<MkError v-if="failed" @retry="load()"/>
		<section v-for="row in rows" :key="row.provider" class="_gaps_s" :class="$style.source">
			<MkSwitch v-model="row.enabled" :disabled="busy">
				<template #label>{{ row.provider === 'bangumi' ? 'Bangumi' : 'NeoDB' }}</template>
				<template #caption>{{ row.provider === 'bangumi' ? copy.calendar : copy.rotate }}</template>
			</MkSwitch>
			<div v-if="row.history.length" :class="$style.stats">
				<span>{{ copy.batches }} {{ row.history.length }} · {{ copy.added }} <b>{{ row.history.reduce((n, log) => n + log.added, 0) }}</b></span>
				<span v-if="row.provider === 'bangumi' && archive">{{ copy.archive }} · {{ archive.archiveYear }} · {{ copy.offset }} {{ (archive.archiveOffset ?? 0) + 1 }}</span>
			</div>
			<template v-if="row.enabled">
				<small v-if="row.provider === 'bangumi'">{{ kp.episodeSync }}</small>
				<MkInput v-if="row.provider === 'neodb'" v-model="row.keywords" :maxLength="240" :disabled="busy"><template #label>{{ kp.terms }}</template></MkInput>
				<MkInput v-model="row.hours" type="number" :min="1" :max="168" :disabled="busy"><template #label>{{ kp.hours }}</template></MkInput>
				<small v-if="row.nextRun">
					<template v-if="Date.parse(row.nextRun) > Date.now()">{{ kp.next }} · <MkTime :time="row.nextRun" mode="absolute"/></template>
					<template v-else>{{ i18n.ts.processing }}</template>
				</small>
			</template>
			<MkSwitch v-model="row.onDemand" :disabled="busy">
				<template #label>{{ kp.onDemand }}</template>
				<template #caption>{{ kp.demandHint }}</template>
			</MkSwitch>
			<div class="_buttons">
				<MkButton rounded :primary="row.enabled || row.onDemand" :disabled="busy || ((row.enabled || row.onDemand) && !valid(row))" @click="save(row)">{{ row.enabled ? kp.start : i18n.ts.save }}</MkButton>
				<MkButton rounded :disabled="busy" @click="load(row.provider)"><i class="ti ti-refresh" aria-hidden="true"></i> {{ i18n.ts.reload }}</MkButton>
			</div>
			<div v-if="row.history.length" :class="$style.history">
				<small v-for="log in row.history" :key="log.at">
					<MkTime :time="log.at" mode="absolute"/>
					<span v-if="log.candidates != null">{{ copy.found }} {{ log.candidates }} · {{ copy.known }} {{ log.known }} · {{ copy.review }} {{ log.review }} · {{ copy.rejected }} {{ log.rejected }}</span>
					<span>{{ i18n.tsx._kuping.stats({ a: log.added, u: log.updated, s: log.skipped, f: log.failed }) }}</span>
					<span v-if="row.provider === 'bangumi' && log.schedules != null">{{ i18n.tsx._kuping.episodeStats({ n: log.schedules, f: log.scheduleFailed ?? 0 }) }}</span>
				</small>
			</div>
		</section>
	</div>
</MkFolder>
</template>

<script lang="ts" setup>
import { workCategories } from '@/utility/interest-directory.js';
import { computed, ref } from 'vue';
import { lang } from '@@/js/config.js';
import type { entities } from 'misskey-js';
import type { Category } from '@/utility/interest-directory.js';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import * as os from '@/os.js';
import MkButton from '@/components/MkButton.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkInfo from '@/components/MkInfo.vue';
import MkInput from '@/components/MkInput.vue';
import MkSwitch from '@/components/MkSwitch.vue';

type Row = entities.AdminWorkSyncResponse[number];
const props = defineProps<{ categories: Category[] }>();
const kp = i18n.ts._kuping;
const rows = ref<Row[]>([]);
const monitorLabels = lang === 'zh-CN'
	? ['影视补录 · 近 7 天', '待查询', '申请查询', '匹配候选', '新增', '未通过', '同步失败', '待查询为当前排队数。其余统计取最近 84 批，失败含 NeoDB 常规同步。']
	: lang === 'zh-TW'
		? ['影視補錄 · 近 7 天', '待查詢', '申請查詢', '符合候選', '新增', '未通過', '同步失敗', '待查詢為目前排隊數。其餘統計取最近 84 批，失敗含 NeoDB 一般同步。']
		: lang === 'ja-JP'
			? ['映画・ドラマ追加 · 7日間', '待機中', '申請処理', '候補', '追加', '除外', '同期失敗', '待機中は現在の件数。他は直近84回。失敗は通常同期を含みます。']
			: ['Film & TV backfill · 7 days', 'Queued', 'Requests checked', 'Candidates', 'Added', 'Rejected', 'Sync errors', 'Queue is live. Other totals cover the last 84 batches. Errors include regular NeoDB sync.'];
const monitor = computed(() => {
	const row = rows.value.find(item => item.provider === 'neodb');
	if (!row || row.queued == null) return null;
	const logs = row.history.filter(log => Date.parse(log.at) >= Date.now() - 7 * 86400000);
	return [row.queued, ...(['requested', 'archiveChecked', 'archiveAdded', 'archiveRejected', 'failed'] as const)
		.map(field => logs.reduce((sum, log) => sum + (log[field] ?? 0), 0))];
});
const archive = computed(() => rows.value.find(row => row.provider === 'bangumi')?.history.find(log => log.archiveYear));
const copy = lang === 'zh-CN' ? {
	calendar: '根据放送日历更新新番，轮流查询当年榜单、总榜和近 30 年的动画。', rotate: '轮流查询关键词和热门榜单，补充电影、剧集、动画和游戏。',
	live: '可搜索作品', review: '待审核', missing: '资料待补', hint: '资料待补指可搜索作品中缺少年份、封面或简介的条目。',
	batches: '近期批次', added: '新增', archive: '最近回查年份', offset: '起始位置', found: '候选', known: '已有', rejected: '未通过',
} : lang === 'zh-TW' ? {
	calendar: '依放送日曆更新新番，輪流查詢當年榜單、總榜和近 30 年的動畫。', rotate: '輪流查詢關鍵字和熱門榜單，補充電影、劇集、動畫和遊戲。',
	live: '可搜尋作品', review: '待審核', missing: '資料待補', hint: '資料待補指可搜尋作品中缺少年份、封面或簡介的項目。',
	batches: '近期批次', added: '新增', archive: '最近回查年份', offset: '起始位置', found: '候選', known: '已有', rejected: '未通過',
} : lang === 'ja-JP' ? {
	calendar: '放送日程に加え、今年の作品、総合ランキング、過去30年のアニメを順に確認します。', rotate: 'キーワードと人気ランキングから映画、ドラマ、アニメ、ゲームを探します。',
	live: '検索可能', review: '審査待ち', missing: '情報不足', hint: '検索可能な作品のうち、年、表紙、概要のいずれかが未登録の件数です。',
	batches: '直近の処理数', added: '新規', archive: '過去作品の対象年', offset: '開始位置', found: '候補', known: '既存', rejected: '除外',
} : {
	calendar: 'Checks airing anime and rotates current, all-time and past 30 years’ rankings.', rotate: 'Checks keywords and trending films, series, anime and games.',
	live: 'Searchable', review: 'Pending', missing: 'Incomplete', hint: 'Incomplete works lack a year, cover or summary and are included in searchable works.',
	batches: 'Recent batches', added: 'Added', archive: 'Latest archive year', offset: 'Start', found: 'Candidates', known: 'Known', rejected: 'Rejected',
};
const busy = ref(false);
const failed = ref(false);

function valid(row: Row) {
	const supported = workCategories[row.provider];
	if (!props.categories.some(c => supported.includes(c.id) && !c.hidden && (!c.parent || props.categories.some(root => root.id === c.parent && !root.hidden)))) return false;
	return !row.enabled || Number.isInteger(row.hours) && row.hours >= 1 && row.hours <= 168 && (row.provider !== 'neodb' || /[^,，\s]/.test(row.keywords));
}

async function load(provider?: string) {
	busy.value = true;
	try {
		const data = await misskeyApi('admin/work-sync', {});
		rows.value = data.map(row => {
			const old = provider && row.provider !== provider && rows.value.find(item => item.provider === row.provider);
			return old ? { ...row, hours: old.hours, keywords: old.keywords, enabled: old.enabled, onDemand: old.onDemand } : row;
		});
		failed.value = false;
	} catch {
		failed.value = true;
	} finally {
		busy.value = false;
	}
}

async function save(row: Row) {
	busy.value = true;
	try {
		await os.apiWithDialog('admin/update-work-sync', {
			provider: row.provider, onDemand: row.onDemand, enabled: row.enabled, hours: Number.isInteger(row.hours) && row.hours >= 1 && row.hours <= 168 ? row.hours : 6, keywords: row.keywords,
		});
	} catch {
		// apiWithDialog already shows the error. Restore the persisted toggle.
	} finally {
		await load(row.provider);
	}
}

void load();
</script>

<style lang="scss" module>
.summary {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	padding: 14px 10px;
	gap: 10px 4px;
	background: var(--MI_THEME-bg);
	border-radius: 12px;
	text-align: center;
	font-size: 0.9em;
	overflow-wrap: anywhere;

	strong {
		display: block;
		font-size: 1.55em;
		font-variant-numeric: tabular-nums;
	}

	small {
		grid-column: 1 / -1;
		line-height: 1.6;
	}
}

.monitor {
	padding: 12px 14px;
	border: 1px solid var(--MI_THEME-divider);
	border-radius: 12px;
	line-height: 1.5;
	font-variant-numeric: tabular-nums;

	b {
		color: var(--MI_THEME-accent);
	}
}

.stats {
	display: flex;
	flex-wrap: wrap;
	gap: 6px 16px;
	font-size: 0.9em;
}

.source + .source {
	border-top: 1px solid var(--MI_THEME-divider);
	padding-top: 16px;
}

.history {
	max-height: 10em;
	overflow: auto;
	background: var(--MI_THEME-bg);
	border-radius: 10px;
	padding: 8px 12px;
	font-variant-numeric: tabular-nums;

	> small {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 2px 12px;
		padding-block: 5px;
		line-height: 1.5;

		+ small {
			border-top: 1px solid var(--MI_THEME-divider);
		}
	}
}
</style>
