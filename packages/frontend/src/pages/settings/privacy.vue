<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker :class="ui.organized" path="/settings/privacy" :label="i18n.ts._communityAccount.privacyTitle" :keywords="['privacy']" icon="ti ti-lock-access">
	<AccountPanel :title="i18n.ts._communityAccount.privacyTitle">
		<form @submit.prevent="saveMain">
			<h2 :class="ui.sectionTitle"><i class="ti ti-user-check" aria-hidden="true"></i>{{ labels.followAccess }}</h2>
			<SearchMarker :keywords="['follow', 'lock', i18n.ts.makeFollowManuallyApprove]">
				<label :class="ui.toggle" :title="i18n.ts.lockedAccountInfo">
					<SearchLabel>{{ i18n.ts._communityAccount.approve }}</SearchLabel>
					<input v-model="isLocked" type="checkbox" role="switch" :disabled="busy"/>
				</label>
			</SearchMarker>
			<SearchMarker :keywords="['follow', 'auto', 'accept', i18n.ts.autoAcceptFollowed]">
				<label :class="ui.toggle" :title="i18n.ts._followApproval.autoAcceptDescription">
					<SearchLabel>{{ i18n.ts._communityAccount.auto }}</SearchLabel>
					<input v-model="autoAcceptFollowed" type="checkbox" role="switch" :disabled="busy"/>
				</label>
			</SearchMarker>
			<p :class="ui.hint">{{ labels.approvalHint }}</p>
			<h2 :class="ui.sectionTitle"><i class="ti ti-message-user" aria-hidden="true"></i>{{ labels.contactPrivacy }}</h2>
			<SearchMarker markerId="chatScope" data-in-app-search-marker-id="chatScope" :keywords="['chat', 'messaging', i18n.ts._chat.chatAllowedUsers]">
				<MkInfo v-if="$i.policies.chatAvailability === 'unavailable'">{{ i18n.ts._chat.chatNotAvailableForThisAccountOrServer }}</MkInfo>
				<label v-else :class="ui.choice">
					<SearchLabel>{{ i18n.ts._communityAccount.chat }}</SearchLabel>
					<select v-model="chatScope" :disabled="busy">
						<option v-for="option in chatScopeDef" :key="option.value" :value="option.value">{{ option.label }}</option>
					</select>
				</label>
			</SearchMarker>
			<p v-if="$i.policies.chatAvailability !== 'unavailable' && chatScope !== 'everyone'" :class="ui.hint">{{ labels.chatScopeHint }}</p>
			<SearchMarker :keywords="['online', 'status']">
				<label :class="ui.toggle" :title="i18n.ts.hideOnlineStatusDescription">
					<SearchLabel>{{ i18n.ts.hideOnlineStatus }}</SearchLabel>
					<input v-model="hideOnlineStatus" type="checkbox" role="switch" :disabled="busy"/>
				</label>
			</SearchMarker>
			<SearchMarker :keywords="['reaction', 'public', i18n.ts.makeReactionsPublic]">
				<label :class="ui.toggle" :title="i18n.ts.makeReactionsPublicDescription">
					<SearchLabel>{{ i18n.ts._communityPreferences.publicLikes }}</SearchLabel>
					<input v-model="publicReactions" type="checkbox" role="switch" :disabled="busy"/>
				</label>
			</SearchMarker>
			<SearchMarker :keywords="['explore', i18n.ts.makeExplorable]">
				<label :class="ui.toggle">
					<SearchLabel>{{ i18n.ts._communityAccount.discoverable }}</SearchLabel>
					<input v-model="isExplorable" type="checkbox" role="switch" :disabled="busy"/>
				</label>
			</SearchMarker>
			<h2 :class="ui.sectionTitle"><i class="ti ti-eye" aria-hidden="true"></i>{{ labels.listAccess }}</h2>
			<SearchMarker :keywords="['following', 'visibility', i18n.ts.followingVisibility]">
				<label :class="ui.choice">
					<SearchLabel>{{ i18n.ts._communityAccount.following }}</SearchLabel>
					<select v-model="followingVisibility" :disabled="busy">
						<option v-for="option in visibilityOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
					</select>
				</label>
			</SearchMarker>
			<SearchMarker :keywords="['follower', 'visibility', i18n.ts.followersVisibility]">
				<label :class="ui.choice">
					<SearchLabel>{{ i18n.ts.followersVisibility }}</SearchLabel>
					<select v-model="followersVisibility" :disabled="busy">
						<option v-for="option in visibilityOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
					</select>
				</label>
			</SearchMarker>
			<p :class="ui.hint">{{ i18n.ts._communityRelations.scopeHint }}</p>
			<div v-if="Object.keys(mainChanges).length" :class="ui.pendingSave">
				<span v-if="offline" role="status">{{ i18n.ts._communityRecovery.offline }}</span>
				<div v-else-if="conflicts.length" :class="$style.conflict">
					<span role="status">
						<strong v-for="item in conflictDetails" :key="item">{{ item }}</strong>
						{{ accountLabels.privacyConflict }}
					</span>
					<button type="button" class="_textButton" :disabled="busy" @click="useLatest">{{ accountLabels.useLatest }}</button>
				</div>
				<button v-if="!conflicts.length" type="submit" class="_buttonPrimary" :class="ui.save" :disabled="offline || busy">{{ i18n.ts._communityAccount.save }}</button>
			</div>
		</form>
		<SearchMarker :label="i18n.ts.advancedSettings" :keywords="['advanced']">
			<details v-reveal-search :class="ui.details">
				<summary>{{ i18n.ts.advancedSettings }}</summary>
				<div class="_gaps_m">
					<MkInfo>{{ i18n.ts._communityAccount.immediate }}</MkInfo>
					<SearchMarker
						:keywords="[
							'follow', 'request', 'approval', 'age',
							i18n.ts._communityAccount.approvalAge,
							i18n.ts._communityAccount.approvalAgeHint,
							i18n.ts._followApproval.local,
							i18n.ts._followApproval.localDescription,
							i18n.ts._followApproval.remote,
							i18n.ts._followApproval.remoteDescription,
						]"
					>
						<FormSlot>
							<template #label><SearchLabel>{{ i18n.ts._followApproval.title }}</SearchLabel></template>
							<div class="_gaps_m">
								<div v-if="instance.federation !== 'none'"><SearchText>{{ i18n.ts._followApproval.description }}</SearchText></div>
								<MkInfo v-if="$i.isLocked"><SearchText>{{ i18n.ts._followApproval.inactiveDescription }}</SearchText></MkInfo>
								<MkDisableSection :disabled="$i.isLocked">
									<div class="_gaps_m">
										<div v-for="setting in visibleFollowApprovalSettings" :key="setting.key" class="_gaps_s">
											<MkSelect v-model="setting.mode" :items="followApprovalModes" @update:modelValue="saveFollowApproval(setting)">
												<template #label>{{ setting.label }}</template>
												<template #caption>{{ setting.caption }}</template>
											</MkSelect>
											<MkInput v-if="setting.mode === 'custom'" :modelValue="setting.amount" type="number" :min="1 / FOLLOW_APPROVAL_UNIT_SECONDS[setting.unit]" :max="FOLLOW_APPROVAL_MAX_SECONDS / FOLLOW_APPROVAL_UNIT_SECONDS[setting.unit]" step="any" @update:modelValue="scheduleFollowApprovalSave(setting, $event)">
												<template #label>{{ i18n.ts._followApproval.period }}</template>
												<template #suffix>{{ setting.unit === 'day' ? i18n.ts._time.day : i18n.ts._time.hour }}</template>
												<template v-if="followApprovalPeriodToSeconds(setting.amount, setting.unit) == null" #caption>{{ i18n.ts._followApproval.invalidPeriod }}</template>
											</MkInput>
											<MkSelect v-if="setting.mode === 'custom'" v-model="setting.unit" :items="followApprovalUnits" @update:modelValue="saveFollowApproval(setting)">
												<template #label>{{ i18n.ts._followApproval.unit }}</template>
											</MkSelect>
										</div>
									</div>
								</MkDisableSection>
							</div>
						</FormSlot>
					</SearchMarker>
					<SearchMarker :keywords="['crawle', 'index', 'search', i18n.ts.noCrawle]">
						<MkSwitch v-model="allowSearch" @update:modelValue="save()">
							<template #label><SearchLabel>{{ i18n.ts._communityPreferences.searchEngine }}</SearchLabel></template>
						</MkSwitch>
					</SearchMarker>
					<SearchMarker :keywords="['crawle', 'ai']">
						<MkSwitch v-model="preventAiLearning" @update:modelValue="save()">
							<template #label><SearchLabel>{{ i18n.ts.preventAiLearning }}</SearchLabel></template>
							<template #caption><SearchText>{{ i18n.ts._communityAccount.aiHint }}</SearchText></template>
						</MkSwitch>
					</SearchMarker>

					<SearchMarker :keywords="['lockdown']">
						<FormSection>
							<template #label><SearchLabel>{{ i18n.ts._communityAccount.postAccess }}</SearchLabel></template>

							<div class="_gaps_m">
								<SearchMarker :keywords="['login', 'signin']">
									<MkSwitch :modelValue="requireSigninToViewContents" @update:modelValue="update_requireSigninToViewContents">
										<template #label><SearchLabel>{{ i18n.ts._accountSettings.requireSigninToViewContents }}</SearchLabel></template>
										<template #caption>
											{{ i18n.ts._communityAccount.signinHint }}
										</template>
									</MkSwitch>
								</SearchMarker>

								<SearchMarker
									:label="i18n.ts._communityAccount.historyVisibility"
									:keywords="['history', 'follower', 'hide', i18n.ts._accountSettings.makeNotesFollowersOnlyBefore, i18n.ts._accountSettings.makeNotesHiddenBefore]"
									:texts="[i18n.ts._accountSettings.makeNotesFollowersOnlyBeforeDescription, i18n.ts._accountSettings.makeNotesHiddenBeforeDescription]"
								>
									<div class="_gaps_m">
										<FormSlot v-for="rule in historyRules" :key="rule.key">
											<template #label>{{ rule.label }}</template>
											<div class="_gaps_s" role="group" :aria-label="rule.label">
												<MkSelect v-model="rule.draft.mode" :items="historyModes" :ariaLabel="rule.label" :disabled="rule.busy"/>
												<template v-if="rule.draft.mode === 'relative'">
													<MkSelect
														v-model="rule.draft.period"
														:items="historyPeriods"
														:ariaLabel="rule.label + ' · ' + i18n.ts._accountSettings.notesHavePassedSpecifiedPeriod"
														:disabled="rule.busy"
													/>
													<label v-if="rule.draft.period === 'custom'" :class="ui.field">
														{{ accountLabels.historyMonths }}
														<input
															v-model="rule.draft.months" type="number" inputmode="numeric" min="1" max="828" step="1"
															:aria-invalid="historyValue(rule) === undefined" :aria-describedby="rule.id" :disabled="rule.busy"
														/>
													</label>
												</template>
												<div v-else-if="rule.draft.mode === 'date'" :class="ui.field">
													<input
														v-model="rule.draft.date" type="date" min="1970-01-02" max="2038-01-18"
														:aria-label="rule.label + ' · ' + i18n.ts._accountSettings.notesOlderThanSpecifiedDateAndTime"
														:aria-invalid="historyValue(rule) === undefined" :aria-describedby="rule.id" :disabled="rule.busy"
													/>
												</div>
												<span v-show="historyError(rule)" :id="rule.id" role="status" class="_caption">{{ historyError(rule) }}</span>
												<div v-if="historyChanged(rule)" :class="$style.historyActions">
													<button type="button" class="_buttonPrimary" :disabled="offline || rule.busy || !!historyError(rule)" @click="saveHistory(rule)">{{ i18n.ts.save }}</button>
													<button type="button" class="_textButton" :disabled="rule.busy" @click="resetHistory(rule)">{{ i18n.ts.cancel }}</button>
												</div>
											</div>
											<template #caption>{{ rule.description }}</template>
										</FormSlot>
									</div>
								</SearchMarker>

								<MkInfo warn>{{ accountLabels.outsideCopies }}</MkInfo>
							</div>
						</FormSection>
					</SearchMarker>
				</div>
			</details>
		</SearchMarker>
	</AccountPanel>
</SearchMarker>
</template>

<script lang="ts" setup>
import { ref, useId, reactive, computed, watch, onBeforeUnmount } from 'vue';
import AccountPanel from './account-panel.vue';
import ui from './account.module.scss';
import { useRevealSearch } from './reveal-search.js';
import type { FollowApprovalPeriodUnit } from '@/utility/follow-approval.js';
import MkSwitch from '@/components/MkSwitch.vue';
import MkSelect from '@/components/MkSelect.vue';
import FormSection from '@/components/form/section.vue';
import { changedSettings } from '@/utility/changed-settings.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { useComposerOffline } from '@/composables/use-composer-offline.js';
import { i18n } from '@/i18n.js';
import { invalidateRelationships } from '../user/relationship-cache.js';
import { instance } from '@/instance.js';
import { settingsSession } from './session.js';
import { ensureSignin } from '@/i.js';
import { refreshCurrentAccount, updateCurrentAccount } from '@/accounts.js';
import { definePage } from '@/page.js';
import FormSlot from '@/components/form/slot.vue';
import { formatDateTimeString } from '@/utility/format-time-string.js';
import { useMkSelect } from '@/composables/use-mkselect.js';
import MkInput from '@/components/MkInput.vue';
import MkDisableSection from '@/components/MkDisableSection.vue';
import { FOLLOW_APPROVAL_MAX_SECONDS, FOLLOW_APPROVAL_UNIT_SECONDS, followApprovalPeriodFromSeconds, followApprovalPeriodToSeconds } from '@/utility/follow-approval.js';
import * as os from '@/os.js';
import MkInfo from '@/components/MkInfo.vue';

const $i = ensureSignin();
const checkSession = settingsSession($i);
const vRevealSearch = useRevealSearch();
const labels = i18n.ts._communityPreferences;

const accountLabels = i18n.ts._communityAccount;
const isLocked = ref($i.isLocked);
const autoAcceptFollowed = ref($i.autoAcceptFollowed);

type FollowApprovalSetting = {
	key: 'followApprovalLocalSeconds' | 'followApprovalRemoteSeconds';
	mode: 'default' | 'disabled' | 'custom';
	amount: number | null;
	unit: FollowApprovalPeriodUnit;
	label: string;
	caption: string;
};

const followApprovalSettings = ref<FollowApprovalSetting[]>([
	{
		key: 'followApprovalLocalSeconds',
		mode: $i.followApprovalLocalSeconds == null ? 'default' : $i.followApprovalLocalSeconds === 0 ? 'disabled' : 'custom',
		...followApprovalPeriodFromSeconds($i.followApprovalLocalSeconds || 7 * 86400),
		label: instance.federation === 'none' ? accountLabels.approvalAge : i18n.ts._followApproval.local,
		caption: instance.federation === 'none' ? accountLabels.approvalAgeHint : i18n.ts._followApproval.localDescription,
	},
	{
		key: 'followApprovalRemoteSeconds',
		mode: $i.followApprovalRemoteSeconds == null ? 'default' : $i.followApprovalRemoteSeconds === 0 ? 'disabled' : 'custom',
		...followApprovalPeriodFromSeconds($i.followApprovalRemoteSeconds || 7 * 86400),
		label: i18n.ts._followApproval.remote,
		caption: i18n.ts._followApproval.remoteDescription,
	},
]);

const visibleFollowApprovalSettings = computed(() => followApprovalSettings.value.filter(setting =>
	instance.federation !== 'none' || setting.key === 'followApprovalLocalSeconds'));

const followApprovalModes = [
	{ label: accountLabels.approvalDefault, value: 'default' },
	{ label: i18n.ts.disabled, value: 'disabled' },
	{ label: i18n.ts._followApproval.custom, value: 'custom' },
];

const followApprovalUnits = [
	{ label: i18n.ts._time.hour, value: 'hour' },
	{ label: i18n.ts._time.day, value: 'day' },
];

const followApprovalSaveTimers = new Map<FollowApprovalSetting['key'], number>();

function scheduleFollowApprovalSave(setting: FollowApprovalSetting, amount: number) {
	if (Object.is(setting.amount, amount)) return;
	setting.amount = amount;
	window.clearTimeout(followApprovalSaveTimers.get(setting.key));
	followApprovalSaveTimers.set(setting.key, window.setTimeout(() => saveFollowApproval(setting), 1000));
}

onBeforeUnmount(() => {
	for (const setting of followApprovalSettings.value) {
		if (followApprovalSaveTimers.has(setting.key)) saveFollowApproval(setting);
	}
});

let approvalQueue = Promise.resolve();
const approvalVersions = new Map<FollowApprovalSetting['key'], number>();
const pendingApprovals = new Set<FollowApprovalSetting['key']>();

function applyApproval(setting: FollowApprovalSetting) {
	const seconds = $i[setting.key];
	setting.mode = seconds == null ? 'default' : seconds === 0 ? 'disabled' : 'custom';
	Object.assign(setting, followApprovalPeriodFromSeconds(seconds || 7 * 86400));
}

for (const setting of followApprovalSettings.value) {
	watch(() => $i[setting.key], () => {
		if (!pendingApprovals.has(setting.key) && !followApprovalSaveTimers.has(setting.key)) applyApproval(setting);
	});
}

function saveFollowApproval(setting: FollowApprovalSetting) {
	window.clearTimeout(followApprovalSaveTimers.get(setting.key));
	followApprovalSaveTimers.delete(setting.key);
	const seconds = followApprovalPeriodToSeconds(setting.amount, setting.unit);
	if (setting.mode === 'custom' && seconds == null) {
		return;
	}
	const value = setting.mode === 'default' ? null : setting.mode === 'disabled' ? 0 : seconds;
	const key = setting.key;
	// A numeric input may echo a value supplied by another device.
	if (!pendingApprovals.has(key) && value === $i[key]) return;
	const version = (approvalVersions.get(key) ?? 0) + 1;
	approvalVersions.set(key, version);
	pendingApprovals.add(key);
	approvalQueue = approvalQueue.then(async () => {
		if (approvalVersions.get(key) !== version || !checkSession()) return;
		await os.apiWithDialog('i/update', { [key]: value });
		if (!checkSession()) return;
		updateCurrentAccount({ [key]: value });
	}).catch(err => {
		if (approvalVersions.get(key) !== version || followApprovalSaveTimers.has(key)) return;
		applyApproval(setting);
		recheckPrivacy(err);
	}).finally(() => {
		if (approvalVersions.get(key) === version) pendingApprovals.delete(key);
	});
}

const noCrawle = ref($i.noCrawle);
const allowSearch = computed({
	get: () => !noCrawle.value,
	set: value => { noCrawle.value = !value; },
});
const preventAiLearning = ref($i.preventAiLearning);
const isExplorable = ref($i.isExplorable);
const requireSigninToViewContents = ref($i.requireSigninToViewContents ?? false);
const hideOnlineStatus = ref($i.hideOnlineStatus);
const publicReactions = ref($i.publicReactions);
const followingVisibility = ref($i.followingVisibility);
const followersVisibility = ref($i.followersVisibility);
const visibilityOptions = [
	{ label: i18n.ts.public, value: 'public' },
	{ label: i18n.ts._communityRelations.onlyFans, value: 'followers' },
	{ label: i18n.ts._communityAccount.onlyMe, value: 'private' },
];
const {
	model: chatScope,
	def: chatScopeDef,
} = useMkSelect({
	items: [
		{ label: i18n.ts._chat._chatAllowedUsers.everyone, value: 'everyone' },
		{ label: i18n.ts._communityAccount.followersOnly, value: 'followers' },
		{ label: labels.following, value: 'following' },
		{ label: i18n.ts._chat._chatAllowedUsers.mutual, value: 'mutual' },
		{ label: i18n.ts._chat._chatAllowedUsers.none, value: 'none' },
	],
	initialValue: $i.chatScope,
});

const historyPresets = [
	{ label: i18n.ts.oneHour, value: -3600 },
	{ label: i18n.ts.oneDay, value: -86400 },
	{ label: i18n.ts.threeDays, value: -259200 },
	{ label: i18n.ts.oneWeek, value: -604800 },
	{ label: i18n.ts.oneMonth, value: -2592000 },
	{ label: i18n.ts.threeMonths, value: -7776000 },
	{ label: i18n.ts.oneYear, value: -31104000 },
];

const historyModes = [
	{ label: i18n.ts.off, value: 'off' },
	{ label: i18n.ts._accountSettings.notesHavePassedSpecifiedPeriod, value: 'relative' },
	{ label: i18n.ts._accountSettings.notesOlderThanSpecifiedDateAndTime, value: 'date' },
];
const historyPeriods = [...historyPresets, { label: i18n.ts.custom, value: 'custom' }];

type HistoryKey = 'makeNotesFollowersOnlyBefore' | 'makeNotesHiddenBefore';
const monthSeconds = 30 * 86400;

function historyDraft(value: number | null) {
	const relative = value != null && value <= 0;
	const custom = relative && !historyPresets.some(preset => preset.value === value);
	return {
		mode: value == null ? 'off' : relative ? 'relative' : 'date',
		date: value != null && value > 0 ? formatDateTimeString(new Date(value * 1000), 'yyyy-MM-dd') : '',
		period: custom ? 'custom' : relative ? value : -604800,
		months: custom ? -value / monthSeconds : '',
	};
}

function historyRule(key: HistoryKey, description: string) {
	const saved = $i[key] ?? null;
	return reactive({ key, id: useId(), label: i18n.ts._accountSettings[key], description, saved, draft: historyDraft(saved), busy: false });
}

type HistoryRule = ReturnType<typeof historyRule>;
const historyRules = [
	historyRule('makeNotesFollowersOnlyBefore', i18n.ts._accountSettings.makeNotesFollowersOnlyBeforeDescription),
	historyRule('makeNotesHiddenBefore', i18n.ts._accountSettings.makeNotesHiddenBeforeDescription),
];

function historyChanged({ saved, draft }: HistoryRule) {
	const original = historyDraft(saved);
	if (draft.mode !== original.mode) return true;
	if (draft.mode === 'date') return draft.date !== original.date;
	return draft.mode === 'relative' && (draft.period !== original.period || (draft.period === 'custom' && draft.months !== original.months));
}

// Only an explicit "off" may send null. The API stores signed 32-bit seconds,
// where zero and negative values are elapsed time, not calendar dates.
function historyValue({ draft }: HistoryRule): number | null | undefined {
	if (draft.mode === 'off') return null;
	if (draft.mode === 'date') {
		const date = new Date(draft.date + 'T00:00:00');
		if (!Number.isFinite(date.getTime()) || draft.date < '1970-01-02' || draft.date > '2038-01-18' ||
			formatDateTimeString(date, 'yyyy-MM-dd') !== draft.date) return undefined;
		return date.getTime() / 1000;
	}
	if (draft.period !== 'custom') return historyPresets.find(preset => preset.value === draft.period)?.value;
	const months = Number(draft.months);
	return Number.isInteger(months) && months >= 1 && months <= 828 ? -months * monthSeconds : undefined;
}

function historyError(rule: HistoryRule) {
	if (($i[rule.key] ?? null) !== rule.saved) return accountLabels.historyConflict;
	if (rule.draft.mode === 'date' && !rule.draft.date) return accountLabels.historyDateRequired;
	if (historyValue(rule) === undefined) return rule.draft.mode === 'date' ? accountLabels.historyDateError : accountLabels.historyMonthsError;
	return '';
}

function resetHistory(rule: HistoryRule) {
	rule.saved = $i[rule.key] ?? null;
	rule.draft = historyDraft(rule.saved);
}

for (const rule of historyRules) {
	watch([() => $i[rule.key] ?? null, () => historyChanged(rule), () => historyValue(rule)], ([latest, changed, draft]) => {
		// Another device (or our own account stream) may have saved this exact draft.
		if (latest !== rule.saved && (!changed || draft === latest)) resetHistory(rule);
	});
}

function recheckPrivacy(error: unknown) {
	// A lost response can follow a committed change. Reconcile from the account
	// without replaying the write or clearing a different local draft.
	const code = (error as { code?: unknown } | null)?.code;
	if (!offline.value && (typeof code !== 'string' || code === 'PRIVACY_CHANGED' || code === 'INTERNAL_ERROR')) {
		void refreshCurrentAccount(true);
	}
}

async function saveHistory(rule: HistoryRule) {
	const value = historyValue(rule);
	if (rule.busy || offline.value || !historyChanged(rule) || value === undefined || historyError(rule) || !checkSession()) return;
	rule.busy = true;
	try {
		const patch = { [rule.key]: value };
		const expected = rule.saved;
		await os.apiWithDialog('i/update', { ...patch, expectedPrivacy: { [rule.key]: expected } });
		if (!checkSession()) return;
		if (($i[rule.key] ?? null) !== value && (rule.saved !== expected || ($i[rule.key] ?? null) !== expected)) {
			void refreshCurrentAccount(true);
			return;
		}
		updateCurrentAccount(patch);
		resetHistory(rule);
	} catch (err) {
		recheckPrivacy(err);
		// The dialog shows the error. Keep the draft for retry.
	} finally {
		rule.busy = false;
	}
}

async function update_requireSigninToViewContents(value: boolean) {
	if (value === true && instance.federation !== 'none') {
		const { canceled } = await os.confirm({
			type: 'warning',
			text: i18n.ts.acknowledgeNotesAndEnable,
		});
		if (canceled) return;
	}

	requireSigninToViewContents.value = value;
	save();
}

const offline = useComposerOffline();
const busy = ref(false);

const main = reactive({
	hideOnlineStatus, publicReactions, isLocked, autoAcceptFollowed,
	isExplorable, followingVisibility, followersVisibility, chatScope,
});
const savedMain = reactive({ ...main });
const mainKeys = Object.keys(main) as (keyof typeof main)[];
const mainChanges = computed(() => {
	const changes = changedSettings(savedMain, main);
	if ($i.policies.chatAvailability === 'unavailable') delete changes.chatScope;
	return changes;
});

// Preserve the original value until the local edit is resolved. Rebasing it
// here would let a disconnected form silently overwrite a newer restriction.
const conflicts = computed(() => mainKeys.filter(key => key in mainChanges.value && $i[key] !== savedMain[key] && $i[key] !== main[key]));

// Only multi-choice fields can have three distinct values. Show what the
// user would adopt before asking them to discard the conflicting choice.
const conflictDetails = computed(() => conflicts.value.flatMap(key => {
	if (key === 'chatScope') {
		const choice = chatScopeDef.find(item => item.value === $i.chatScope);
		return choice ? [accountLabels.chat + ' · ' + choice.label] : [];
	}
	if (key === 'followingVisibility' || key === 'followersVisibility') {
		const label = key === 'followingVisibility' ? accountLabels.following : i18n.ts.followersVisibility;
		const choice = visibilityOptions.find(item => item.value === $i[key]);
		return choice ? [label + ' · ' + choice.label] : [];
	}
	return [];
}));

function useLatest() {
	for (const key of conflicts.value) {
		Object.assign(main, { [key]: $i[key] });
		Object.assign(savedMain, { [key]: $i[key] });
	}
}

for (const key of mainKeys) {
	watch([() => $i[key], () => main[key]], ([value, draft]) => {
		if (draft !== savedMain[key] && draft !== value) return;
		Object.assign(main, { [key]: value });
		Object.assign(savedMain, { [key]: value });
	});
}

async function saveMain() {
	if (offline.value || busy.value || conflicts.value.length) return;
	const changes = mainChanges.value;
	if (!Object.keys(changes).length) return;
	const expectedPrivacy: Partial<typeof main> = {};
	for (const key of mainKeys) {
		if (key in changes) Object.assign(expectedPrivacy, { [key]: savedMain[key] });
	}
	busy.value = true;
	try {
		if (changes.isLocked === false) {
			const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts._communityAccount.unlock });
			if (canceled) return;
		}
		if (offline.value || conflicts.value.length || !checkSession()) return;
		// The form may have synced while the unlock confirmation was open.
		if (mainKeys.some(key => changes[key] !== mainChanges.value[key] || (key in changes && expectedPrivacy[key] !== savedMain[key]))) return;
		await os.apiWithDialog('i/update', { ...changes, expectedPrivacy });
		if (!checkSession()) return;
		// A newer account event may arrive before the HTTP acknowledgement.
		const accepted: Partial<typeof main> = {};
		let outdated = false;
		for (const key of mainKeys) {
			if (!(key in changes) || $i[key] === changes[key]) continue;
			if ($i[key] !== expectedPrivacy[key] || savedMain[key] !== expectedPrivacy[key] || main[key] !== changes[key]) {
				outdated = true;
				continue;
			}
			Object.assign(accepted, { [key]: changes[key] });
		}
		if (Object.keys(accepted).length) {
			Object.assign(savedMain, accepted);
			updateCurrentAccount(accepted);
		}
		if (outdated) void refreshCurrentAccount(true);
		invalidateRelationships();
	} catch (err) {
		recheckPrivacy(err);
		// apiWithDialog reports the error. Keep unsaved changes available for retry.
	} finally {
		busy.value = false;
	}
}

const advanced = reactive({
	noCrawle, preventAiLearning, requireSigninToViewContents,
});
const savedAdvanced = { ...advanced };
let pendingAdvanced: Partial<typeof advanced> = {};
let saving = false;

for (const key of Object.keys(advanced) as (keyof typeof advanced)[]) {
	watch(() => $i[key], value => {
		if (key in pendingAdvanced) return;
		if (advanced[key] === savedAdvanced[key]) {
			Object.assign(advanced, { [key]: value });
		}
		Object.assign(savedAdvanced, { [key]: value });
	});
}

async function save() {
	if (saving) return;
	saving = true;
	try {
		// Serialize edits made while an earlier change is still in flight.
		while (true) {
			const next = { ...advanced };
			const changes = changedSettings(savedAdvanced, next);
			if (!Object.keys(changes).length) break;
			if (!checkSession()) {
				Object.assign(advanced, savedAdvanced);
				return;
			}
			pendingAdvanced = changes;
			await misskeyApi('i/update', changes);
			if (!checkSession()) return;
			Object.assign(savedAdvanced, changes);
			updateCurrentAccount(changes);
		}
	} catch (err) {
		// The account stream can acknowledge a write while the HTTP response is pending.
		for (const key of Object.keys(pendingAdvanced) as (keyof typeof advanced)[]) {
			savedAdvanced[key] = $i[key] ?? false;
		}
		Object.assign(advanced, savedAdvanced);
		recheckPrivacy(err);
		void os.alert({ type: 'error', title: i18n.ts.error, text: offline.value ? i18n.ts._communityRecovery.offline : i18n.ts._communityRecovery.saveUnconfirmed });
	} finally {
		pendingAdvanced = {};
		saving = false;
	}
}

definePage(() => ({
	title: i18n.ts._communityAccount.privacyTitle,
	icon: 'ti ti-lock-access',
}));
</script>

<style lang="scss" module>
.conflict {
	display: flex;
	flex-wrap: wrap;
	gap: 0 12px;
	align-items: center;
	padding: 10px 16px;
	background: var(--MI_THEME-accentedBg);
	border-radius: var(--MI-radius);
	line-height: 1.6;

	> span { flex: 1 1 220px; }
	strong { display: block; }
	> button { min-height: 44px; margin-inline-start: auto; }
}

.historyActions {
	display: flex;
	flex-wrap: wrap;
	gap: 12px;

	> button {
		min-height: 44px;
		padding-inline: 20px;
		border-radius: 99px;
		font-weight: 600;
		&:disabled { opacity: .5; }
	}
}
</style>
