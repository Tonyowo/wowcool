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
			<SearchMarker :keywords="['chat', 'messaging', i18n.ts._chat.chatAllowedUsers]">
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
				<button type="submit" class="_buttonPrimary" :class="ui.save" :disabled="offline || busy">{{ i18n.ts._communityAccount.save }}</button>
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
							i18n.ts._followApproval.local,
							i18n.ts._followApproval.localDescription,
							i18n.ts._followApproval.remote,
							i18n.ts._followApproval.remoteDescription,
						]"
					>
						<FormSlot>
							<template #label><SearchLabel>{{ i18n.ts._followApproval.title }}</SearchLabel></template>
							<div class="_gaps_m">
								<div><SearchText>{{ i18n.ts._followApproval.description }}</SearchText></div>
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
							<template #caption><SearchText>{{ i18n.ts.preventAiLearningDescription }}</SearchText></template>
						</MkSwitch>
					</SearchMarker>

					<SearchMarker :keywords="['lockdown']">
						<FormSection>
							<template #label><SearchLabel>{{ i18n.ts.lockdown }}</SearchLabel></template>

							<div class="_gaps_m">
								<SearchMarker :keywords="['login', 'signin']">
									<MkSwitch :modelValue="requireSigninToViewContents" @update:modelValue="update_requireSigninToViewContents">
										<template #label><SearchLabel>{{ i18n.ts._accountSettings.requireSigninToViewContents }}</SearchLabel></template>
										<template #caption>
											<div>{{ i18n.ts._accountSettings.requireSigninToViewContentsDescription1 }}</div>
											<div><i class="ti ti-alert-triangle" style="color: var(--MI_THEME-warn);"></i> {{ i18n.ts._accountSettings.requireSigninToViewContentsDescription2 }}</div>
										</template>
									</MkSwitch>
								</SearchMarker>

								<SearchMarker :keywords="['follower']">
									<FormSlot>
										<template #label><SearchLabel>{{ i18n.ts._accountSettings.makeNotesFollowersOnlyBefore }}</SearchLabel></template>

										<div class="_gaps_s">
											<MkSelect
												v-model="makeNotesFollowersOnlyBefore_type"
												:items="[
													{ label: i18n.ts.none, value: null },
													{ label: i18n.ts._accountSettings.notesHavePassedSpecifiedPeriod, value: 'relative' },
													{ label: i18n.ts._accountSettings.notesOlderThanSpecifiedDateAndTime, value: 'absolute' },
												]"
											>
											</MkSelect>

											<MkSelect
												v-if="makeNotesFollowersOnlyBefore_type === 'relative'"
												v-model="makeNotesFollowersOnlyBefore_selection"
												:items="[
													...makeNotesFollowersOnlyBefore_presets,
													{ label: i18n.ts.custom, value: 'custom' },
												]"
											>
											</MkSelect>

											<MkInput
												v-if="makeNotesFollowersOnlyBefore_type === 'relative' && makeNotesFollowersOnlyBefore_isCustomMode"
												v-model="makeNotesFollowersOnlyBefore_customMonths"
												type="number"
												:min="1"
											>
												<template #suffix>{{ i18n.ts._time.month }}</template>
											</MkInput>

											<MkInput
												v-if="makeNotesFollowersOnlyBefore_type === 'absolute' && makeNotesFollowersOnlyBefore != null"
												:modelValue="formatDateTimeString(new Date(makeNotesFollowersOnlyBefore * 1000), 'yyyy-MM-dd')"
												type="date"
												:manualSave="true"
												@update:modelValue="makeNotesFollowersOnlyBefore = Math.floor(new Date($event).getTime() / 1000)"
											>
											</MkInput>
										</div>

										<template #caption>
											<div><SearchText>{{ i18n.ts._accountSettings.makeNotesFollowersOnlyBeforeDescription }}</SearchText></div>
										</template>
									</FormSlot>
								</SearchMarker>

								<SearchMarker :keywords="['hidden']">
									<FormSlot>
										<template #label><SearchLabel>{{ i18n.ts._accountSettings.makeNotesHiddenBefore }}</SearchLabel></template>

										<div class="_gaps_s">
											<MkSelect
												v-model="makeNotesHiddenBefore_type"
												:items="[
													{ label: i18n.ts.none, value: null },
													{ label: i18n.ts._accountSettings.notesHavePassedSpecifiedPeriod, value: 'relative' },
													{ label: i18n.ts._accountSettings.notesOlderThanSpecifiedDateAndTime, value: 'absolute' },
												]"
											>
											</MkSelect>

											<MkSelect
												v-if="makeNotesHiddenBefore_type === 'relative'"
												v-model="makeNotesHiddenBefore_selection"
												:items="[
													...makeNotesHiddenBefore_presets,
													{ label: i18n.ts.custom, value: 'custom' },
												]"
											>
											</MkSelect>

											<MkInput
												v-if="makeNotesHiddenBefore_type === 'relative' && makeNotesHiddenBefore_isCustomMode"
												v-model="makeNotesHiddenBefore_customMonths"
												type="number"
												:min="1"
											>
												<template #suffix>{{ i18n.ts._time.month }}</template>
											</MkInput>

											<MkInput
												v-if="makeNotesHiddenBefore_type === 'absolute' && makeNotesHiddenBefore != null"
												:modelValue="formatDateTimeString(new Date(makeNotesHiddenBefore * 1000), 'yyyy-MM-dd')"
												type="date"
												:manualSave="true"
												@update:modelValue="makeNotesHiddenBefore = Math.floor(new Date($event).getTime() / 1000)"
											>
											</MkInput>
										</div>

										<template #caption>
											<div><SearchText>{{ i18n.ts._accountSettings.makeNotesHiddenBeforeDescription }}</SearchText></div>
										</template>
									</FormSlot>
								</SearchMarker>

								<MkInfo warn>{{ i18n.ts._accountSettings.mayNotEffectSomeSituations }}</MkInfo>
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
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue';
import AccountPanel from './account-panel.vue';
import ui from './account.module.scss';
import { useRevealSearch } from './reveal-search.js';
import type { MkSelectItem } from '@/components/MkSelect.vue';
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
import { updateCurrentAccount } from '@/accounts.js';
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
		label: i18n.ts._followApproval.local,
		caption: i18n.ts._followApproval.localDescription,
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
	{ label: i18n.ts._followApproval.useDefault, value: 'default' },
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
	}).catch(() => {
		if (approvalVersions.get(key) !== version || followApprovalSaveTimers.has(key)) return;
		applyApproval(setting);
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
const makeNotesFollowersOnlyBefore = ref($i.makeNotesFollowersOnlyBefore ?? null);
const makeNotesHiddenBefore = ref($i.makeNotesHiddenBefore ?? null);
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

const makeNotesFollowersOnlyBefore_type = computed({
	get: () => {
		if (makeNotesFollowersOnlyBefore.value == null) {
			return null;
		} else if (makeNotesFollowersOnlyBefore.value >= 0) {
			return 'absolute';
		} else {
			return 'relative';
		}
	},
	set(value) {
		if (value === 'relative') {
			makeNotesFollowersOnlyBefore.value = -604800;
		} else if (value === 'absolute') {
			makeNotesFollowersOnlyBefore.value = Math.floor(Date.now() / 1000);
		} else {
			makeNotesFollowersOnlyBefore.value = null;
		}
	},
});

const makeNotesFollowersOnlyBefore_presets = [
	{ label: i18n.ts.oneHour, value: -3600 },
	{ label: i18n.ts.oneDay, value: -86400 },
	{ label: i18n.ts.threeDays, value: -259200 },
	{ label: i18n.ts.oneWeek, value: -604800 },
	{ label: i18n.ts.oneMonth, value: -2592000 },
	{ label: i18n.ts.threeMonths, value: -7776000 },
	{ label: i18n.ts.oneYear, value: -31104000 },
] satisfies MkSelectItem[];

function isCustomPeriod(seconds: number | null, presets: { value: number }[]) {
	return seconds != null && seconds < 0 && !presets.some(preset => preset.value === seconds);
}

const makeNotesFollowersOnlyBefore_isCustomMode = ref(isCustomPeriod(makeNotesFollowersOnlyBefore.value, makeNotesFollowersOnlyBefore_presets));

const makeNotesFollowersOnlyBefore_selection = computed({
	get: () => makeNotesFollowersOnlyBefore_isCustomMode.value ? 'custom' : makeNotesFollowersOnlyBefore.value,
	set(value) {
		makeNotesFollowersOnlyBefore_isCustomMode.value = value === 'custom';
		if (value !== 'custom') makeNotesFollowersOnlyBefore.value = value;
	},
});

const makeNotesFollowersOnlyBefore_customMonths = computed({
	get: () => makeNotesFollowersOnlyBefore.value ? Math.abs(makeNotesFollowersOnlyBefore.value) / (30 * 24 * 60 * 60) : null,
	set(value) {
		if (value != null && value > 0) makeNotesFollowersOnlyBefore.value = -Math.abs(Math.floor(Number(value))) * 30 * 24 * 60 * 60;
	},
});

const makeNotesHiddenBefore_type = computed({
	get: () => {
		if (makeNotesHiddenBefore.value == null) {
			return null;
		} else if (makeNotesHiddenBefore.value >= 0) {
			return 'absolute';
		} else {
			return 'relative';
		}
	},
	set(value) {
		if (value === 'relative') {
			makeNotesHiddenBefore.value = -604800;
		} else if (value === 'absolute') {
			makeNotesHiddenBefore.value = Math.floor(Date.now() / 1000);
		} else {
			makeNotesHiddenBefore.value = null;
		}
	},
});

const makeNotesHiddenBefore_presets = [
	{ label: i18n.ts.oneHour, value: -3600 },
	{ label: i18n.ts.oneDay, value: -86400 },
	{ label: i18n.ts.threeDays, value: -259200 },
	{ label: i18n.ts.oneWeek, value: -604800 },
	{ label: i18n.ts.oneMonth, value: -2592000 },
	{ label: i18n.ts.threeMonths, value: -7776000 },
	{ label: i18n.ts.oneYear, value: -31104000 },
] satisfies MkSelectItem[];

const makeNotesHiddenBefore_isCustomMode = ref(isCustomPeriod(makeNotesHiddenBefore.value, makeNotesHiddenBefore_presets));

const makeNotesHiddenBefore_selection = computed({
	get: () => makeNotesHiddenBefore_isCustomMode.value ? 'custom' : makeNotesHiddenBefore.value,
	set(value) {
		makeNotesHiddenBefore_isCustomMode.value = value === 'custom';
		if (value !== 'custom') makeNotesHiddenBefore.value = value;
	},
});

const makeNotesHiddenBefore_customMonths = computed({
	get: () => makeNotesHiddenBefore.value ? Math.abs(makeNotesHiddenBefore.value) / (30 * 24 * 60 * 60) : null,
	set(value) {
		if (value != null && value > 0) makeNotesHiddenBefore.value = -Math.abs(Math.floor(Number(value))) * 30 * 24 * 60 * 60;
	},
});

watch([makeNotesFollowersOnlyBefore, makeNotesHiddenBefore], () => {
	save();
});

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
const mainChanges = computed(() => {
	const changes = changedSettings(savedMain, main);
	if ($i.policies.chatAvailability === 'unavailable') delete changes.chatScope;
	return changes;
});

// Another session can update the same account while this form is open.
for (const key of Object.keys(main) as (keyof typeof main)[]) {
	watch(() => $i[key], value => {
		if (main[key] === savedMain[key]) Object.assign(main, { [key]: value });
		Object.assign(savedMain, { [key]: value });
	});
}

async function saveMain() {
	if (offline.value || busy.value) return;
	const changes = mainChanges.value;
	if (!Object.keys(changes).length) return;
	busy.value = true;
	try {
		if (changes.isLocked === false) {
			const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts._communityAccount.unlock });
			if (canceled) return;
		}
		if (offline.value || !checkSession()) return;
		await os.apiWithDialog('i/update', changes);
		if (!checkSession()) return;
		Object.assign(savedMain, changes);
		updateCurrentAccount(changes);
		invalidateRelationships();
	} catch {
		// apiWithDialog reports the error. Keep unsaved changes available for retry.
	} finally {
		busy.value = false;
	}
}

const advanced = reactive({
	noCrawle, preventAiLearning, requireSigninToViewContents,
	makeNotesFollowersOnlyBefore, makeNotesHiddenBefore,
});
const savedAdvanced = { ...advanced };
let pendingAdvanced: Partial<typeof advanced> = {};
let saving = false;

for (const key of Object.keys(advanced) as (keyof typeof advanced)[]) {
	watch(() => $i[key], value => {
		if (key in pendingAdvanced) return;
		if (advanced[key] === savedAdvanced[key]) {
			Object.assign(advanced, { [key]: value });
			if (key === 'makeNotesFollowersOnlyBefore') {
				makeNotesFollowersOnlyBefore_isCustomMode.value = isCustomPeriod(makeNotesFollowersOnlyBefore.value, makeNotesFollowersOnlyBefore_presets);
			} else if (key === 'makeNotesHiddenBefore') {
				makeNotesHiddenBefore_isCustomMode.value = isCustomPeriod(makeNotesHiddenBefore.value, makeNotesHiddenBefore_presets);
			}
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
	} catch {
		Object.assign(advanced, savedAdvanced);
		void os.alert({ type: 'error', title: i18n.ts.error, text: i18n.ts.tryAgain });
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
