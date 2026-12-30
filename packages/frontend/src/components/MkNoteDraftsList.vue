<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPagination :paginator="paginator" :withControl="showControls">
	<template #empty>
		<MkResult type="empty" :emptyIcon="scheduled ? 'ti-calendar-clock' : 'ti-file-pencil'" :text="scheduled ? i18n.ts._drafts.noScheduledPosts : i18n.ts._drafts.noDrafts"/>
	</template>

	<template #default="{ items }">
		<div class="_gaps_s">
			<div
				v-for="draft in (items as unknown as Misskey.entities.NoteDraft[])"
				:key="draft.id"
				:class="$style.draft"
			>
				<div :class="$style.draftBody" class="_gaps_s">
					<MkInfo v-if="draft.scheduledAt != null && draft.isActuallyScheduled">
						<I18n :src="i18n.ts.scheduledToPostOnX" tag="span">
							<template #x>
								<MkTime :time="draft.scheduledAt" :mode="'detail'" style="font-weight: bold;"/>
							</template>
						</I18n>
					</MkInfo>
					<div :class="$style.draftInfo">
						<div :class="$style.draftMeta">
							<div v-if="draft.reply" class="_nowrap">
								<i class="ti ti-message-circle"></i> <I18n :src="i18n.ts._drafts.replyTo" tag="span">
									<template #user>
										<Mfm v-if="draft.reply.user.name != null" :text="draft.reply.user.name" :plain="true" :nowrap="true"/>
										<MkAcct v-else :user="draft.reply.user"/>
									</template>
								</I18n>
							</div>
							<div v-else-if="draft.replyId" class="_nowrap">
								<i class="ti ti-message-circle"></i> <I18n :src="i18n.ts._drafts.replyTo" tag="span">
									<template #user>
										{{ i18n.ts.deletedNote }}
									</template>
								</I18n>
							</div>
							<div v-if="draft.renote && draft.text != null" class="_nowrap">
								<i class="ti ti-quote"></i> <I18n :src="i18n.ts._drafts.quoteOf" tag="span">
									<template #user>
										<Mfm v-if="draft.renote.user.name != null" :text="draft.renote.user.name" :plain="true" :nowrap="true"/>
										<MkAcct v-else :user="draft.renote.user"/>
									</template>
								</I18n>
							</div>
							<div v-else-if="draft.renoteId" class="_nowrap">
								<i class="ti ti-quote"></i> <I18n :src="i18n.ts._drafts.quoteOf" tag="span">
									<template #user>
										{{ i18n.ts.deletedNote }}
									</template>
								</I18n>
							</div>
							<div v-if="draft.channel" class="_nowrap">
								<i class="ti ti-device-tv"></i> {{ i18n.tsx._drafts.postTo({ channel: draft.channel.name }) }}
							</div>
						</div>
					</div>
					<div :class="$style.draftContent">
						<Mfm :text="summary(draft)" :plain="true" :author="draft.user"/>
					</div>
					<div :class="$style.draftFooter">
						<div :class="$style.draftVisibility">
							<span :title="audienceLabel(draft.privateAudience ?? draft.visibility)">
								<i class="ti" :class="audienceIcon[draft.privateAudience ?? draft.visibility]" :aria-label="audienceLabel(draft.privateAudience ?? draft.visibility)"></i>
							</span>
							<span v-if="!draft.privateAudience && draft.localOnly && instance.federation !== 'none'" :title="i18n.ts._visibility['disableFederation']"><i class="ti ti-rocket-off"></i></span>
						</div>
						<MkTime :time="draft.createdAt" :class="$style.draftCreatedAt" mode="detail" colored/>
					</div>
				</div>

				<div :class="$style.draftActions" class="_buttons">
					<template v-if="draft.scheduledAt != null && draft.isActuallyScheduled">
						<MkButton
							small
							@click="cancelSchedule(draft)"
						>
							<i class="ti ti-calendar-x"></i> {{ i18n.ts._drafts.cancelSchedule }}
						</MkButton>
					</template>
					<MkButton
						v-else
						small
						:disabled="opening || isCleaningPublishedDraft(draft)"
						@click="emit('restore', draft, $event)"
					>
						<i class="ti ti-edit" aria-hidden="true"></i> {{ i18n.ts._community.resume }}
					</MkButton>
					<MkButton
						v-tooltip="i18n.ts._drafts.delete"
						:aria-label="i18n.ts._drafts.delete"
						:disabled="isCleaningPublishedDraft(draft)"
						danger
						small
						:iconOnly="true"
						style="margin-left: auto;"
						@click="deleteDraft(draft)"
					>
						<i class="ti ti-trash" aria-hidden="true"></i>
					</MkButton>
				</div>
			</div>
		</div>
	</template>
</MkPagination>
</template>

<script lang="ts" setup>
import { watch, ref, markRaw } from 'vue';
import type * as Misskey from 'misskey-js';
import MkButton from '@/components/MkButton.vue';
import MkPagination from '@/components/MkPagination.vue';
import { hideDraftPreview } from '@/utility/community-drafts.js';
import { getNoteSummary } from '@/utility/get-note-summary.js';
import { audienceLabel, audienceIcon } from '@/utility/audience-label.js';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import { useGlobalEvent } from '@/events.js';
import * as os from '@/os.js';
import { Paginator } from '@/utility/paginator.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { isCleaningPublishedDraft } from '@/utility/published-drafts.js';
import MkInfo from '@/components/MkInfo.vue';

const props = defineProps<{ scheduled: boolean; opening?: boolean }>();
const emit = defineEmits<{
	restore: [draft: Misskey.entities.NoteDraft, event: MouseEvent];
	deleted: [];
}>();

function summary(draft: Misskey.entities.NoteDraft) {
	if (draft.cw != null || hideDraftPreview(draft)) return i18n.ts._community.privateDraft;
	return getNoteSummary(draft, { showRenote: false, showReply: false }) || i18n.ts.draft;
}

const paginator = markRaw(new Paginator('notes/drafts/list', {
	limit: 10,
	params: { scheduled: props.scheduled },
}));

// Keep the date filter accessible even when it returns no results.
const showControls = ref(false);
watch(() => paginator.items.value.length, length => {
	if (length > 1) showControls.value = true;
}, { immediate: true });

function refresh() {
	// The drafts endpoint accepts at most 100 rows in one request.
	if (paginator.items.value.length > 100) return;
	return paginator.init({ keepUntilSuccess: true, preservePages: true });
}

// The composer closes immediately after publishing. Its conditional cloud
// cleanup can finish later, even after the list has been reopened.
useGlobalEvent('publishedDraftSettled', (owner, id, revision, removed) => {
	if (props.scheduled) return;
	const row = paginator.items.value.find(item => item.id === id && item.userId === owner);
	if (!row || row.revision > revision) return;
	if (removed) {
		paginator.removeItem(id);
		emit('deleted');
	} else {
		void refreshDraft(id);
	}
});

// Reconcile the edited row without replacing the list and losing its scroll position.
async function refreshDraft(id: string) {
	const row = paginator.items.value.find(item => item.id === id);
	if (!row) return;
	const next = paginator.items.value.map(item => item.id).filter(other => other > id).sort()[0];
	const drafts = await misskeyApi('notes/drafts/list', { scheduled: false, untilId: next, limit: 10 }).catch(() => null);
	if (!drafts) return;
	const updated = drafts.find(item => item.id === id);
	if (updated) paginator.updateItem(id, current => updated.revision >= current.revision ? updated : current);
	else if ((drafts.length < 10 || drafts.some(item => item.id < id)) && paginator.items.value.includes(row)) paginator.removeItem(id);
}

defineExpose({ refresh, refreshDraft, showControls });

async function deleteDraft(draft: Misskey.entities.NoteDraft) {
	const { canceled } = await os.confirm({
		type: 'warning',
		danger: true,
		okText: i18n.ts.delete,
		text: i18n.ts._drafts.deleteAreYouSure,
	});

	if (canceled) return;

	os.apiWithDialog('notes/drafts/delete', { draftId: draft.id, ifRevision: draft.revision }).then(() => {
		emit('deleted');
	}).catch(() => {
		// apiWithDialog shows the error. Reload the latest revision on conflict.
	}).finally(() => paginator.reload());
}

async function cancelSchedule(draft: Misskey.entities.NoteDraft) {
	os.apiWithDialog('notes/drafts/update', {
		draftId: draft.id,
		ifRevision: draft.revision,
		isActuallyScheduled: false,
		scheduledAt: null,
	}).catch(() => {
		// The server may have accepted a newer version on another device.
	}).finally(() => paginator.reload());
}
</script>

<style lang="scss" module>
.draft {
	padding: 16px 0;
	border-bottom: 1px solid var(--MI_THEME-divider);
	overflow-wrap: anywhere;
}

.draftBody {
	width: 100%;
	min-width: 0;
}

.draftInfo {
	display: flex;
	width: 100%;
	font-size: 0.85em;
	opacity: 0.7;
}

.draftMeta {
	flex-grow: 1;
	min-width: 0;
}

.draftContent {
	display: -webkit-box;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	line-clamp: 2;
	overflow: hidden;
	font-size: 0.9em;
}

.draftFooter {
	display: flex;
	align-items: center;
	gap: 8px;
}

.draftVisibility {
	flex-shrink: 0;
}

.draftCreatedAt {
	font-size: 85%;
	opacity: 0.7;
}

.draftActions {
	margin-top: 12px;
}
</style>
