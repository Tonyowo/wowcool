<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkFolder>
	<template #label>
		<span v-if="job.opts.repeat != null" style="margin-right: 1em;">{{ labels.repeat }}</span>
		<span v-else style="margin-right: 1em;">#{{ job.id }}</span>
		<span>{{ job.name }}</span>
	</template>
	<template #suffix>
		<MkTime :time="job.finishedOn ?? job.processedOn ?? job.timestamp" mode="relative"/>
		<span v-if="job.progress != null && typeof job.progress === 'number' && job.progress > 0" style="margin-left: 1em;">{{ Math.floor(job.progress) }}%</span>
		<span v-if="job.opts.attempts != null && job.opts.attempts > 0 && job.attempts > 1" style="margin-left: 1em; color: var(--MI_THEME-warn); font-variant-numeric: diagonal-fractions;">{{ job.attempts }}/{{ job.opts.attempts }}</span>
		<span v-if="state === 'failed' || (state !== 'completed' && state !== 'delayed' && job.isFailed && job.finishedOn != null)" style="margin-left: 1em; color: var(--MI_THEME-error)"><i class="ti ti-circle-x"></i></span>
		<span v-else-if="state === 'delayed'" style="margin-left: 1em;"><i class="ti ti-clock"></i></span>
		<span v-else-if="state !== 'completed' && job.isFailed" style="margin-left: 1em; color: var(--MI_THEME-warn)"><i class="ti ti-alert-triangle"></i></span>
		<span v-else-if="job.finishedOn != null" style="margin-left: 1em; color: var(--MI_THEME-success)"><i class="ti ti-check"></i></span>
		<span v-else-if="job.delay != null && job.delay != 0" style="margin-left: 1em;"><i class="ti ti-clock"></i></span>
		<span v-else-if="job.processedOn != null" style="margin-left: 1em; color: var(--MI_THEME-success)"><i class="ti ti-player-play"></i></span>
	</template>
	<template #header>
		<MkTabs
			v-model:tab="tab"
			:tabs="[{
					key: 'info',
					title: i18n.ts.details,
					icon: 'ti ti-info-circle',
				}, {
					key: 'timeline',
					title: labels.timeline,
					icon: 'ti ti-timeline-event',
				}, {
					key: 'data',
					title: labels.data,
					icon: 'ti ti-package',
				},
				...(job.returnValue != null ? [{
					key: 'result',
					title: labels.result,
					icon: 'ti ti-check',
				}] : []),
				...(job.stacktrace.length > 0 ? [{
					key: 'error',
					title: i18n.ts.error,
					icon: 'ti ti-alert-triangle',
				}] : []), {
					key: 'logs',
					title: i18n.ts.logs,
					icon: 'ti ti-logs',
				}]"
		/>
	</template>
	<template #footer>
		<div class="_buttons">
			<MkButton rounded @click="copyRaw()"><i class="ti ti-copy"></i> {{ labels.copy }}</MkButton>
			<MkButton rounded :disabled="busy" @click="emit('changed')"><i class="ti ti-refresh"></i> {{ i18n.ts.reload }}</MkButton>
			<MkButton v-if="retryLabel" rounded :disabled="busy" @click="changeJob(false)"><i class="ti ti-player-track-next"></i> {{ retryLabel }}</MkButton>
			<MkButton danger rounded :disabled="busy" @click="changeJob(true)"><i class="ti ti-trash"></i> {{ labels.deleteJob }}</MkButton>
		</div>
	</template>

	<div v-if="tab === 'info'" class="_gaps_s">
		<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr)); gap: 12px;">
			<MkKeyValue>
				<template #key>ID</template>
				<template #value>{{ job.id }}</template>
			</MkKeyValue>
			<MkKeyValue>
				<template #key>{{ i18n.ts.createdAt }}</template>
				<template #value><MkTime :time="job.timestamp" mode="detail"/></template>
			</MkKeyValue>
			<MkKeyValue v-if="job.processedOn != null">
				<template #key>{{ labels.started }}</template>
				<template #value><MkTime :time="job.processedOn" mode="detail"/></template>
			</MkKeyValue>
			<MkKeyValue v-if="job.finishedOn != null">
				<template #key>{{ labels.finished }}</template>
				<template #value><MkTime :time="job.finishedOn" mode="detail"/></template>
			</MkKeyValue>
			<MkKeyValue v-if="job.processedOn != null && job.finishedOn != null">
				<template #key>{{ labels.spent }}</template>
				<template #value>{{ job.finishedOn - job.processedOn }}ms</template>
			</MkKeyValue>
			<MkKeyValue v-if="job.failedReason != null">
				<template #key>{{ labels.reason }}</template>
				<template #value><i style="color: var(--MI_THEME-error)" class="ti ti-alert-triangle"></i> {{ job.failedReason }}</template>
			</MkKeyValue>
			<MkKeyValue v-if="job.opts.attempts != null && job.opts.attempts > 0">
				<template #key>{{ labels.tries }}</template>
				<template #value>{{ job.attempts }} / {{ job.opts.attempts }}</template>
			</MkKeyValue>
			<MkKeyValue v-if="job.progress != null && typeof job.progress === 'number' && job.progress > 0">
				<template #key>{{ labels.progress }}</template>
				<template #value>{{ Math.floor(job.progress) }}%</template>
			</MkKeyValue>
		</div>
		<MkFolder :withSpacer="false">
			<template #label>{{ labels.options }}</template>
			<MkCode :code="JSON5.stringify(job.opts, null, '\t')" lang="js"/>
		</MkFolder>
	</div>
	<div v-else-if="tab === 'timeline'">
		<MkTl :events="timeline" groupBy="h">
			<template #left="{ event }">
				<div>
					<template v-if="event.type === 'finished'">
						<template v-if="job.isFailed && state !== 'completed'">
							<b>{{ labels.failed }}</b> <i class="ti ti-circle-x" style="color: var(--MI_THEME-error);"></i>
						</template>
						<template v-else>
							<b>{{ labels.completed }}</b> <i class="ti ti-check" style="color: var(--MI_THEME-success);"></i>
						</template>
					</template>
					<template v-else-if="event.type === 'processed'">
						<b>{{ labels.started }}</b> <i class="ti ti-player-play"></i>
					</template>
					<template v-else-if="event.type === 'attempt'">
						<b>{{ labels.tries }} · {{ event.attempt }}</b> <i class="ti ti-alert-triangle" style="color: var(--MI_THEME-warn);"></i>
					</template>
					<template v-else-if="event.type === 'created'">
						<b>{{ i18n.ts.createdAt }}</b> <i class="ti ti-plus"></i>
					</template>
				</div>
			</template>
			<template #right="{ event, timestamp, delta }">
				<div style="margin: 8px 0;">
					<template v-if="event.type === 'attempt'">
						<div>—</div>
					</template>
					<template v-else>
						<div><MkTime :time="timestamp" mode="detail"/></div>
						<div style="font-size: 90%; opacity: 0.7;">{{ timestamp }} (+{{ msSMH(delta) }})</div>
					</template>
				</div>
			</template>
		</MkTl>
	</div>
	<div v-else-if="tab === 'data'">
		<MkCode :code="JSON5.stringify(job.data, null, '\t')" lang="js"/>
	</div>
	<div v-else-if="tab === 'result'">
		<MkCode :code="JSON5.stringify(job.returnValue, null, '\t')" lang="json5"/>
	</div>
	<div v-else-if="tab === 'error'" class="_gaps_s">
		<MkCode v-for="log in job.stacktrace" :code="log" lang="stacktrace"/>
	</div>
	<div v-else-if="tab === 'logs'">
		<MkButton primary rounded @click="loadLogs()"><i class="ti ti-refresh"></i> {{ labels.load }}</MkButton>
		<div v-if="logs?.length === 0">{{ labels.noLogs }}</div>
		<div v-for="(log, index) in logs" :key="index" :class="$style.log">{{ log }}</div>
	</div>
</MkFolder>
</template>

<script lang="ts" setup>
import { ref, computed, onBeforeUnmount } from 'vue';
import * as Misskey from 'misskey-js';
import JSON5 from 'json5';
import type { TlEvent } from '@/components/MkTl.vue';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import MkButton from '@/components/MkButton.vue';
import MkTabs from '@/components/MkTabs.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkCode from '@/components/MkCode.vue';
import MkKeyValue from '@/components/MkKeyValue.vue';
import MkTl from '@/components/MkTl.vue';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';

function msSMH(v: number | null) {
	if (v == null) return 'N/A';
	if (v === 0) return '0';
	const suffixes = ['ms', 's', 'm', 'h'];
	const isMinus = v < 0;
	if (isMinus) v = -v;
	const i = Math.floor(Math.log(v) / Math.log(1000));
	const value = v / Math.pow(1000, i);
	const suffix = suffixes[i];
	return `${isMinus ? '-' : ''}${value.toFixed(1)}${suffix}`;
}

const props = defineProps<{
	job: Misskey.entities.QueueJob;
	queueType: typeof Misskey.queueTypes[number];
	state: Misskey.entities.AdminQueueJobsRequest['state'][number] | 'all' | 'latest';
}>();

const emit = defineEmits<{
	(ev: 'changed'): void;
}>();

const tab = ref('info');
const labels = i18n.ts._communityQueue;
const busy = ref(false);
let active = true;
onBeforeUnmount(() => {
	active = false;
});
const logs = ref<string[] | null>(null);
// Historical attempts do not identify the current state of a job.
// Only offer a retry from an explicit state filter, never from a mixed list.
const retryLabel = computed(() => {
	if (props.state === 'failed') return labels.again;
	return props.state === 'delayed' ? labels.promote : null;
});

type TlType = TlEvent<{
	type: 'created' | 'processed' | 'finished';
} | {
	type: 'attempt';
	attempt: number;
}>;

const timeline = computed(() => {
	const events: TlType[] = [{
		id: 'created',
		timestamp: props.job.timestamp,
		data: {
			type: 'created',
		},
	}];

	if (props.job.attempts > 1) {
		for (let i = 1; i < props.job.attempts; i++) {
			events.push({
				id: `attempt-${i}`,
				timestamp: props.job.timestamp + i,
				data: {
					type: 'attempt',
					attempt: i,
				},
			});
		}
	}
	if (props.job.processedOn != null) {
		events.push({
			id: 'processed',
			timestamp: props.job.processedOn,
			data: {
				type: 'processed',
			},
		});
	}
	if (props.job.finishedOn != null) {
		events.push({
			id: 'finished',
			timestamp: props.job.finishedOn,
			data: {
				type: 'finished',
			},
		});
	}
	return events;
});

async function changeJob(remove: boolean) {
	const action = remove ? labels.deleteJob : retryLabel.value;
	if (busy.value || !action) return;
	const queue = props.queueType;
	const jobId = props.job.id;
	const state = props.state;
	busy.value = true;
	try {
		const { canceled } = await os.confirm({
			type: 'warning',
			danger: true,
			okText: action,
			title: action + ' · ' + labels[queue],
			text: '#' + jobId + ' · ' + props.job.name,
		});
		if (!active || canceled || jobId !== props.job.id || queue !== props.queueType || props.state !== state) return;
		if (remove) {
			await os.apiWithDialog('admin/queue/remove-job', { queue, jobId });
		} else if (state === 'failed' || state === 'delayed') {
			await os.apiWithDialog('admin/queue/retry-job', { queue, jobId, expectedState: state }, undefined, {
				'd683c27c-14fb-44ed-bc3a-02647b38d4b2': { text: labels.stateChanged },
			});
		}
		if (active) emit('changed');
	} catch {
		// Refresh after a conflict so the stale action is no longer offered.
		if (active) emit('changed');
	} finally {
		busy.value = false;
	}
}

async function loadLogs() {
	logs.value = await os.apiWithDialog('admin/queue/show-job-logs', { queue: props.queueType, jobId: props.job.id });
}

function copyRaw() {
	const raw = JSON.stringify(props.job, null, '\t');
	copyToClipboard(raw);
}
</script>

<style lang="scss" module>
.log {
	overflow-wrap: anywhere;
}
</style>
