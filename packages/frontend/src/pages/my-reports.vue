<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<template #header>
		<MkProfileHeader :class="frame.bar" :title="labels.reports" fallback="/my">
			<button class="_button" :aria-label="i18n.ts.reload" :disabled="locked" @click="refresh()"><i class="ti ti-refresh" aria-hidden="true"></i></button>
		</MkProfileHeader>
	</template>
	<div :class="frame.body">
		<MkInfo v-if="offline" role="status">{{ i18n.ts._communityRecovery.offline }}</MkInfo>
		<MkInfo v-else-if="reports.fetchNewerFailed.value" role="alert">
			{{ i18n.ts._viewFeedback.failed }} <button class="_textButton" :disabled="locked" @click="refresh()">{{ i18n.ts.retry }}</button>
		</MkInfo>
		<div v-if="!reportId && reports.items.value.length" :class="$style.info"><i class="ti ti-report-search" aria-hidden="true"></i> {{ labels.reportHint }}</div>
		<MkA v-if="reportId" class="_link" to="/my/reports">{{ i18n.ts._discipline.all }}</MkA>
		<MkPagination :key="reportId" :paginator="reports" :refreshPage="refresh">
			<template #empty>
				<MkResult v-if="reportId" type="notFound" :text="guide.reportUnavailable"/>
				<MkResult v-else type="empty" emptyIcon="ti-report-search" :text="labels.noReports"/>
			</template>
			<template #default="{ items }">
				<div>
					<details v-for="report in items" :key="report.id" :open="report.id === reportId" :class="$style.record">
						<summary :class="frame.row">
							<span :class="$style.icon"><i class="ti" :class="report.resolved ? 'ti-shield-check' : 'ti-shield'" aria-hidden="true"></i></span>
							<span :class="$style.copy">
								<strong class="_nowrap">{{ reportTitle(report.comment) || labels.reportText }}</strong>
								<small><MkTime :time="report.reviewedAt ?? report.resolvedAt ?? report.createdAt"/> · {{ report.reviewedAt ? labels.reviewed : report.resolvedAt ? labels.resolved : labels.submitted }}</small>
							</span>
							<b>{{ labels[reportStatus(report)] }}</b>
							<i class="ti ti-chevron-right" aria-hidden="true"></i>
						</summary>
						<div :class="$style.details" class="_selectable">
							<strong>{{ labels.reportText }}</strong>
							<p dir="auto">{{ reportText(report.comment, url, i18n.ts._communitySafety.chatReference) }}</p>
							<div>{{ i18n.ts._communitySafety.reportId }} · {{ report.id }}</div>
							<div>{{ labels.submitted }} <MkTime :time="report.createdAt" mode="detail"/></div>
							<div v-if="report.resolvedAt">{{ labels.resolved }} <MkTime :time="report.resolvedAt" mode="detail"/></div>
							<div v-if="report.reviewedAt">{{ labels.reviewed }} <MkTime :time="report.reviewedAt" mode="detail"/></div>
							<div v-if="report.resolved" class="_gaps_s" :class="$style.feedback">
								<strong>{{ pulse.question }}</strong>
								<small>{{ pulse.hint }}</small>
								<div class="_buttons">
									<MkButton v-for="value in [true, false]" :key="String(value)" rounded small :disabled="locked" :primary="report.helpful === value" :aria-pressed="report.helpful === value" @click="rate(report, value)">
										<i :class="value ? 'ti ti-check' : 'ti ti-message-circle'"></i> {{ value ? pulse.yes : pulse.no }}
									</MkButton>
								</div>
								<div v-if="report.helpful != null" role="status">
									{{ pulse.thanks }}
									<button class="_textButton" :disabled="locked" @click="rate(report, null)">{{ pulse.undo }}</button>
								</div>
								<small v-if="!offline && failed === report.id" role="alert">
									{{ guide.checkFeedback }} <button class="_textButton" :disabled="locked" @click="refresh()">{{ i18n.ts.reload }}</button>
								</small>
							</div>
						</div>
					</details>
				</div>
			</template>
		</MkPagination>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, ref, markRaw, onActivated, onDeactivated, onUnmounted, watch } from 'vue';
import type { entities } from 'misskey-js';
import MkInfo from '@/components/MkInfo.vue';
import { useComposerOffline } from '@/composables/use-composer-offline.js';
import { onAppResume } from '@/utility/app-resume.js';
import MkButton from '@/components/MkButton.vue';
import { misskeyApi } from '@/utility/misskey-api.js';
import frame from './library/library.module.scss';
import MkProfileHeader from '@/components/MkProfileHeader.vue';
import MkPagination from '@/components/MkPagination.vue';
import { Paginator } from '@/utility/paginator.js';
import { useGlobalEvent } from '@/events.js';
import { url } from '@@/js/config.js';
import { reportText, reportTitle } from '@/utility/report-form.js';
import { reportStatus } from '@/utility/community-growth.js';
import { definePage } from '@/page.js';
import { i18n } from '@/i18n.js';

type Report = entities.IAbuseReportsResponse[number];
const pulse = i18n.ts._communityPulse;
const busy = ref<string | null>(null);
const failed = ref('');
const offline = useComposerOffline();
const guide = i18n.ts._communityGuide;
const labels = i18n.ts._communityGrowth;
const props = defineProps<{ reportId?: string }>();
const reports = computed(() => markRaw(new Paginator('i/abuse-reports', {
	limit: 10, params: { reportId: props.reportId }, canFetchDetection: 'limit', noPaging: !!props.reportId,
})));
const reading = computed(() => reports.value.fetching.value || reports.value.fetchingOlder.value);
const locked = computed(() => offline.value || busy.value != null || reading.value);
let inactive = false;
let queued = false;
watch(reports, () => { failed.value = ''; });

async function rate(report: Report, helpful: boolean | null) {
	if (locked.value || report.helpful === helpful) return;
	const list = reports.value;
	busy.value = report.id;
	failed.value = '';
	try {
		await misskeyApi('i/report-feedback', { reportId: report.id, reviewedAt: report.reviewedAt, helpful }, undefined, AbortSignal.timeout?.(15000));
		list.updateItem(report.id, current => current.reviewedAt === report.reviewedAt ? { ...current, helpful } : current);
	} catch {
		// A lost acknowledgement may still mean the write succeeded. Never replay it.
		const rows = offline.value ? null : await misskeyApi('i/abuse-reports', { reportId: report.id }).catch(() => null);
		if (list !== reports.value) return;
		const latest = rows?.find(row => row.id === report.id);
		if (latest) list.updateItem(report.id, () => latest);
		if (!latest || latest.helpful !== helpful || latest.reviewedAt !== report.reviewedAt) failed.value = report.id;
	} finally {
		busy.value = null;
		if (queued) void refresh();
	}
}

async function refresh() {
	if (inactive || offline.value) return;
	const list = reports.value;
	if (busy.value || reading.value) {
		queued = true;
		return;
	}
	queued = false;
	if (list.items.value.length <= 50) {
		await list.init({ keepUntilSuccess: true, preservePages: true });
	} else {
		// The API caps pages at 50. Commit the batches together so failed reads
		// never replace an open report with a partial first page.
		const previous = list.items.value;
		list.fetching.value = true;
		try {
			const rows: Report[] = [];
			const oldest = previous.at(-1)!.id;
			while (rows.length < previous.length + 50) {
				const batch = await misskeyApi('i/abuse-reports', { untilId: rows.at(-1)?.id, limit: 50 });
				if (list !== reports.value || inactive) return;
				if (!Array.isArray(batch) || batch.some(row => !row?.id)) throw new Error('Invalid reports');
				rows.push(...batch);
				if (batch.length < 50 || rows.at(-1)!.id <= oldest) break;
			}
			const lastId = rows.at(-1)?.id;
			if (lastId && lastId > oldest && rows.length >= previous.length + 50) throw new Error('Reports changed during refresh');
			list.items.value = rows;
			list.canFetchOlder.value = rows.length > 0 && rows.length % 50 === 0;
			list.fetchNewerFailed.value = false;
		} catch {
			list.fetchNewerFailed.value = true;
		} finally {
			list.fetching.value = false;
		}
	}
	if (reports.value === list && !list.error.value && !list.fetchNewerFailed.value) failed.value = '';
}

function resume() {
	const list = reports.value;
	if (!list.error.value) void refresh();
}

onUnmounted(onAppResume(resume));
onDeactivated(() => { inactive = true; });
onActivated(() => {
	if (!inactive) return;
	inactive = false;
	resume();
});
watch(reading, fetching => {
	if (!fetching && queued) void refresh();
});
useGlobalEvent('abuseReportUpdated', id => {
	if (reports.value.items.value.some(row => row.id === id)) void refresh();
});
useGlobalEvent('abuseReportSubmitted', () => { void refresh(); });

definePage(() => ({ title: labels.reports, icon: 'ti ti-report-search' }));
</script>

<style lang="scss" module>
.feedback {
	margin-top: 14px;
	border-top: 1px solid var(--MI_THEME-divider);
	padding-top: 14px;
	line-height: 1.6;
	button { min-height: 40px; }
}

.info {
	display: flex;
	align-items: center;
	gap: 12px;
	margin: 6px 0 14px;
	padding: 13px 16px;
	background: var(--MI_THEME-accentedBg);
	color: var(--MI_THEME-accent);
	border-radius: 14px;
	font-size: .93rem;
	line-height: 1.55;
}

.record {
	summary { cursor: pointer; list-style: none; }
	summary::-webkit-details-marker { display: none; }
	b, .icon {
		font-size: .86rem;
		padding: 5px 9px;
		border-radius: 18px;
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
	}
	b { max-width: 31%; font-weight: 500; }
	.icon {
		display: grid;
		place-items: center;
		width: 53px;
		height: 53px;
		background: var(--MI_THEME-bg);
		border-radius: 12px;
		padding: 0;
		font-size: 1.5rem;
	}
	summary > i { color: var(--MI_THEME-accent); }
	&[open] summary > i { transform: rotate(90deg); }
}

.copy {
	display: grid;
	min-width: 0;
	flex: 1;
	gap: 6px;

	small { color: var(--MI_THEME-muted, var(--MI_THEME-fg)); font-size: .93rem; }
}

.details {
	padding: 15px;
	line-height: 1.7;
	background: var(--MI_THEME-bg);
	font-size: .93rem;

	p { white-space: pre-wrap; overflow-wrap: anywhere; }
}
</style>
