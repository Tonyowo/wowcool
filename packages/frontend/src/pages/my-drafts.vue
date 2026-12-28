<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<template #header>
		<MkProfileHeader :class="[layout.bar, $style.bar]" :title="i18n.ts._communityViewing.draftBox" fallback="/my">
			<button v-if="tab === 'local' && drafts.length" class="_button" :class="$style.manage" :disabled="opening" :aria-pressed="manage" @click="manage = !manage">{{ manage ? i18n.ts.done : i18n.ts.manage }}</button>
			<button v-else-if="tab !== 'local' && !cloud?.showControls" class="_button" :aria-label="i18n.ts.reload" :disabled="opening" @click="reloadCloud"><i class="ti ti-refresh" aria-hidden="true"></i></button>
		</MkProfileHeader>
	</template>
	<div :class="[layout.body, $style.section]">
		<div :class="$style.shortcuts" role="group" :aria-label="i18n.ts._communityViewing.draftBox">
			<button v-for="item in tabs" :key="item.key" class="_button" :aria-pressed="item.key === tab" :disabled="opening" @click="selectTab(item.key)">{{ item.title }}</button>
		</div>
		<MkNoteDraftsList v-if="tab !== 'local'" :key="tab" ref="cloud" :scheduled="tab === 'scheduled'" :opening="opening" @restore="resumeCloud" @deleted="loadCount"/>
		<template v-else>
			<MkResult v-if="!drafts.length" type="empty" emptyIcon="ti-file-pencil" :text="i18n.ts._drafts.noDrafts">
				<MkButton inline rounded primary @click="newPost">{{ i18n.ts._community.newPost }}</MkButton>
			</MkResult>
			<article v-for="draft in drafts" :key="draft.key" :class="$style.draft">
				<button class="_button" :class="$style.resume" :disabled="opening" @click="resume(draft, $event)">
					<span :class="$style.copy">
						<span :class="$style.meta">
							<time v-if="Number.isFinite(Date.parse(draft.updatedAt)) && differentDay(draft.updatedAt, Date.now())">{{ dayLabel(draft.updatedAt) }} {{ timeLabel(draft.updatedAt) }}</time>
							<MkTime v-else :time="draft.updatedAt"/>
							· {{ audienceLabel(draft.privateAudience ?? draft.visibility) }}
							{{ draft.editId ? i18n.ts.edit : draft.replyId ? i18n.ts.reply : draft.renoteId ? i18n.ts.quote : draft.channelId ? i18n.ts.channel : '' }}
						</span>
						<strong :class="$style.preview">{{ draft.preview == null ? i18n.ts._community.privateDraft : draft.preview || i18n.ts.draft }}</strong>
						<span v-if="draft.hashtags" class="_nowrap" :class="$style.tags">{{ appendTopics('', draft.hashtags) }}</span>
					</span>
					<MkDriveFileThumbnail v-if="draft.cover && !shouldHideFileByDefault(draft.cover)" :file="draft.cover" fit="cover" :class="$style.cover"/>
					<span v-if="!manage" :class="$style.action">{{ i18n.ts._community.resume }} <i class="ti ti-chevron-right" aria-hidden="true"></i></span>
				</button>
				<button v-if="manage" class="_button" :class="$style.remove" :disabled="opening" :aria-label="i18n.ts.delete" @click="remove(draft)"><i class="ti ti-trash" aria-hidden="true"></i></button>
			</article>
			<p :class="$style.count">{{ i18n.ts._community.localInfo }}</p>
		</template>
		<p v-if="tab !== 'local' && count != null" :class="$style.count">{{ i18n.ts.draftsAndScheduledNotes }} · {{ count }} / {{ me.policies.noteDraftLimit }}</p>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import { dayLabel, differentDay, timeLabel } from './library/dates.js';
import layout from './library/library.module.scss';
import type { entities } from 'misskey-js';
import MkProfileHeader from '@/components/MkProfileHeader.vue';
import MkNoteDraftsList from '@/components/MkNoteDraftsList.vue';
import { appendTopics } from '@/utility/community-content.js';
import { shouldHideFileByDefault } from '@/utility/sensitive-file.js';
import MkDriveFileThumbnail from '@/components/MkDriveFileThumbnail.vue';
import MkButton from '@/components/MkButton.vue';
import { ensureSignin } from '@/i.js';
import { audienceLabel } from '@/utility/audience-label.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { cloudDraftChanges, deviceDraftChanges, getDeviceDrafts, isRestorableDraft, readDrafts, storeDrafts } from '@/utility/community-drafts.js';
import { onAppResume } from '@/utility/app-resume.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import * as os from '@/os.js';

type Draft = ReturnType<typeof getDeviceDrafts>[number];
const me = ensureSignin();
const drafts = ref<Draft[]>([]);
const opening = ref(false);
const manage = ref(false);

const tabs = [
	{ key: 'local', title: i18n.ts._community.localDrafts },
	{ key: 'cloud', title: i18n.ts._community.cloudDrafts },
	{ key: 'scheduled', title: i18n.ts._drafts.schedule },
] as const;
type Tab = typeof tabs[number]['key'];
const tab = ref<Tab>('local');
const cloud = useTemplateRef('cloud');
const count = ref<number | null>(null);
let request = 0;

async function loadCount() {
	const id = ++request;
	const result = await misskeyApi('notes/drafts/count').catch(() => null);
	if (id === request && result != null) count.value = result;
}

function selectTab(next: Tab) {
	if (tab.value === next) return;
	if (next !== 'local' && tab.value === 'local') void loadCount();
	manage.value = false;
	tab.value = next;
}

function reloadCloud() {
	if (!cloud.value) return;
	void loadCount();
	void cloud.value.refresh();
}

function refresh() {
	drafts.value = getDeviceDrafts(readDrafts(), me.id);
	if (!drafts.value.length) manage.value = false;
}

let active = true;

function syncLocal() {
	if (active && tab.value === 'local' && !opening.value && !window.document.hidden) refresh();
}

function onStorage(event: StorageEvent) {
	if (event.key == null || event.key === 'drafts') syncLocal();
}

function onResume() {
	if (!active || opening.value) return;
	syncLocal();
	reloadCloud();
}

const stopResume = onAppResume(onResume);
watch(deviceDraftChanges, syncLocal);
watch(cloudDraftChanges, onResume);
watch(tab, syncLocal);
onMounted(() => {
	refresh();
	window.addEventListener('storage', onStorage);
});
onActivated(() => {
	active = true;
	refresh();
	reloadCloud();
});
onDeactivated(() => {
	active = false;
});
onUnmounted(() => {
	stopResume();
	window.removeEventListener('storage', onStorage);
});

async function newPost() {
	await os.post();
	refresh();
}

async function remove(draft: Draft) {
	const { canceled } = await os.confirm({ type: 'warning', danger: true, okText: i18n.ts.delete, text: i18n.ts._drafts.deleteAreYouSure });
	if (canceled) return;
	const latest = readDrafts();
	if (latest[draft.key]?.updatedAt === draft.updatedAt) {
		delete latest[draft.key];
		storeDrafts(latest);
	}
	refresh();
}

function unavailable() {
	return os.alert({ type: 'warning', text: i18n.ts._community.draftUnavailable });
}

async function resume(draft: Draft, event: MouseEvent) {
	if (opening.value) return;
	const trigger = event.currentTarget;
	opening.value = true;
	try {
		const load = (noteId?: string) => noteId ? misskeyApi('notes/show', { noteId }) : undefined;
		const [edit, reply, renote, channel] = await Promise.all([
			load(draft.editId), load(draft.replyId), load(draft.renoteId),
			draft.channelId ? misskeyApi('channels/show', { channelId: draft.channelId }) : undefined,
		]);
		if (edit && edit.userId !== me.id || reply?.isHidden || renote?.isHidden) return await unavailable();
		if (readDrafts()[draft.key]?.updatedAt !== draft.updatedAt) return;
		await os.post({
			localDraftKey: draft.key, cloudDraftId: draft.cloudId, editNote: edit, initialNote: edit,
			reply: edit?.reply ?? reply, renote: edit?.renote ?? renote,
			channel: edit?.channel ?? channel,
		});
	} catch {
		await unavailable();
	} finally {
		finishEditing(trigger);
	}
}

function finishEditing(trigger: EventTarget | null) {
	opening.value = false;
	refresh();
	void nextTick(() => {
		if (trigger instanceof HTMLElement && trigger.isConnected && window.document.activeElement === window.document.body) trigger.focus({ preventScroll: true });
	});
}

async function resumeCloud(draft: entities.NoteDraft, event: MouseEvent) {
	if (opening.value) return;
	if (!isRestorableDraft(draft, me.id)) return await unavailable();
	const trigger = event.currentTarget;
	opening.value = true;
	try {
		await os.post({ initialDraft: draft, channel: draft.channel, reply: draft.reply, renote: draft.renote });
	} finally {
		finishEditing(trigger);
		void loadCount();
		void cloud.value?.refreshDraft(draft.id);
	}
}

definePage(() => ({
	title: i18n.ts._communityViewing.draftBox,
	icon: 'ti ti-file-pencil',
}));
</script>

<style lang="scss" module>
.bar {
	--home-width: var(--home-library-width, 770px);
	& > .manage {
		font-size: .93rem;
		color: var(--MI_THEME-accent);
		font-weight: 600;
	}
}

.section {
	--home-width: var(--home-library-width, 770px);
	p { font-size: .93rem; color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
}

.count {
	text-align: center;
	line-height: 1.6;
	text-wrap: pretty;
}

.shortcuts {
	display: flex;
	gap: 4px;
	font-size: .93rem;
	overflow-x: auto;
	button {
		position: relative;
		flex: 1 0 auto;
		min-height: 44px;
		padding-inline: 6px;
		&[aria-pressed=true] {
			color: var(--MI_THEME-accent);
			font-weight: 600;
			&::after {
				content: '';
				position: absolute;
				inset: auto 0 0;
				margin-inline: auto;
				width: 32px;
				height: 3px;
				border-radius: 3px;
				background: currentColor;
			}
		}
		@media (hover: hover) {
			&:hover { color: var(--MI_THEME-accent); }
		}
	}
}

.action {
	flex: none;
	max-width: 35%;
	color: var(--MI_THEME-accent);
	font-size: .93rem;
}

.draft {
	display: flex;
	gap: 8px;
	align-items: center;
	border-bottom: 1px solid var(--MI_THEME-divider);
	padding: 16px 0;
}

.copy { flex: 1; min-width: 0; }
.resume {
	display: flex;
	align-items: center;
	gap: 12px;
	flex: 1;
	min-width: 0;
	text-align: start;
	line-height: 1.6;
}

.meta, .tags { display: block; font-size: 13px; color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
.tags { color: var(--MI_THEME-accent); }
.resume .cover { flex: none; width: 80px; height: 80px; border-radius: 10px; overflow: clip; }
.remove { width: 44px; min-height: 44px; color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
.remove:hover { color: var(--MI_THEME-error); }
.preview {
	font-size: 1.07rem;
	color: var(--MI_THEME-fg);
	margin-top: 4px;
	overflow-wrap: anywhere;
	display: -webkit-box;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	overflow: hidden;
}

</style>
