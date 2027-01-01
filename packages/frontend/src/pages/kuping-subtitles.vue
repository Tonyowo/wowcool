<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<template #header>
		<div :class="feed.bar">
			<button class="_button" :aria-label="i18n.ts.goBack" @click="back"><i class="ti ti-arrow-left" aria-hidden="true"></i></button>
			<strong>{{ heading }}</strong>
		</div>
	</template>
	<div :class="feed.feed">
		<MkError v-if="failed" class="_panel" @retry="load()"/>
		<MkLoading v-else-if="loading"/>
		<div v-else-if="!subtitleId && !$i?.canPublishSubtitles" class="_panel" :class="$style.panel">{{ l.denied }}</div>
		<XList v-else-if="manage" :key="initialState" :drafts="initialState === 'draft'"/>
		<template v-else-if="work">
			<MkA class="_panel" :class="[$style.panel, $style.row]" :to="'/works/' + work.id + '?section=subtitles'">
				<XCover :work="work" :class="$style.cover"/>
				<div class="_gaps_s">
					<strong>{{ editionTitle(work) }}</strong>
					<small v-if="work.year || (!standalone && work.total)">{{ [work.year || '', !standalone && work.total ? i18n.tsx._kuping.episodes({ n: work.total }) : ''].filter(Boolean).join(' · ') }}</small>
				</div>
				<i class="ti ti-chevron-right" aria-hidden="true"></i>
			</MkA>
			<section v-if="subtitleId && row && entry" class="_panel _gaps" :class="[$style.panel, $style.detail]">
				<div :class="$style.row">
					<MkAvatar :user="row.user" :class="$style.avatar"/>
					<div class="_gaps_s">
						<strong><MkUserName :user="row.user"/></strong>
						<small :class="$style.version">
							<span aria-live="polite">{{ standalone ? entry.version : label(entry.episode) + ' · ' + entry.version }}</span>
							<MkTime :time="entry.date"/>
						</small>
					</div>
				</div>
				<div v-if="row.user.id === $i?.id && $i?.canPublishSubtitles" :class="$style.ownerTools">
					<MkA v-if="!standalone && row.nextEpisode != null" :to="'/works/subtitles/edit/' + row.id + '?mode=add&episode=' + row.nextEpisode" :class="$style.link"><i class="ti ti-plus" aria-hidden="true"></i> {{ l.add }}</MkA>
					<MkA :to="'/works/subtitles/edit/' + row.id + '?episode=' + episode" :class="$style.link"><i class="ti ti-edit" aria-hidden="true"></i> {{ i18n.ts.edit }}{{ standalone ? '' : ' ' + label(episode) }}</MkA>
				</div>
				<div :class="$style.tags"><span v-for="(tag, index) in editionTags" :key="index">{{ tag }}</span></div>
				<strong v-if="sorted.length > 1">{{ l.episode }}</strong>
				<div v-if="sorted.length > 1" ref="episodeList" role="group" :aria-label="l.episode" :class="$style.episodes">
					<button v-for="item in sorted" :key="item.episode" class="_button" :aria-pressed="item === entry" @click="selectDetail(item.episode)">{{ label(item.episode) }}</button>
				</div>
				<div v-if="entry.note" class="_gaps_s">
					<strong>{{ l.note }}</strong>
					<div :class="$style.note">{{ entry.note }}</div>
				</div>
				<div :class="$style.channels">
					<strong>{{ l.channels }}</strong>
					<div v-for="(channel, index) in displayed" :key="index" :class="[$style.channel, channel.accessCode && $style.withCode]">
						<div :class="$style.provider">
							<i :class="['ti', channel.icon]" aria-hidden="true"></i>
							<div>
								<strong><bdi>{{ channel.name }}</bdi></strong>
								<bdi v-if="channel.label"> · {{ channel.label }}</bdi>
								<small v-if="channel.name !== channel.host"><bdi>{{ channel.host }}</bdi></small>
								<small v-if="channel.reported" :class="$style.error">{{ l.linkIssue }}</small>
							</div>
						</div>
						<button v-if="channel.accessCode" type="button" class="_button" :class="$style.code" :aria-label="l.copyCode + ' · ' + channel.name + ' ' + (channel.label || '')" @click="copyToClipboard(channel.accessCode)">
							<i class="ti ti-copy" aria-hidden="true"></i> {{ l.copyCode }} <bdi>{{ channel.accessCode }}</bdi>
						</button>
						<a :class="$style.open" :aria-label="(video ? l.openVideo : l.get) + ' · ' + channel.name + ' ' + (channel.label || '')" :href="channel.url" target="_blank" rel="noopener noreferrer nofollow ugc">{{ video ? l.openVideo : l.get }} <i class="ti ti-external-link" aria-hidden="true"></i></a>
						<button v-if="row.user.id !== $i?.id" type="button" class="_button" :class="$style.feedback" :disabled="reporting || sent.has(reportKey(index))" :aria-label="(sent.has(reportKey(index)) ? l.linkReported : l.reportLink) + ' · ' + channel.name + ' ' + (index + 1)" :title="sent.has(reportKey(index)) ? l.linkReported : l.reportLink" @click="reportLink(index)">
							<i :class="['ti', sent.has(reportKey(index)) ? 'ti-check' : 'ti-link-off']" aria-hidden="true"></i>
						</button>
					</div>
				</div>
				<div :class="$style.actions">
					<button type="button" class="_button" :disabled="sharing" :aria-busy="sharing" @click="share"><i class="ti ti-share" aria-hidden="true"></i> {{ l.share }}</button>
				</div>
			</section>
			<form v-else class="_panel _gaps" :class="$style.panel" @submit.prevent="save('public')">
				<fieldset ref="editor" :disabled="saving" class="_gaps">
					<div v-if="row && row.state !== 'draft'" :class="$style.tags">
						<span v-for="(tag, index) in editionTags" :key="index">{{ tag }}</span>
					</div>
					<template v-else>
						<div :class="$style.kinds">
							<button type="button" class="_button" :aria-pressed="!video" @click="changeType(false)"><i class="ti ti-file-text" aria-hidden="true"></i>{{ l.file }}</button>
							<button type="button" class="_button" :aria-pressed="video" @click="changeType(true)"><i class="ti ti-video" aria-hidden="true"></i>{{ l.video }}</button>
						</div>
						<div :class="$style.editionFields">
							<label>{{ l.language }}<input v-model="resource.language" required maxlength="32" placeholder="ZH / JA"></label>
							<label v-if="video">{{ l.videoMode }}
								<select v-model="movie.format">
									<option :value="videoFormats[0]">{{ l.burned }}</option>
									<option :value="videoFormats[1]">{{ l.selectable }}</option>
								</select>
							</label>
							<label v-else>{{ l.format }}
								<select v-model="fileFormat" :aria-label="l.format">
									<option v-for="item in fileFormats" :key="item" :value="item">{{ item }}</option>
									<option value="">{{ i18n.ts.other }}</option>
								</select>
							</label>
							<label>{{ video ? l.videoSpec : l.source }}<input v-model="resource.source" required maxlength="32" :placeholder="video ? '1080p MP4' : 'WEB-DL'"></label>
							<label v-if="standalone">{{ l.version }}<input v-model="resource.version" maxlength="32" placeholder="v1"></label>
						</div>
						<label v-if="!video && !fileFormat">{{ l.format }}<input v-model="file.format" required maxlength="32" placeholder="SUB / IDX"></label>
					</template>
					<div v-if="!standalone || (row && row.state !== 'draft')" :class="$style.editionFields">
						<label v-if="!standalone">{{ l.episode }}
							<select :value="episode" :aria-label="l.episode" required @change="changeEpisode">
								<template v-if="row && row.state !== 'draft'">
									<template v-if="adding">
										<option v-for="n in available" :key="n" :value="n">{{ label(n) }}</option>
									</template>
									<template v-else>
										<option v-for="item in sorted" :key="item.episode" :value="item.episode">{{ label(item.episode) }}</option>
									</template>
								</template>
								<template v-else>
									<option :value="0">{{ l.batch }}</option>
									<option v-for="n in choices" :key="n" :value="n">{{ label(n) }}</option>
									<option v-if="extraEpisode" :value="extraEpisode">{{ label(extraEpisode) }}</option>
								</template>
							</select>
						</label>
						<label>{{ l.version }}<input v-model="resource.version" maxlength="32" placeholder="v1"></label>
					</div>
					<div :class="$style.channels">
						<div :class="$style.row"><strong>{{ video ? l.videoLink : l.link }}</strong><small>{{ resource.channels.length }} / 10</small></div>
						<small>{{ l.shareHint }}</small>
						<div v-for="(channel, index) in resource.channels" :key="resource.channels.length === 1 ? 0 : channel.key" :data-channel="channel.key" :class="$style.editor">
							<div :class="$style.controls">
								<strong :class="$style.provider">
									<i :class="['ti', providers[index].icon]" aria-hidden="true"></i>
									<bdi>{{ providers[index].name || l.channels + ' ' + (index + 1) }}{{ !channel.naming && channel.label ? ' · ' + channel.label : '' }}</bdi>
								</strong>
								<button type="button" class="_button" :title="l.channelName" :aria-label="l.channelName + ' ' + (index + 1)" :aria-expanded="channel.naming" @click="channel.naming = !channel.naming"><i class="ti ti-pencil" aria-hidden="true"></i></button>
								<template v-if="resource.channels.length > 1">
									<button type="button" class="_button" :disabled="index === 0" :title="i18n.ts._reviewUi.moveUp" :aria-label="i18n.ts._reviewUi.moveUp + ' ' + (index + 1)" data-move="-1" @click="move(index, -1)"><i class="ti ti-arrow-up" aria-hidden="true"></i></button>
									<button type="button" class="_button" :disabled="index === resource.channels.length - 1" :title="i18n.ts._reviewUi.moveDown" :aria-label="i18n.ts._reviewUi.moveDown + ' ' + (index + 1)" data-move="1" @click="move(index, 1)"><i class="ti ti-arrow-down" aria-hidden="true"></i></button>
									<button type="button" class="_button" :title="i18n.ts.remove" :aria-label="i18n.ts.remove + ' ' + (index + 1)" @click="removeChannel(channel)"><i class="ti ti-trash" aria-hidden="true"></i></button>
								</template>
							</div>
							<label v-if="channel.naming">{{ l.channelName }}<input v-model="channel.label" maxlength="32" :placeholder="l.channelHint"></label>
							<div :class="$style.shareFields">
								<label>
									<span :class="$style.visuallyHidden">{{ video ? l.videoLink : l.link }} {{ index + 1 }}</span>
									<input v-model="channel.url" required maxlength="2048" autocomplete="off" type="url" placeholder="https://" :aria-invalid="!!linkErrors[index]" @paste="pasteShare($event, channel)" @input="linkChanged($event, channel)" @blur="channel.codeLink = channel.url"/>
									<small v-if="linkErrors[index]" role="status" :class="$style.error">{{ linkErrors[index] }}</small>
								</label>
								<label>
									<span :class="$style.visuallyHidden">{{ l.accessCode }}</span>
									<i v-if="channel.accessCode" class="ti ti-key" :class="$style.codeCaption" aria-hidden="true"></i>
									<input v-model="channel.accessCode" type="text" :placeholder="l.accessCode" autocapitalize="none" autocomplete="off" :spellcheck="false" :aria-invalid="invalidCode(channel)" @input="channel.codeLink = channel.url"/>
									<small v-if="invalidCode(channel)" role="status" :class="$style.error">{{ l.invalidCode }}</small>
								</label>
							</div>
							<label v-if="channel.reported" :class="$style.issue"><span>{{ l.linkIssue }}</span><span><input v-model="channel.resolved" type="checkbox"> {{ l.checkedLink }}</span></label>
						</div>
						<button v-if="resource.channels.length < 10" type="button" :class="$style.link" class="_button" @click="addChannel()"><i class="ti ti-plus" aria-hidden="true"></i> {{ l.addLink }}</button>
					</div>
					<label>{{ l.note }}<textarea v-model="resource.note" rows="2" maxlength="500"></textarea></label>
					<small>{{ l.publishHint }}</small>
					<div :class="$style.actions">
						<button v-if="!row || row.state === 'draft'" type="button" class="_button" :disabled="!validEdition" @click="save('draft')">{{ l.save }}</button>
						<button type="submit" class="_button" :class="$style.primary" :disabled="!complete || !validEdition">{{ row?.state === 'hidden' ? l.restore : heading }}</button>
					</div>
				</fieldset>
			</form>
		</template>
		<div v-else class="_panel">
			<MkResult type="notFound" :text="l.missing">
				<MkA v-if="editionId && $i?.canPublishSubtitles" class="_link" to="/works/subtitles/manage">{{ l.manage }}</MkA>
				<MkA v-else class="_link" to="/works">{{ i18n.ts._kuping.name }}</MkA>
			</MkResult>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { editionTitle } from './kuping-media.js';
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { entities } from 'misskey-js';
import { url } from '@@/js/config.js';
import { topicNames } from '@/utility/community-topics.js';
import { isStandaloneSubtitle, isSubtitleLink, parseSubtitleShare, subtitleProvider, isVideoFormat, subtitleFormatLabel, videoFormats } from '@/utility/subtitle-format.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import { settingsSession } from '@/pages/settings/session.js';
import { definePage } from '@/page.js';
import { mainRouter, useRouter } from '@/router.js';
import { catalogueCategory } from '@/utility/interest-directory.js';
import { onAppResume } from '@/utility/app-resume.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import * as os from '@/os.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import XCover from './kuping-cover.vue';
import XList from './kuping-subtitle-list.vue';
import feed from './community-feed.module.scss';

type Edition = entities.WorksSubtitlesResponse[number];
const props = defineProps<{ workId?: string; editionId?: string; subtitleId?: string; initialState?: string; selected?: string; mode?: string }>();
const l = i18n.ts._subtitles;
const router = useRouter();
const checkSession = $i && settingsSession($i);
const manage = computed(() => !props.workId && !props.editionId && !props.subtitleId);
const adding = computed(() => !!props.editionId && props.mode === 'add');
const heading = computed(() => manage.value ? l.manage : props.subtitleId ? l.detail : adding.value ? l.add : props.editionId && row.value?.state !== 'draft' ? l.edit : l.publish);
const work = shallowRef<Edition['work']>();
const row = shallowRef<Edition>();
const sorted = computed(() => [...row.value?.entries ?? []].sort((a, b) => a.episode - b.episode));
const choices = computed(() => Math.min(99999, work.value?.total || Math.max(100, (sorted.value.at(-1)?.episode ?? 0) + 1)));
// Unknown-length series can have a late selected episode. Avoid rendering thousands of options.
const extraEpisode = computed(() => !work.value?.total && Number(props.selected) > choices.value ? Number(props.selected) : undefined);
const available = computed(() => {
	const used = new Set(sorted.value.map(item => item.episode));
	const options: number[] = [];
	for (let n = 1; n <= choices.value; n++) if (!used.has(n)) options.push(n);
	if (extraEpisode.value && !used.has(extraEpisode.value)) options.push(extraEpisode.value);
	if (!used.has(0)) options.push(0);
	return options;
});
let channelKey = 0;
const video = ref(false);
let switchedType = false;

function initialResource(isVideo: boolean) {
	return { episode: 1, language: '', format: isVideo ? videoFormats[0] : 'ASS', source: isVideo ? '' : 'WEB-DL', channels: [newChannel()], note: '', version: 'v1' };
}

const file = reactive(initialResource(false));
const movie = reactive(initialResource(true));
const fileFormats = ['ASS', 'SRT', 'SUP'];
const fileFormat = ref(file.format);
watch(fileFormat, value => {
	if (value || fileFormats.includes(file.format)) file.format = value;
}, { flush: 'sync' });
const resource = computed(() => video.value ? movie : file);
const episode = computed(() => resource.value.episode);
// Keep old editions with more than one entry individually reachable.
const standalone = computed(() => work.value && isStandaloneSubtitle(work.value) && sorted.value.length <= 1 && (sorted.value[0]?.episode ?? 1) <= 1);
const entry = computed(() => row.value?.entries.find(e => e.episode === episode.value));
type Channel = Edition['entries'][number]['channels'][number];

function newChannel(channel?: Channel) {
	return {
		key: ++channelKey,
		url: channel?.url ?? '', codeLink: channel?.url ?? '', accessCode: channel?.accessCode ?? '',
		label: channel?.label ?? '', naming: !!channel?.label, multiple: false,
		reported: !!channel?.reported, resolved: false,
	};
}

type Input = ReturnType<typeof newChannel>;
const existing = computed<Channel[]>(() => entry.value?.channels ?? (entry.value ? [{ url: entry.value.url, accessCode: entry.value.accessCode }] : []));
const displayed = computed(() => {
	const links = existing.value.map(item => ({ ...item, ...subtitleProvider(item.url) }));
	return links.map(item => {
		const same = links.filter(other => other.name === item.name);
		if (same.length > 1 && (!item.label || same.some(other => other !== item && other.label === item.label))) {
			return { ...item, name: item.name + ' ' + (same.indexOf(item) + 1) };
		}
		return item;
	});
});
const entryChanged = computed(() => resource.value.channels.length !== (existing.value.length || 1) ||
	resource.value.channels.some((channel, index) => {
		const saved = existing.value[index];
		return channel.multiple || channel.resolved || channel.url !== (saved?.url ?? '') ||
			channel.label !== (saved?.label ?? '') || channel.accessCode !== (saved?.accessCode ?? '');
	}) || resource.value.note !== (entry.value?.note ?? '') || resource.value.version !== (entry.value?.version ?? 'v1'));
const editionTags = computed(() => row.value ? [row.value.language, subtitleFormatLabel(row.value.format), row.value.source] : []);
const providers = computed(() => resource.value.channels.map(item => subtitleProvider(item.url.trim())));
const linkErrors = computed(() => {
	const seen = new Set<string>();
	return resource.value.channels.map(item => {
		const link = item.url.trim();
		if (item.multiple) return l.pasteOne;
		if (!link) return '';
		if (!isSubtitleLink(link)) return l.invalidLink;
		const normalized = new URL(link).href;
		if (seen.has(normalized)) return l.duplicateLink;
		seen.add(normalized);
		return '';
	});
});
const complete = computed(() => resource.value.channels.every(channel => channel.url.trim()));

function invalidCode(channel: Input) {
	return !/^[a-zA-Z0-9_-]{0,32}$/.test(channel.accessCode.trim());
}

const editor = useTemplateRef('editor');

async function focusChannel(channel: Input, by = 0) {
	await nextTick();
	const container = editor.value?.querySelector('[data-channel="' + channel.key + '"]');
	const control = by ? container?.querySelector<HTMLButtonElement>('[data-move="' + by + '"]:enabled') : null;
	(control ?? container?.querySelector<HTMLInputElement>('input[type=url]'))?.focus();
}

function addChannel() {
	if (resource.value.channels.length >= 10) return;
	const channel = newChannel();
	resource.value.channels.push(channel);
	void focusChannel(channel);
}

function move(index: number, by: number) {
	const list = resource.value.channels;
	list.splice(index + by, 0, ...list.splice(index, 1));
	void focusChannel(list[index + by], by);
}

async function removeChannel(channel: Input) {
	if ((channel.url || channel.accessCode || channel.label) && (await os.confirm({ type: 'warning', text: l.removeLink })).canceled) return;
	const list = resource.value.channels;
	const index = list.indexOf(channel);
	if (index >= 0 && list.length > 1 && !saving.value) {
		list.splice(index, 1);
		void focusChannel(list[Math.min(index, list.length - 1)]);
	}
}

function linkChanged(event: Event, channel: Input) {
	channel.multiple = false;
	if (channel.codeLink && (event.target as HTMLInputElement).value !== channel.codeLink) channel.accessCode = '';
}

function pasteShare(event: ClipboardEvent, channel: Input) {
	const text = event.clipboardData?.getData('text/plain');
	if (!text) return;
	const share = parseSubtitleShare(text);
	if (!share) return;
	event.preventDefault();
	channel.multiple = share === 'multiple';
	if (share === 'multiple') return;
	if (share.accessCode || (channel.url && channel.url !== share.link)) channel.accessCode = share.accessCode;
	channel.url = share.link;
	channel.codeLink = share.link;
}

const reporting = ref(false);
const sent = ref(new Set<string>());

function reportKey(index: number) {
	return [row.value?.revision, episode.value, index].join('/');
}

async function reportLink(index: number) {
	const edition = row.value;
	const key = reportKey(index);
	if (!edition || reporting.value || sent.value.has(key) || !checkSession?.()) return;
	reporting.value = true;
	try {
		if ((await os.confirm({ type: 'question', text: l.reportPrompt })).canceled) return;
		if (!active || key !== reportKey(index) || !checkSession()) return;
		await os.apiWithDialog('works/report-subtitle-link', {
			id: edition.id, revision: edition.revision, episode: episode.value, index,
		}, undefined, { SUBTITLE_CONFLICT: { text: l.conflict } });
		sent.value.add(key);
	} catch { /* apiWithDialog displays the error. */ } finally {
		reporting.value = false;
	}
}

const validEdition = computed(() => {
	if (row.value && row.value.state !== 'draft' && (adding.value ? !available.value.includes(episode.value) : !entry.value)) return false;
	if (linkErrors.value.some(Boolean) || resource.value.channels.some(invalidCode) || (resource.value.channels.length > 1 && !complete.value)) return false;
	const format = resource.value.format.trim();
	return !!resource.value.language.trim() && !!resource.value.source.trim() && !!format && video.value === isVideoFormat(format);
});
const failed = ref(false);
const loading = ref(false);
const saving = ref(false);
const sharing = ref(false);
let shareTag: string | undefined;
let request: AbortController | undefined;

function changeType(isVideo: boolean) {
	if (isVideo === video.value) return;
	if (!switchedType) {
		const target = isVideo ? movie : file;
		target.episode = episode.value;
		target.language = resource.value.language;
		switchedType = true;
	}
	video.value = isVideo;
}

function label(n: number) {
	return n ? i18n.tsx._watchlist.episode({ n }) : l.batch;
}

// A deep link can target a late episode. Scroll only the episode list, never the page.
const episodeList = useTemplateRef('episodeList');
watch([episodeList, episode], () => {
	const list = episodeList.value;
	if (!list || list.scrollHeight <= list.clientHeight) return;
	const selected = list.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
	if (!selected) return;
	const bounds = list.getBoundingClientRect();
	if (selected.top < bounds.top) list.scrollTop += selected.top - bounds.top;
	else if (selected.bottom > bounds.bottom) list.scrollTop += selected.bottom - bounds.bottom;
}, { flush: 'post' });

function selectDetail(n: number) {
	resource.value.episode = n;
	if (router === mainRouter && props.subtitleId && String(n) !== props.selected) {
		router.replace('/works/subtitles/:subtitleId', { params: { subtitleId: props.subtitleId }, query: { episode: String(n) } });
	}
}

function changeEpisode(event: Event) {
	const input = event.target as HTMLSelectElement;
	const n = Number(input.value);
	input.value = String(episode.value);
	void switchTo(n);
}

async function switchTo(n: number) {
	if (n === episode.value) return;
	if (!row.value || row.value.state === 'draft') {
		resource.value.episode = n;
		return;
	}
	if (adding.value) {
		// Changing the destination of a new upload must not discard its fields.
		if (available.value.includes(n)) resource.value.episode = n;
		return;
	}
	if (!row.value.entries.some(e => e.episode === n)) return;
	if (entryChanged.value && (await os.confirm({ type: 'warning', text: i18n.ts._kuping.discardReview })).canceled) return;
	select(n);
}

function select(n: number) {
	resource.value.episode = n;
	resource.value.version = entry.value?.version ?? 'v1';
	resource.value.channels = existing.value.length ? existing.value.map(newChannel) : [newChannel()];
	resource.value.note = entry.value?.note ?? '';
}

async function load(background = false) {
	request?.abort();
	const current = request = new AbortController();
	if (!background) {
		loading.value = true;
		failed.value = false;
		work.value = undefined;
		row.value = undefined;
		shareTag = undefined;
		switchedType = false;
		video.value = false;
		Object.assign(file, initialResource(false));
		fileFormat.value = file.format;
		Object.assign(movie, initialResource(true));
	}
	try {
		if (manage.value || (!props.subtitleId && !$i?.canPublishSubtitles)) return;
		if (props.workId) {
			const result = await misskeyApi('works/show', { workId: props.workId }, undefined, current.signal);
			if (current.signal.aborted) return;
			if (catalogueCategory(result.category, result.parent) === 'game') {
				if (!active) {
					refreshOnReturn = true;
					return;
				}
				router.replace('/works/:workId', { params: { workId: result.id } });
				return;
			}
			const n = props.selected == null ? 1 : Number(props.selected);
			if (isStandaloneSubtitle(result) && n > 1) return;
			if (props.selected != null && (String(n) !== props.selected || !Number.isInteger(n) || n < 0 || n > Math.min(result.total || 99999, 99999))) return;
			work.value = result;
			select(n);
		} else {
			const [result] = await misskeyApi('works/subtitles', { id: props.subtitleId ?? props.editionId, mine: !!props.editionId }, undefined, current.signal);
			if (current.signal.aborted) return;
			const target = background && row.value && row.value.id === result?.id ? String(episode.value) : props.selected;
			failed.value = false;
			work.value = undefined;
			row.value = undefined;
			shareTag = undefined;
			if (!result || result.id !== (props.subtitleId ?? props.editionId) || !result.entries.length) return;
			if (props.editionId && result.user.id !== $i?.id) return;
			if (props.subtitleId && result.state !== 'public') return;
			const selected = result.entries.find(item => String(item.episode) === target);
			if (adding.value) {
				// A stale add link must never turn into an edit of a newly published episode.
				if (result.state !== 'public' || isStandaloneSubtitle(result.work) || result.nextEpisode == null ||
					selected || (target != null && (!/^(0|[1-9]\d{0,4})$/.test(target) || Number(target) > (result.work.total || 99999)))) return;
			} else if (target != null && !selected) return;
			row.value = result;
			work.value = result.work;
			video.value = isVideoFormat(result.format);
			resource.value.language = result.language;
			if (!video.value) fileFormat.value = fileFormats.includes(result.format) ? result.format : '';
			resource.value.format = result.format;
			resource.value.source = result.source;
			select(adding.value ? Number(target ?? result.nextEpisode) : selected?.episode ?? result.entries[0].episode);
		}
	} catch {
		if (!current.signal.aborted) failed.value = true;
	} finally {
		if (!current.signal.aborted) loading.value = false;
	}
}

async function save(state: 'public' | 'draft') {
	if (!$i?.canPublishSubtitles || props.subtitleId || (props.editionId && (row.value?.id !== props.editionId || row.value.user.id !== $i.id))) return;
	if (!work.value || saving.value || !validEdition.value || (state === 'public' && !complete.value)) return;
	if (!checkSession?.()) return;
	saving.value = true;
	const current = request;
	try {
		const result = await os.apiWithDialog('works/save-subtitle', {
			workId: work.value.id, id: row.value?.id, revision: row.value?.revision,
			language: resource.value.language, format: resource.value.format, source: resource.value.source,
			state, episode: episode.value, note: resource.value.note, version: resource.value.version, url: resource.value.channels[0].url.trim(), accessCode: resource.value.channels[0].accessCode.trim(),
			channels: resource.value.channels.map(({ url: link, label: name, accessCode, resolved }) => ({
				url: link.trim(), label: name.trim(), accessCode: accessCode.trim(), resolved,
			})),
		}, undefined, {
			SUBTITLE_CONFLICT: { text: l.conflict }, SUBTITLE_DENIED: { text: l.denied }, INVALID_SUBTITLE: { text: l.invalid },
		});
		if (current?.signal.aborted) return;
		refreshOnReturn = true;
		if (!active) return;
		if (state === 'public') router.replace('/works/subtitles/:subtitleId', { params: { subtitleId: result.id }, query: { episode: String(episode.value) } });
		else router.replace('/works/subtitles/manage', { query: { state: 'draft' } });
	} catch { /* apiWithDialog keeps the form intact on error. */ } finally {
		saving.value = false;
	}
}

async function share() {
	const r = row.value;
	const n = episode.value;
	const userId = $i?.id;
	if (!userId || sharing.value || !r || !entry.value || r.state !== 'public') return;
	sharing.value = true;
	try {
		// Only resolve the canonical tag on demand. A title can refer to several seasons.
		if (!shareTag && typeof AbortSignal.timeout === 'function') {
			const item = await misskeyApi('works/show', { workId: r.work.id }, undefined, AbortSignal.timeout(1200)).catch(() => null);
			if (!active || request?.signal.aborted || row.value !== r || $i?.id !== userId) return;
			if (item?.id === r.work.id) shareTag = topicNames([item.tag])[0];
		}
		if (episode.value !== n || !checkSession?.()) return;
		const caption = ['《' + editionTitle(r.work) + '》' + l.title, standalone.value ? '' : label(n), ...editionTags.value].filter(Boolean).join(' · ');
		await os.post({
			initialText: caption + '\n' + url + '/works/subtitles/' + r.id + '?episode=' + n,
			initialHashtags: shareTag ? '#' + shareTag : undefined,
			localDraftKey: `subtitle:${r.id}-${n}:${userId}`,
		});
	} finally {
		sharing.value = false;
	}
}

function back() {
	if (router === mainRouter && window.history.state?.fromApp) window.history.back();
	else if (work.value) router.replace('/works/:workId', { params: { workId: work.value.id }, query: { section: 'subtitles' } });
	else router.replace('/works');
}

// Reload cached details and pristine edits without losing unfinished work.
let active = true;
let refreshOnReturn = false;
onDeactivated(() => {
	active = false;
	if (row.value && (props.subtitleId || (!saving.value && row.value.state !== 'draft' && !entryChanged.value))) refreshOnReturn = true;
});
onActivated(() => {
	active = true;
	if (!refreshOnReturn) {
		// An editor cached under one episode may contain changes to another.
		if (!adding.value && props.editionId && row.value && row.value.state !== 'draft' && !saving.value && props.selected != null) {
			void switchTo(Number(props.selected));
		}
		return;
	}
	refreshOnReturn = false;
	void load();
});
watch([() => props.workId, () => props.editionId, () => props.subtitleId, () => props.selected, () => props.mode], ([, , id, selected]) => {
	if (id && row.value?.id === id && !loading.value) {
		const match = row.value.entries.find(item => String(item.episode) === selected);
		if (match) {
			select(match.episode);
			return;
		}
	}
	void load();
}, { immediate: true });
// Never replace an unfinished edit when another window receives focus.
const stopResume = onAppResume(() => {
	if (active && props.subtitleId && !loading.value) void load(true);
});
onBeforeUnmount(() => {
	stopResume();
	request?.abort();
});
definePage(() => ({ title: heading.value, icon: 'ti ti-badge-cc' }));
</script>

<style lang="scss" module>
.panel {
	padding: clamp(16px, 4vw, 26px);
	overflow-wrap: anywhere;
	small { font-size: var(--MI-captionSize); line-height: 1.55; color: var(--MI_THEME-muted); overflow-wrap: anywhere; }
	small.error { color: var(--MI_THEME-error); }
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	label { display: grid; align-content: start; gap: 8px; min-width: 0; font-size: .95em; }
	label > input, select, textarea {
		border: 1px solid var(--MI_THEME-divider);
		padding: 11px; min-width: 0; box-sizing: border-box; width: 100%;
		border-radius: 12px; background: var(--MI_THEME-bg); color: inherit; font: inherit;
		&:focus { outline: 2px solid var(--MI_THEME-accent); }
		&:read-only:not(select) { opacity: .8; }
	}
	@media (max-width: 480px) {
		&.row {
			padding-block: var(--MI-marginHalf);
			gap: var(--MI-marginHalf);
			.cover { width: 38px; }
		}
		label { gap: 4px; }
		label > input, select, textarea {
			min-height: var(--MI-touchTarget);
			font-size: max(16px, 1rem);
			padding-block: 8px;
		}
		// WebKit can ignore min-height on native selects.
		select { height: max(var(--MI-touchTarget), 2.75em); }
	}
}
.row {
	> div { min-width: 0; overflow-wrap: anywhere; }
	display: flex;
	align-items: center;
	gap: 14px;
	> i, .link { margin-left: auto; }
}
.detail {
	> .row strong { font-size: var(--MI-sectionTitle); }
	> .row > div { gap: 4px; }
}
.version {
	display: flex;
	align-items: baseline;
	flex-wrap: wrap;
	gap: 2px 12px;
	> span { min-width: 0; }
}
.code {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	min-height: var(--MI-touchTarget);
	color: var(--MI_THEME-accent);
	bdi { font-weight: 600; letter-spacing: .05em; }
}
.ownerTools {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 4px 20px;
	> a:first-child:not(:only-child) {
		background: var(--MI_THEME-accentedBg);
		padding: 0 14px;
		border-radius: 22px;
		font-weight: 600;
	}
}
.link { display: inline-flex; align-items: center; gap: 5px; flex: none; min-height: 44px; color: var(--MI_THEME-accent); }
.cover { width: 58px; flex: none; }
.avatar.avatar { width: 44px; height: 44px; flex: none; }
.tags, .episodes, .actions, .kinds {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	> * { padding: 0 12px; display: flex; align-items: center; justify-content: center; min-height: 40px; gap: 6px; background: var(--MI_THEME-bg); border-radius: 10px; }
	> [aria-pressed=true] { background: var(--MI_THEME-accentedBg); color: var(--MI_THEME-accent); font-weight: 600; }
}
.kinds {
	border-bottom: 1px solid var(--MI_THEME-divider);
	> button {
		position: relative;
		flex: 1;
		min-height: 44px;
		padding: 0 4px;
		background: none;
		&[aria-pressed=true] {
			background: none;
			&::after {
				content: '';
				position: absolute;
				bottom: 0;
				width: 32px;
				height: 3px;
				border-radius: 4px;
				background: currentColor;
			}
		}
	}
}
.tags span { min-height: 30px; font-size: var(--MI-captionSize); max-width: 100%; box-sizing: border-box; }
.episodes {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(100%, 5.2rem), 1fr));
	max-height: 200px;
	overflow-y: auto;
	font-variant-numeric: tabular-nums;
	overscroll-behavior: contain;

	> button {
		min-height: var(--MI-touchTarget);
		padding-inline: 4px;
		&:focus-visible { outline-offset: -3px; }
		&[aria-pressed=true] { box-shadow: inset 0 0 0 1px currentColor; }
	}
}
.actions {
	> * { flex: 1 auto; border-radius: 30px; min-height: 44px; }
	.primary { background: var(--MI_THEME-accent); color: var(--MI_THEME-fgOnAccent); font-weight: 600; }
	button:disabled { opacity: .5; }
}
.channels {
	display: grid;
	gap: 6px;
	grid-template-columns: minmax(0, 1fr);
	> .link { justify-self: start; font-weight: 600; }
}
.controls, .channel, .provider, .open {
	display: flex;
	align-items: center;
	gap: 8px;
}
.controls, .channel {
	> .provider {
		flex: 1;
		min-width: 0;
		> i { color: var(--MI_THEME-accent); font-size: 1.2em; }
		> div, bdi { min-width: 0; overflow-wrap: anywhere; }
		small { display: block; }
	}
}
.controls > button, .feedback {
	min-width: var(--MI-touchTarget);
	min-height: var(--MI-touchTarget);
	border-radius: 12px;
	color: var(--MI_THEME-muted);
	&:disabled { opacity: .4; }
	&:hover:not(:disabled) { color: var(--MI_THEME-accent); background: var(--MI_THEME-accentedBg); }
}
.controls { gap: 0; }
.editor {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 6px;
	& + .editor { border-top: 1px solid var(--MI_THEME-divider); padding-top: 4px; }
	.issue { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; min-height: 44px; }
}
.channel {
	border-top: 1px solid var(--MI_THEME-divider);
	padding: 8px 0;
	flex-wrap: wrap;
	.code { font-size: var(--MI-captionSize); min-width: 0; flex-wrap: wrap; overflow-wrap: anywhere; }
	.open {
		font-weight: 600;
		min-height: var(--MI-touchTarget);
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
		padding-inline: 14px;
		border-radius: 24px;
	}
	@media (max-width: 640px) {
		&:not(.withCode) > .provider { flex-basis: min(150px, 100%); }
		&.withCode > .provider { flex-basis: calc(100% - var(--MI-touchTarget) - 8px); }
		&.withCode .feedback { order: 1; }
		&.withCode .code, &.withCode .open { order: 2; }
		.open { margin-inline-start: auto; }
	}
}
.visuallyHidden {
	position: absolute;
	width: 1px;
	height: 1px;
	overflow: hidden;
	clip-path: inset(50%);
}
.codeCaption {
	position: absolute;
	inset-inline-end: 10px;
	top: 12px;
	color: var(--MI_THEME-muted);
	font-size: var(--MI-captionSize);
	pointer-events: none;
}
.shareFields {
	> label { position: relative; }
	.codeCaption + input { padding-inline-end: 32px; }
	display: grid;
	gap: 12px;
	grid-template-columns: minmax(0, 2fr) minmax(140px, 1fr);
	@media (max-width: 560px) { grid-template-columns: minmax(0, 1fr); }
}
.editionFields {
	display: grid;
	gap: 12px;
	grid-template-columns: repeat(auto-fit, minmax(min(116px, 100%), 1fr));
	@media (max-width: 450px) {
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
		> label:nth-child(3):last-child, > label:only-child { grid-column: 1 / -1; }
		input, select { padding-inline: 7px; }
	}
}
.note { white-space: pre-wrap; line-height: var(--MI-readingLine); overflow-wrap: anywhere; }
</style>
