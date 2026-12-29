<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.row, { [$style.compact]: compact }]">
	<MkAvatar :user="item.user" :class="$style.avatar"/>
	<div :class="$style.body">
		<MkA :class="$style.name" :to="userPage(item.user)" :title="'@' + item.user.username">
			<span class="_nowrap"><MkUserName :user="item.user" :interactiveBadge="false"/></span>
			<MkAcct v-if="item.tag" class="_nowrap" :class="$style.handle" :user="item.user"/>
		</MkA>
		<span v-if="item.tag && !compact && item.user.host == null && item.user.verification?.description" class="_nowrap" :class="$style.detail" :title="item.user.verification.description">{{ item.user.verification.description }}</span>
		<MkA v-if="item.note && item.tag" :class="$style.work" :to="notePage(item.note)" :title="reason">
			<span class="_nowrap">{{ reason }}</span>
			<span v-if="!compact && showPreview" class="_nowrap" :class="$style.preview">
				<template v-if="warning">{{ i18n.ts._watchlist.ahead }}</template>
				<template v-else>{{ getNoteSummary(item.note, { showFiles: !item.note.text }).replace(/\s+/g, ' ') }}</template>
			</span>
		</MkA>
		<span v-else-if="item.tag" class="_nowrap" :class="$style.detail">{{ reason }}</span>
		<span v-else class="_nowrap" :class="$style.detail"><MkAcct :user="item.user"/> · {{ (item.user.host == null && item.user.verification?.description) || i18n.ts._communityGrowth.activeCreator }}</span>
	</div>
	<MkFollowButton :user="item.user" suggested :relation="!compact" :full="!compact"/>
</div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { entities } from 'misskey-js';
import { notePage } from '@@/js/note.js';
import { userPage } from '@@/js/user.js';
import MkFollowButton from '@/components/MkFollowButton.vue';
import { useNoteCapture } from '@/composables/use-note-capture.js';
import { useEpisodeWarning } from '@/composables/use-watchlist.js';
import { i18n } from '@/i18n.js';
import { getNoteSummary } from '@/utility/get-note-summary.js';

const props = defineProps<{ item: entities.UsersDiscoveryResponse[number] & { repeatedPreview?: boolean }; compact?: boolean }>();
const warning = useEpisodeWarning(() => props.item.note?.tags, ref(false));
const showPreview = computed(() => {
	const note = props.item.note;
	return !props.item.repeatedPreview && note && (warning.value || !!note.files?.length || note.text?.replace(/#[^\s#]+/gu, '').trim());
});
const reason = computed(() => {
	const tag = props.item.tag ?? '';
	return props.item.note ? i18n.tsx._communityGrowth.creatorPost({ tag }) : i18n.tsx._communityGrowth.creatorProfile({ tag });
});
if (props.item.note) useNoteCapture({ note: props.item.note, parentNote: null, forceCapture: true }).subscribe();
</script>

<style lang="scss" module>
.row {
	display: flex;
	align-items: center;
	min-width: 0;
	gap: 12px;
	min-height: 74px;
	line-height: 1.55;

	& + & {
		border-top: 1px solid var(--MI_THEME-divider);
	}
}

.avatar {
	flex: none;
	width: 44px;
	height: 44px;
}

.body {
	flex: 1;
	min-width: 0;
	padding-block: 6px;
}

.work, .detail, .work > span {
	display: block;
}

.name, .work {
	min-height: 24px;

	@media (hover: hover) {
		&:hover { text-decoration: underline; }
	}
}

.name {
	display: flex;
	align-items: baseline;
	gap: 6px;
	font-size: 1rem;
	font-weight: 600;
	> span { min-width: 0; }
}

.handle {
	max-width: 55%;
	font-size: max(12px, .85rem);
	font-weight: 400;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}

.work, .detail {
	font-size: max(13px, .93rem);
}

.work {
	min-width: 0;
	color: var(--MI_THEME-link);
	line-height: max(24px, 1.55em);
}

.detail, .preview {
	white-space: nowrap;
	text-overflow: ellipsis;
	overflow: hidden;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}

.compact {
	min-height: 60px;

	& + & {
		border-top: 0;
	}

	.avatar {
		width: 38px;
		height: 38px;
	}

	.work, .detail {
		font-size: max(12px, .85rem);
	}
}
</style>
