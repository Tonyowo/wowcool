<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-if="picks.length" class="_panel" :class="$style.panel">
	<strong>{{ i18n.ts._communityLayout.discussions }}</strong>
	<button class="_button" type="button" :aria-label="i18n.ts.close" @click="dismiss"><i class="ti ti-x" aria-hidden="true"></i></button>
	<template v-for="pick in picks" :key="pick.id">
		<MkA :id="prefix + pick.id" :to="'/notes/' + pick.id" :class="$style.link">
			<MkAvatar :user="pick.user" :link="false" :class="$style.avatar"/>
			<div>
				<div :class="$style.byline">
					<strong class="_nowrap">{{ pick.user.name || pick.user.username }}</strong>
					<MkTime :time="pick.createdAt"/>
				</div>
				<div :class="$style.summary">{{ getNoteSummary(pick).replace(/\s+/gu, ' ') }}</div>
			</div>
		</MkA>
		<button class="_button" type="button" :class="$style.comment" :aria-label="i18n.ts._community.comment" :aria-describedby="prefix + pick.id" :title="i18n.ts._community.comment" @click="comment(pick)">
			<i class="ti ti-message-circle" aria-hidden="true"></i>
		</button>
	</template>
</div>
</template>

<script lang="ts" setup>
import { computed, onActivated, onUnmounted, shallowRef, useId } from 'vue';
import type { entities } from 'misskey-js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { discussionPreferences, selectDiscussions } from '@/utility/discussion-selection.js';
import { getNoteSummary } from '@/utility/get-note-summary.js';
import { useGlobalEvent } from '@/events.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import * as os from '@/os.js';

const props = defineProps<{ notes: entities.Note[] }>();
const prefix = useId() + '-discussion-';
const key = 'wowcool:plaza-discussion:' + $i?.id;
const candidates = shallowRef<entities.Note[]>([]);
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
	request?.abort();
	candidates.value = [];
	try {
		sessionStorage.setItem(key, '1');
	} catch { /* Storage can be disabled. */ }
}

const picks = computed(() => selectDiscussions(candidates.value, props.notes, prefs.value));

async function load() {
	request?.abort();
	candidates.value = [];
	if (!$i || dismissed()) return;
	const controller = request = new AbortController();
	const timer = window.setTimeout(() => controller.abort(), 15000);
	removed.clear();
	try {
		const rows = await misskeyApi('notes/featured', { discussions: true, personalize: prefs.value.personalize, limit: 8 }, undefined, controller.signal);
		if (!controller.signal.aborted) candidates.value = rows.filter(note => !removed.has(note.id));
	} catch { /* Keep the timeline usable offline. */ } finally {
		window.clearTimeout(timer);
		if (request === controller) request = undefined;
	}
}

void load();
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

.summary {
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
	overflow-wrap: anywhere;
}

.avatar { width: 36px; height: 36px; }
</style>
