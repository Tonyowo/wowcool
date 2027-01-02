<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkStickyContainer>
	<template v-if="!community" #header>
		<MkTab
			v-model="tab"
			:tabs="[
				{ key: 'featured', label: i18n.ts.featured },
				{ key: 'notes', label: i18n.ts.notes },
				{ key: 'all', label: i18n.ts.all },
				{ key: 'files', label: i18n.ts.withFiles },
			]"
			:class="$style.tab"
		>
		</MkTab>
	</template>
	<div ref="rootEl">
		<MkNotesTimeline :key="tab === 'featured' ? 'featured' : 'notes'" :noGap="!community" :homeCard="community" :withControl="!community || withControl" :paginator="paginator" :pullToRefresh="false" :class="$style.tl">
			<template v-if="firstPost" #empty>
				<MkResult type="empty" emptyIcon="ti-message-circle" :text="i18n.ts._communityLayout.firstHint">
					<button type="button" class="_button _link" @click="os.post({}, $event.currentTarget)"><i class="_publishIcon" aria-hidden="true"></i> {{ i18n.ts._communityLayout.firstPost }}</button>
				</MkResult>
			</template>
		</MkNotesTimeline>
	</div>
</MkStickyContainer>
</template>

<script lang="ts" setup>
import { ref, computed, markRaw, useTemplateRef } from 'vue';
import * as Misskey from 'misskey-js';
import { useLibraryFilters } from '../library/filters.js';
import MkNotesTimeline from '@/components/MkNotesTimeline.vue';
import MkTab from '@/components/MkTab.vue';
import { useReadingPosition } from '@/composables/use-reading-position.js';
import { useGlobalEvent } from '@/events.js';
import { $i } from '@/i.js';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import { dependsOnRelationship, needsAccessRefresh } from '@/utility/community-history.js';
import { Paginator } from '@/utility/paginator.js';

const props = defineProps<{
	user: Misskey.entities.UserDetailed;
	withControl?: boolean;
	view?: 'replies' | 'featured';
}>();

const community = computed(() => instance.federation === 'none');
const local = computed(() => props.user.host == null && community.value);
const tab = ref<'featured' | 'notes' | 'all' | 'files'>((props.view === 'featured') ? 'featured' : 'all');

const featuredPaginator = markRaw(new Paginator('users/featured-notes', {
	limit: 10,
	params: {
		userId: props.user.id,
	},
}));

// A new profile snapshot must not reset pagination when the account is unchanged.
const userId = computed(() => props.user.id);
const notesPaginator = markRaw(new Paginator('users/notes', {
	limit: 10,
	computedParams: computed(() => ({
		userId: userId.value,
		profileView: local.value ? (props.view === 'replies' ? 'replies' as const : 'posts' as const) : undefined,
		withRenotes: tab.value === 'all',
		withReplies: local.value ? props.view === 'replies' : tab.value === 'all',
		withChannelNotes: tab.value === 'all',
		withFiles: tab.value === 'files',
	})),
}));

const paginator = computed(() => tab.value === 'featured' ? featuredPaginator : notesPaginator);
useLibraryFilters(paginator, computed(() => !community.value || !!props.withControl));

const rootEl = useTemplateRef('rootEl');
const ownFeed = computed(() => $i?.id === userId.value && tab.value === 'all' && !props.withControl &&
	notesPaginator.initialDate == null && !notesPaginator.searchQuery.value && notesPaginator.order.value === 'newest');
const firstPost = computed(() => ownFeed.value && !props.view && props.user.notesCount === 0);

useGlobalEvent('notePosted', note => {
	if (!ownFeed.value || note?.userId !== userId.value || !rootEl.value?.isConnected) return;
	if (local.value && !!note.replyId !== (props.view === 'replies')) return;
	// Reapply server visibility and profile filters without replacing a longer reading session.
	if (notesPaginator.items.value.length <= 10) void notesPaginator.init({ keepUntilSuccess: true });
});

// The profile can be recreated on back, before the async list has reached its old height.
useReadingPosition(rootEl, () => {
	const list = paginator.value;
	if (list.initialDate != null || list.order.value !== 'newest') return undefined;
	return JSON.stringify([props.user.id, props.view ?? 'posts', tab.value]);
}, () => {
	const list = paginator.value;
	if (list.canFetchOlder.value && !list.fetching.value && !list.fetchingOlder.value && !list.fetchOlderFailed.value) return list.fetchOlder();
	return undefined;
});

defineExpose({
	refreshRestrictedReplies() {
		// A reply can inherit a third user's audience, independently of this profile.
		if (props.view !== 'replies' || !needsAccessRefresh(notesPaginator)) return;
		// Drop private rows before the request, keeping other pages in place even offline.
		const rows = notesPaginator.items.value;
		for (const row of rows.filter(dependsOnRelationship)) notesPaginator.removeItem(row.id);
		void notesPaginator.init({ keepUntilSuccess: true, preservePages: rows.length <= 100 });
	},
	reload: () => paginator.value.reload(),
});
</script>

<style lang="scss" module>
.tab {
	padding: calc(var(--MI-margin) / 2) 0;
	background: var(--MI_THEME-bg);
}

.tl {
	background: var(--MI_THEME-bg);
	border-radius: var(--MI-radius);
	overflow: clip;
}
</style>
