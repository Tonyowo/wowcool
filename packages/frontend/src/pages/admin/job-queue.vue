<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div class="_spacer _gaps">
		<button v-if="tab !== '-'" ref="back" type="button" class="_button _link" :class="$style.back" @click="tab = '-'">
			<i class="ti ti-chevron-left" aria-hidden="true"></i> {{ labels.list }}
		</button>
		<MkButton v-if="queueError" @click="loadQueues"><i class="ti ti-refresh" aria-hidden="true"></i> {{ i18n.ts.somethingHappened }} · {{ i18n.ts.retry }}</MkButton>
		<MkLoading v-if="!queueError && (tab === '-' ? !queueInfos.length : !queueInfo)"/>
		<div v-if="tab === '-'" :class="$style.queues">
			<button
				v-for="q in queueInfos" :key="q.name" ref="queueButtons"
				type="button" class="_button _panel" :class="$style.queue"
				:data-queue="q.name" :title="q.name"
				:aria-labelledby="queueId + q.name" :aria-describedby="queueId + q.name + '-counts'"
				@click="selectQueue(q.name)"
			>
				<span :id="queueId + q.name" :class="$style.queueTitle">
					<i class="ti" :class="queueIcons[q.name]" aria-hidden="true"></i>
					<strong>{{ labels[q.name] }}</strong>
					<span v-if="q.isPaused" :class="$style.paused">{{ labels.paused }}</span>
					<i class="ti ti-chevron-right" aria-hidden="true"></i>
				</span>
				<span :id="queueId + q.name + '-counts'" :class="$style.queueCounts">
					<span v-for="(label, key) in countLabels" :key="key">
						<small>{{ label }}</small> {{ kmg(q.counts[key], 2) }}
					</span>
				</span>
			</button>
		</div>
		<div v-else-if="queueInfo" :key="tab" class="_gaps">
			<MkFolder :defaultOpen="true">
				<template #label>{{ labels[tab] }}</template>
				<template #icon><i class="ti" :class="queueIcons[tab]" aria-hidden="true"></i></template>
				<template v-if="queueInfo.isPaused" #suffix><span :class="$style.paused">{{ labels.paused }}</span></template>
				<div class="_gaps">
					<XChart v-if="hasHistory" :dataSet="{ completed: queueInfo.metrics.completed.data, failed: queueInfo.metrics.failed.data }" :aspectRatio="5"/>
					<div :class="$style.queueCounts">
						<MkKeyValue v-for="(label, key) in countLabels" :key="key">
							<template #key>{{ label }}</template>
							<template #value>{{ kmg(queueInfo.counts[key], 2) }}</template>
						</MkKeyValue>
					</div>
					<details>
						<summary>{{ labels.technical }}</summary>
						<div :class="$style.technical">
							<MkKeyValue>
								<template #key>{{ i18n.ts.name }}</template>
								<template #value>{{ queueInfo.qualifiedName }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>Redis</template>
								<template #value>#{{ queueInfo.db.processId }}:{{ queueInfo.db.port }} / {{ queueInfo.db.runId }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>{{ labels.connected }}</template>
								<template #value>{{ queueInfo.db.clients.connected }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>{{ labels.blocked }}</template>
								<template #value>{{ queueInfo.db.clients.blocked }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>{{ labels.peak }}</template>
								<template #value>{{ bytes(queueInfo.db.memory.peak, 1) }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>{{ labels.total }}</template>
								<template #value>{{ bytes(queueInfo.db.memory.total, 1) }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>{{ labels.used }}</template>
								<template #value>{{ bytes(queueInfo.db.memory.used, 1) }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>{{ labels.uptime }}</template>
								<template #value>{{ queueInfo.db.uptime }}</template>
							</MkKeyValue>
						</div>
					</details>
					<details>
						<summary>{{ labels.actions }}</summary>
						<div class="_buttons" :class="$style.actions">
							<MkButton v-if="queueInfo.isPaused" rounded :disabled="busy" @click="operate('resume')"><i class="ti ti-player-play"></i> {{ labels.resume }}</MkButton>
							<MkButton v-else rounded :disabled="busy" @click="operate('pause')"><i class="ti ti-player-pause"></i> {{ labels.pause }}</MkButton>
							<MkButton rounded :disabled="busy || !queueInfo.counts.delayed" @click="operate('promoteAll')"><i class="ti ti-player-track-next"></i> {{ labels.promoteAll }}</MkButton>
							<MkButton v-if="!searchQuery.trim()" rounded danger :disabled="busy" @click="operate('empty')"><i class="ti ti-trash"></i> {{ labels.empty }}</MkButton>
						</div>
					</details>
				</div>
			</MkFolder>

			<MkFolder :defaultOpen="true" :withSpacer="false">
				<template #label>{{ labels.jobs }}</template>
				<template #icon><i class="ti ti-list-details"></i></template>
				<template #header>
					<div :class="$style.filters" role="group" :aria-label="i18n.ts.state">
						<button
							v-for="(title, key) in states" :key="key" class="_button" type="button"
							:aria-pressed="jobState === key" @click="jobState = key"
						>{{ title }}</button>
					</div>
				</template>
				<template #footer>
					<div class="_buttons">
						<MkButton rounded :disabled="jobsFetching" @click="fetchJobs()"><i class="ti ti-refresh"></i> {{ i18n.ts.reload }}</MkButton>
						<MkButton v-if="canRemove" rounded danger @click="operate('remove')"><i class="ti ti-trash"></i> {{ labels.remove }}</MkButton>
					</div>
				</template>

				<div class="_spacer">
					<MkInput
						v-model="searchQuery"
						:ariaLabel="i18n.ts.search"
						:placeholder="i18n.ts.search"
						type="search"
						style="margin-bottom: 16px;"
					>
						<template #prefix><i class="ti ti-search"></i></template>
					</MkInput>

					<MkLoading v-if="jobsFetching"/>
					<MkButton v-else-if="jobsError" @click="fetchJobs()">{{ i18n.ts.somethingHappened }} · {{ i18n.ts.retry }}</MkButton>
					<div v-else-if="!jobs.length" :class="$style.empty">{{ i18n.ts.noJobs }}</div>
					<MkTl
						v-else
						:events="jobs.map((job) => ({
							id: job.id,
							timestamp: job.finishedOn ?? job.processedOn ?? job.timestamp,
							data: job,
						}))"
						groupBy="h"
						class="_monospace"
					>
						<template #right="{ event: job }">
							<XJob :job="job" :queueType="tab" :state="jobState" style="margin: 4px 0;" @changed="reload"/>
						</template>
					</MkTl>
				</div>
			</MkFolder>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { ref, computed, watch, nextTick, onUnmounted, useId, useTemplateRef } from 'vue';
import * as Misskey from 'misskey-js';
import { debounce } from 'throttle-debounce';
import { useInterval } from '@@/js/use-interval.js';
import XChart from './job-queue.chart.vue';
import XJob from './job-queue.job.vue';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import MkButton from '@/components/MkButton.vue';
import { misskeyApi } from '@/utility/misskey-api.js';
import MkFolder from '@/components/MkFolder.vue';
import MkKeyValue from '@/components/MkKeyValue.vue';
import MkTl from '@/components/MkTl.vue';
import kmg from '@/filters/kmg.js';
import MkInput from '@/components/MkInput.vue';
import bytes from '@/filters/bytes.js';

type Queue = typeof Misskey.queueTypes[number];
const labels = i18n.ts._communityQueue;
const queueId = useId() + '-queue-';
const countLabels = { active: labels.active, delayed: labels.delayed, waiting: i18n.ts._communityPanel.queued };
const queueIcons: Record<Queue, string> = {
	system: 'ti-server-cog',
	endedPollNotification: 'ti-chart-bar',
	postScheduledNote: 'ti-calendar-time',
	deliver: 'ti-mail-up',
	inbox: 'ti-mail-down',
	db: 'ti-database-cog',
	relationship: 'ti-circles-relation',
	objectStorage: 'ti-cloud-cog',
	userWebhookDeliver: 'ti-user-code',
	systemWebhookDeliver: 'ti-webhook',
};

const states = {
	all: i18n.ts.all,
	latest: labels.latest,
	completed: labels.completed,
	failed: labels.failed,
	active: labels.active,
	delayed: labels.delayed,
	wait: i18n.ts._communityPanel.queued,
};

const tab = ref<Queue | '-'>('-');
const jobState = ref<keyof typeof states>('all');
const jobs = ref<Misskey.entities.QueueJob[]>([]);
const jobsFetching = ref(true);
const queueInfos = ref<Misskey.entities.AdminQueueQueuesResponse>([]);
const queueInfo = ref<Misskey.entities.AdminQueueQueueStatsResponse | null>(null);
const hasHistory = computed(() => queueInfo.value?.metrics.completed.data.some(Boolean) || queueInfo.value?.metrics.failed.data.some(Boolean));
const searchQuery = ref('');

const busy = ref(false);
const queueError = ref(false);
const jobsError = ref(false);
const canRemove = computed(() => !busy.value && !searchQuery.value.trim() && !jobsFetching.value && !jobsError.value &&
	jobs.value.length > 0 && jobState.value !== 'all' && jobState.value !== 'latest' && jobState.value !== 'active');

let queueRequest: AbortController | undefined;
let jobsRequest = 0;
let jobsController: AbortController | undefined;
let opener: Queue | undefined;
const queueButtons = useTemplateRef<HTMLButtonElement[]>('queueButtons');
const back = useTemplateRef<HTMLButtonElement>('back');

function selectQueue(name: Queue) {
	opener = name;
	tab.value = name;
}

async function loadQueues() {
	queueRequest?.abort();
	const request = new AbortController();
	queueRequest = request;
	const timeout = window.setTimeout(() => request.abort(), 30000);
	const selected = tab.value;
	try {
		if (selected === '-') {
			const result = await misskeyApi('admin/queue/queues', {}, undefined, request.signal);
			if (request === queueRequest) queueInfos.value = result;
		} else {
			const result = await misskeyApi('admin/queue/queue-stats', { queue: selected }, undefined, request.signal);
			if (request === queueRequest) queueInfo.value = result;
		}
		if (request === queueRequest) queueError.value = false;
	} catch {
		if (request === queueRequest) queueError.value = true;
	} finally {
		window.clearTimeout(timeout);
		if (request === queueRequest) queueRequest = undefined;
	}
}

async function fetchJobs() {
	if (tab.value === '-') return;
	jobsController?.abort();
	const controller = new AbortController();
	jobsController = controller;
	const timeout = window.setTimeout(() => controller.abort(), 30000);
	const request = ++jobsRequest;
	jobsFetching.value = true;
	const state = jobState.value;
	try {
		const result = await misskeyApi('admin/queue/jobs', {
			queue: tab.value,
			state: state === 'all' ? ['completed', 'failed', 'active', 'delayed', 'wait'] : state === 'latest' ? ['completed', 'failed'] : [state],
			search: searchQuery.value.trim() || undefined,
		}, undefined, controller.signal);
		if (request !== jobsRequest) return;
		if (state === 'all' || state === 'latest' || state === 'delayed') {
			result.sort((a, b) => (b.processedOn ?? b.timestamp) - (a.processedOn ?? a.timestamp));
		}
		jobs.value = result;
		jobsError.value = false;
	} catch {
		if (request === jobsRequest) jobsError.value = true;
	} finally {
		window.clearTimeout(timeout);
		if (controller === jobsController) jobsController = undefined;
		if (request === jobsRequest) jobsFetching.value = false;
	}
}

function reload() {
	void loadQueues();
	void fetchJobs();
}

const search = debounce(400, fetchJobs);
watch(searchQuery, () => {
	if (tab.value === '-') return;
	jobsRequest++;
	jobsController?.abort();
	jobsFetching.value = true;
	search();
});

watch(jobState, () => {
	search.cancel({ upcomingOnly: true });
	void fetchJobs();
});

watch(tab, async selected => {
	search.cancel({ upcomingOnly: true });
	jobsRequest++;
	jobsController?.abort();
	queueError.value = false;
	jobsError.value = false;
	queueInfo.value = null;
	jobs.value = [];
	if (selected === '-') {
		jobState.value = 'all';
		searchQuery.value = '';
	}
	reload();
	await nextTick();
	if (selected === '-') {
		queueButtons.value?.find(button => button.dataset.queue === opener)?.focus();
	} else {
		back.value?.focus();
	}
}, { immediate: true });

onUnmounted(() => {
	search.cancel();
	queueRequest?.abort();
	queueRequest = undefined;
	jobsRequest++;
	jobsController?.abort();
});

useInterval(() => {
	if (!queueRequest && !busy.value) void loadQueues();
}, 1000 * 10, {
	immediate: false,
	afterMounted: true,
});

async function operate(action: 'pause' | 'resume' | 'empty' | 'promoteAll' | 'remove') {
	if (tab.value === '-' || busy.value) return;
	const queue = tab.value;
	const state = jobState.value;
	if (action === 'remove' && !canRemove.value) return;
	if (action === 'empty' && searchQuery.value.trim()) return;
	const warning = {
		empty: labels.allWarning,
		remove: labels.stateWarning,
		promoteAll: labels.promoteWarning,
		pause: labels.pauseWarning,
		resume: '',
	};
	busy.value = true;
	try {
		if (action !== 'resume') {
			const { canceled } = await os.confirm({
				type: 'warning',
				danger: true,
				okText: labels[action],
				title: [labels[action], labels[queue], ...(action === 'remove' ? [states[state]] : [])].join(' · '),
				text: warning[action],
			});
			if (canceled || queue !== tab.value || (action === 'remove' && jobState.value !== state)) return;
			if ((action === 'remove' || action === 'empty') && searchQuery.value.trim()) return;
		}
		if (action === 'pause') await os.apiWithDialog('admin/queue/pause', { queue });
		if (action === 'resume') await os.apiWithDialog('admin/queue/resume', { queue });
		if (action === 'promoteAll') await os.apiWithDialog('admin/queue/promote-jobs', { queue });
		if (action === 'empty') await os.apiWithDialog('admin/queue/clear', { queue, state: '*' });
		if (action === 'remove' && state !== 'latest' && state !== 'all' && state !== 'active') await os.apiWithDialog('admin/queue/clear', { queue, state });
		if (tab.value === queue) reload();
	} catch {
		// A failed batch may already have cleared part of the queue.
		if (tab.value === queue) reload();
	} finally {
		busy.value = false;
	}
}

definePage(() => ({
	title: labels.heading,
	icon: 'ti ti-clock-play',
	needWideArea: true,
}));
</script>

<style lang="scss" module>
.queues {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 290px), 1fr));
	gap: 12px;
}

.queue {
	border: 1px solid var(--MI_THEME-divider);
	padding: 14px 16px;
	min-width: 0;
	text-align: start;

	&:hover .queueTitle, &:focus-visible .queueTitle { color: var(--MI_THEME-accent); }
}

.queueTitle {
	display: flex;
	align-items: center;
	gap: 10px;

	> i:first-child { color: var(--MI_THEME-accent); }
	> strong { flex: 1; overflow-wrap: anywhere; }
}

.back {
	display: inline-flex;
	gap: 6px;
	align-items: center;
	align-self: flex-start;
	min-height: 36px;
}

.queueCounts {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 8px;
	margin-top: 12px;
	overflow-wrap: anywhere;

	small {
		display: block;
		font-size: 0.85em;
		padding-bottom: 0.25em;
		opacity: 0.75;
	}
}

.technical {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
	gap: 12px;
	overflow-wrap: anywhere;
}

.filters {
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	padding: 8px 12px;

	> button {
		min-height: 36px;
		padding: 0 10px;
		border-radius: 999px;
		font-size: 0.92rem;

		&:hover { background: var(--MI_THEME-panelHighlight); }
		&[aria-pressed=true] {
			background: var(--MI_THEME-accentedBg);
			color: var(--MI_THEME-accent);
			font-weight: bold;
		}
	}
}

.technical, .actions { margin-top: 12px; }
.paused { color: var(--MI_THEME-warn); font-size: 0.9em; }
.empty { padding: 20px; text-align: center; opacity: 0.75; }
</style>
