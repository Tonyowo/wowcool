<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-if="returning || picks.length" class="_panel" :class="[$style.panel, { [$style.single]: !picks.length }]">
	<strong v-if="picks.length">{{ returning ? labels.resumeDiscussion : labels.discussions }}</strong>
	<button class="_button" type="button" :aria-label="i18n.ts.close" @click="dismiss"><i class="ti ti-x" aria-hidden="true"></i></button>
	<MkA v-if="returning" :class="[$style.link, $style.resume]" :to="discussionLocation(returning)">
		<i class="ti ti-message-reply" :class="$style.bubble" aria-hidden="true"></i>
		<div>
			<strong>{{ returning.note.userId === $i?.id ? labels.resumePost : labels.resumeComment }}</strong>
			<div class="_nowrap" :class="$style.excerpt">{{ summary(returning.note) }}</div>
		</div>
		<i v-if="picks.length" class="ti ti-chevron-right" aria-hidden="true"></i>
	</MkA>
	<template v-for="pick in picks" :key="pick.id">
		<MkA :id="prefix + pick.id" :to="'/notes/' + pick.id" :class="$style.link">
			<MkAvatar :user="pick.user" :link="false" :class="$style.avatar"/>
			<div v-exposure="pick">
				<div :class="$style.byline">
					<strong class="_nowrap">{{ pick.user.name || pick.user.username }}</strong>
					<span v-if="matches.get(pick)" class="_nowrap" :class="$style.topic">{{ labels.topicMatch }} · #{{ matches.get(pick) }}</span>
					<MkTime v-else :time="pick.createdAt"/>
				</div>
				<div :class="$style.summary">{{ summary(pick) }}</div>
			</div>
		</MkA>
		<button class="_button" type="button" :class="$style.comment" :aria-label="i18n.ts._community.comment" :aria-describedby="prefix + pick.id" :title="i18n.ts._community.comment" @click="comment(pick)">
			<i class="ti ti-message-circle" aria-hidden="true"></i>
		</button>
	</template>
</div>
</template>

<script lang="ts" setup>
import { computed, onActivated, onUnmounted, ref, shallowRef, useId, watch } from 'vue';
import type { entities } from 'misskey-js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { discussionPreferences, selectDiscussions } from '@/utility/discussion-selection.js';
import { discussionLocation } from '@/composables/use-discussion-updates.js';
import { viewedPosts } from '@/utility/community-history.js';
import { recentDiscovery, vExposure } from '@/composables/use-discovery-exposure.js';
import { getNoteSummary } from '@/utility/get-note-summary.js';
import { useGlobalEvent } from '@/events.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import * as os from '@/os.js';

const props = withDefaults(defineProps<{
	notes: entities.Note[];
	continuation?: entities.NotesDiscussionUpdatesResponse[number] | null;
	suggest?: boolean;
	topics?: readonly string[];
}>(), { suggest: true });
const labels = i18n.ts._communityLayout;
const prefix = useId() + '-discussion-';
const key = 'wowcool:plaza-discussion:' + $i?.id;
const closed = ref(dismissed());
const candidates = shallowRef<entities.Note[]>([]);
// Freeze impressions for this selection: seeing the first row must not
// shuffle the summary while a reader paginates or returns from a detail.
let recent = new Set<string>();
const removed = new Set<string>();
const prefs = shallowRef(discussionPreferences());
let request: AbortController | undefined;

function comment(note: entities.Note) {
	void os.post({ reply: note, commentContext: { targetId: note.id, topLevel: true } });
}

function dismissed() {
	try {
		return sessionStorage.getItem(key) === '1';
	} catch {
		return false;
	}
}

function dismiss() {
	closed.value = true;
	request?.abort();
	candidates.value = [];
	try {
		sessionStorage.setItem(key, '1');
	} catch { /* Storage can be disabled. */ }
}

const returning = computed(() => !closed.value && props.continuation &&
	!props.notes.some(note => note.id === props.continuation?.note.id) ? props.continuation : null);
const picks = computed(() => {
	const shown = returning.value ? [...props.notes, returning.value.note] : props.notes;
	return selectDiscussions(candidates.value, shown, prefs.value, props.topics, recent).slice(0, returning.value ? 1 : 2);
});
const matches = computed(() => {
	const tags = new Set(prefs.value.personalize ? props.topics : []);
	return new Map(picks.value.map(pick => [pick, pick.tags?.find(tag => tags.has(tag))]));
});

function summary(note: entities.Note) {
	const text = getNoteSummary(note, { showFiles: !note.text?.trim(), showReply: false }).replace(/\s+/gu, ' ').trim();
	const tag = matches.value.get(note);
	return tag && text.endsWith(' #' + tag) ? text.slice(0, -tag.length - 2) : text;
}

async function load() {
	request?.abort();
	candidates.value = [];
	if (!$i || closed.value || !props.suggest) return;
	const controller = request = new AbortController();
	const timer = window.setTimeout(() => controller.abort(), 15000);
	recent = viewedPosts(prefs.value.personalize ? $i.id : undefined);
	if (prefs.value.personalize) for (const id of recentDiscovery()) recent.add(id);
	removed.clear();
	try {
		const rows = await misskeyApi('notes/featured', { discussions: true, personalize: prefs.value.personalize, limit: 16 }, undefined, controller.signal);
		if (!controller.signal.aborted) candidates.value = rows.filter(note => !removed.has(note.id));
	} catch { /* Keep the timeline usable offline. */ } finally {
		window.clearTimeout(timer);
		if (request === controller) request = undefined;
	}
}

watch(() => props.suggest, () => void load(), { immediate: true });
onActivated(() => {
	const previous = prefs.value.personalize;
	prefs.value = discussionPreferences();
	if (previous !== prefs.value.personalize) void load();
});
onUnmounted(() => request?.abort());

function removePost(id: string) {
	if (request) removed.add(id);
	candidates.value = candidates.value.filter(post => post.id !== id);
}

useGlobalEvent('noteDeleted', removePost);
useGlobalEvent('noteUpdated', note => removePost(note.id));
useGlobalEvent('authorExcluded', id => {
	candidates.value = candidates.value.filter(post => post.userId !== id);
});
</script>

<style lang="scss" module>
.panel {
	display: grid;
	grid-template-columns: minmax(0, 1fr) 44px;
	align-items: center;
	padding: 4px 12px 14px 16px;
	> strong { font-size: .93em; }
	gap: 8px;
	> button { width: 44px; height: 44px; border-radius: 50%; }
}

.comment {
	color: var(--MI_THEME-fgTransparentWeak);
	font-size: 1.2em;
	&:hover, &:focus-visible {
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
	}
}

.link {
	padding: 4px 0;
	min-height: 44px;
	min-width: 0;
	display: grid;
	grid-template-columns: 36px minmax(0, 1fr);
	align-items: start;
	gap: 12px;
	font-size: .93em;
	line-height: 1.65;
	> div { min-width: 0; }
	&:hover { text-decoration: none; }
	&:hover .summary { color: var(--MI_THEME-accent); }
}

.byline {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	> :last-child { flex-shrink: 0; font-size: .9em; color: var(--MI_THEME-fg); opacity: .75; }
}

.resume {
	grid-column: 1 / -1;
	grid-template-columns: 36px minmax(0, 1fr) 44px;
	align-items: center;
	> i:last-child { text-align: center; }
	&:hover strong { color: var(--MI_THEME-accent); }
}

.bubble {
	display: grid;
	place-items: center;
	width: 36px;
	height: 36px;
	color: var(--MI_THEME-accent);
	background: var(--MI_THEME-accentedBg);
	border-radius: 50%;
	font-size: 18px;
}

.single {
	padding-block: 10px;
	> button { grid-column: 2; grid-row: 1; }
	.resume {
		grid-column: 1;
		grid-row: 1;
		grid-template-columns: 36px minmax(0, 1fr);
	}
}

.excerpt { color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }

.byline .topic {
	max-width: 60%;
	color: var(--MI_THEME-accent);
	opacity: 1;
}

.summary {
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
	overflow-wrap: anywhere;
}

.avatar { width: 36px; height: 36px; }
</style>
