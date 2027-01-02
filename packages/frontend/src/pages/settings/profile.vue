<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/profile" :label="i18n.ts.profile" :keywords="['profile']" icon="ti ti-user-edit">
	<div class="_gaps_m">
		<div class="_panel" :class="[ui.organized, $style.editor]">
			<div :class="$style.appearance">
				<div :class="[card.cover, { [card.emptyCover]: !$i.bannerUrl }]" :style="$i.bannerUrl ? { backgroundImage: 'url(' + JSON.stringify($i.bannerUrl) + ')' } : undefined"></div>
				<div :class="$style.avatarContainer">
					<SearchMarker :keywords="['avatar', 'icon', 'change']">
						<button class="_button" :class="$style.changeAvatar" :aria-label="i18n.ts._profile.changeAvatar" :title="i18n.ts._profile.changeAvatar" @click="changeAvatar">
							<MkAvatar :class="$style.avatar" :user="$i" :link="false" forceShowDecoration/>
							<i class="ti ti-camera" aria-hidden="true"></i>
							<span hidden><SearchLabel>{{ i18n.ts._profile.changeAvatar }}</SearchLabel></span>
						</button>
					</SearchMarker>
					<div :class="$style.tools">
						<MkA to="/settings/avatar-decoration"><i class="ti ti-photo-edit" aria-hidden="true"></i> {{ i18n.ts._communityPreferences.decorate }}</MkA>
						<SearchMarker :keywords="['banner', 'change']">
							<button class="_button" @click="changeBanner"><i class="ti ti-wallpaper" aria-hidden="true"></i> <SearchLabel>{{ i18n.ts._communityProfile.cover }}</SearchLabel></button>
						</SearchMarker>
					</div>
				</div>
			</div>
			<SearchMarker markerId="nickname" data-in-app-search-marker-id="nickname" :keywords="['name']">
				<MkInput v-model="basic.name" :ariaLabel="i18n.ts._profile.name" :disabled="saving" :mfmAutocomplete="['emoji']">
					<template #label><SearchLabel>{{ i18n.ts._profile.name }}</SearchLabel></template>
				</MkInput>
			</SearchMarker>
			<SearchMarker :keywords="['description', 'bio']">
				<MkTextarea v-model="basic.description" :placeholder="labels.bioExample" :ariaLabel="i18n.ts._profile.description" :disabled="saving" mfmAutocomplete :mfmPreview="!!basic.description?.trim()">
					<template #label><SearchLabel>{{ i18n.ts._profile.description }}</SearchLabel></template>
					<template #caption>{{ labels.bioHint }}</template>
				</MkTextarea>
			</SearchMarker>
			<div :class="$style.publicDetails">
				<details v-reveal-search :class="[ui.details, $style.optional]" :open="initialDetails">
					<summary>
						<span>{{ labels.location }} · {{ i18n.ts.birthday }} <small>{{ i18n.ts._communityRelations.publicDetails }}</small></span>
						<small v-if="'location' in changes || 'birthday' in changes" :class="$style.pending">{{ i18n.ts.modified }}</small>
					</summary>
					<p :class="ui.hint">{{ labels.publicHint }}</p>
					<div :class="$style.details">
						<SearchMarker :keywords="['location', 'locale']">
							<MkInput v-model="basic.location" :ariaLabel="labels.location" :disabled="saving">
								<template #label><SearchLabel>{{ i18n.ts._communityProfile.location }}</SearchLabel></template>
							</MkInput>
						</SearchMarker>
						<SearchMarker :keywords="['birthday', 'birthdate', 'age']">
							<MkInput v-model="basic.birthday" :ariaLabel="i18n.ts.birthday" :disabled="saving" type="date">
								<template #label><SearchLabel>{{ i18n.ts.birthday }}</SearchLabel></template>
							</MkInput>
						</SearchMarker>
					</div>
				</details>
				<details v-reveal-search :class="[ui.details, $style.optional]" :open="restoredFields != null">
					<summary>
						<span>{{ labels.fieldsTitle }} <small>{{ filledFields.length }} / 16</small></span>
						<small v-if="incompleteFields || fieldsChanged" :class="$style.pending">{{ incompleteFields ? i18n.ts._profile.completeField : i18n.ts.modified }}</small>
					</summary>
					<SearchMarker :keywords="['metadata', 'fields']">
						<span hidden><SearchLabel>{{ i18n.ts._communityProfile.fieldsTitle }}</SearchLabel><SearchText>{{ i18n.ts._profile.metadataEdit }}</SearchText></span>
						<div :class="$style.metadataRoot" class="_gaps_s" :inert="saving">
							<p :class="ui.hint">{{ labels.fieldsHint }}</p>

							<MkDraggable
								v-model="fields"
								direction="vertical"
								withGaps
								manualDragStart
							>
								<template #default="{ item, index, dragStart }">
									<div v-panel :class="$style.fieldDragItem">
										<button v-if="fields.length > 1" class="_button" :class="$style.dragItemHandle" :aria-label="i18n.ts.rearrange + ' ' + item.name" :draggable="true" @click="moveField($event, item.id)" @dragstart.stop="dragStart"><i class="ti ti-grip-vertical" aria-hidden="true"></i></button>
										<div :class="$style.dragItemForm">
											<FormSplit :minWidth="200">
												<MkInput v-model="item.name" small :ariaLabel="i18n.ts._profile.metadataLabel + ' ' + (index + 1)" :placeholder="i18n.ts._profile.metadataLabel">
												</MkInput>
												<MkInput v-model="item.value" small :ariaLabel="i18n.ts._profile.metadataContent + ' ' + (index + 1)" :placeholder="i18n.ts._profile.metadataContent">
												</MkInput>
											</FormSplit>
											<div v-if="incomplete(item)" role="status" :class="$style.incomplete">{{ i18n.ts._profile.completeField }}</div>
										</div>
										<button :disabled="fields.length === 1 && !item.name && !item.value" class="_button" :class="$style.dragItemRemove" :aria-label="i18n.ts.delete + ' ' + item.name" @click="deleteField(item.id)"><i class="ti ti-trash" aria-hidden="true"></i></button>
									</div>
								</template>
							</MkDraggable>
						</div>
						<div class="_buttons" :class="$style.addRow">
							<MkButton :disabled="saving || fields.length >= 16" @click="addField"><i class="ti ti-plus" aria-hidden="true"></i> {{ i18n.ts.add }}</MkButton>
						</div>
					</SearchMarker>
				</details>
			</div>
			<AccountConflict v-if="conflictLabels.length" :fields="conflictLabels" @latest="resolveProfile(false)" @keep="resolveProfile(true)"/>
			<div v-else :class="$style.editorActions">
				<span v-if="offline && profileChanged" role="status"><i class="ti ti-wifi-off" aria-hidden="true"></i> {{ i18n.ts._communityRecovery.offline }}</span>
				<span v-else role="status">{{ saved && !profileChanged ? i18n.ts.saved : '' }}</span>
				<button class="_buttonPrimary" :class="$style.save" :disabled="offline || saving || incompleteFields || !profileChanged" @click="saveProfile">{{ i18n.ts.save }}</button>
			</div>
		</div>

		<div class="_panel" :class="[ui.organized, $style.extras]">
			<details v-reveal-search :class="ui.details" :open="restoredMessage">
				<summary>{{ i18n.ts._communityPreferences.aboutMe }}</summary>
				<div class="_gaps_m">
					<SearchMarker :keywords="['language', 'locale']">
						<MkSelect v-model="profile.lang" :items="languages" @update:modelValue="saveOption('lang')">
							<template #label><SearchLabel>{{ i18n.ts._communityPreferences.aboutLang }}</SearchLabel></template>
						</MkSelect>
					</SearchMarker>

					<SearchMarker :keywords="['follow', 'message']">
						<MkInput v-model="welcomeMessage" :maxLength="200" :disabled="savingMessage" :mfmPreview="false">
							<template #label><SearchLabel>{{ i18n.ts._profile.followedMessage }}</SearchLabel></template>
							<template #caption>
								<div><SearchText>{{ i18n.ts._profile.followedMessageDescription }}</SearchText></div>
								<div>{{ i18n.ts._profile.followedMessageDescriptionForLockedAccount }}</div>
							</template>
						</MkInput>
						<AccountConflict v-if="messageConflict" :fields="[i18n.ts._profile.followedMessage]" @latest="resolveMessage(false)" @keep="resolveMessage(true)"/>
						<div v-else-if="messageChanged" class="_buttons">
							<span v-if="offline" role="status">{{ i18n.ts._communityRecovery.offline }}</span>
							<MkButton primary :disabled="offline || savingMessage" @click="saveMessage"><i class="ti ti-check" aria-hidden="true"></i> {{ i18n.ts.save }}</MkButton>
						</div>
					</SearchMarker>

					<SearchMarker :keywords="['reaction']">
						<MkSelect
							v-model="reactionAcceptance"
							:items="[
								{ label: i18n.ts.all, value: null },
								...(instance.federation === 'none' ? [] : [{ label: i18n.ts.likeOnlyForRemote, value: 'likeOnlyForRemote' as const }]),
								{ label: i18n.ts.nonSensitiveOnly, value: 'nonSensitiveOnly' },
								...(instance.federation === 'none' ? [] : [{ label: i18n.ts.nonSensitiveOnlyForLocalLikeOnlyForRemote, value: 'nonSensitiveOnlyForLocalLikeOnlyForRemote' as const }]),
								{ label: i18n.ts.likeOnly, value: 'likeOnly' },
							]"
						>
							<template #label><SearchLabel>{{ i18n.ts._communityPreferences.aboutReactions }}</SearchLabel></template>
						</MkSelect>
					</SearchMarker>

					<SearchMarker :keywords="['cat']">
						<MkSwitch v-model="profile.isCat" @update:modelValue="saveOption('isCat')">
							<template #label><SearchLabel>{{ i18n.ts.flagAsCat }}</SearchLabel></template>
							<template #caption>{{ i18n.ts.flagAsCatDescription }}</template>
						</MkSwitch>
					</SearchMarker>

					<SearchMarker :keywords="['bot']">
						<MkSwitch v-model="profile.isBot" @update:modelValue="saveOption('isBot')">
							<template #label><SearchLabel>{{ i18n.ts.flagAsBot }}</SearchLabel></template>
							<template #caption>{{ i18n.ts.flagAsBotDescription }}</template>
						</MkSwitch>
					</SearchMarker>
				</div>
			</details>
		</div>
	</div>
</SearchMarker>
</template>

<script lang="ts">
type ProfileFields = Record<'name' | 'description' | 'location' | 'birthday', string | null>;

// Never persist unpublished profile information to disk or share it between accounts.
type Draft<T> = { values: T; base: T };
const drafts = new WeakMap<object, Draft<Partial<ProfileFields>>>();
type PublicField = { name: string; value: string };
const messageDrafts = new WeakMap<object, Draft<string>>();
const fieldDrafts = new WeakMap<object, Draft<PublicField[]>>();
</script>

<script lang="ts" setup>
import { computed, onUnmounted, reactive, ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import AccountConflict from './account-conflict.vue';
import ui from './account.module.scss';
import card from '../profile-card.module.scss';
import { useRevealSearch } from './reveal-search.js';
import { settingsSession } from './session.js';
import MkButton from '@/components/MkButton.vue';
import MkInput from '@/components/MkInput.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkSelect from '@/components/MkSelect.vue';
import FormSplit from '@/components/form/split.vue';
import MkDraggable from '@/components/MkDraggable.vue';
import { chooseDriveFile } from '@/utility/drive.js';
import * as os from '@/os.js';
import { useComposerOffline } from '@/composables/use-composer-offline.js';
import { i18n } from '@/i18n.js';
import { ensureSignin } from '@/i.js';
import { langmap } from '@/utility/langmap.js';
import { definePage } from '@/page.js';
import { claimAchievement } from '@/utility/achievements.js';
import { instance } from '@/instance.js';
import { localReactionAcceptance } from '@/utility/post-audience.js';
import { store } from '@/store.js';
import MkTextarea from '@/components/MkTextarea.vue';
import { genId } from '@/utility/id.js';
import { refreshCurrentAccount, updateCurrentAccount } from '@/accounts.js';

const vRevealSearch = useRevealSearch();
const $i = ensureSignin();
const checkSession = settingsSession($i);

const savedAcceptance = store.model('reactionAcceptance');
const reactionAcceptance = computed({
	get: () => localReactionAcceptance(savedAcceptance.value, instance.federation === 'none'),
	set: value => { savedAcceptance.value = value; },
});

function assertVaildLang(lang: string | null): lang is keyof typeof langmap {
	return lang != null && lang in langmap;
}

const labels = i18n.ts._communityProfile;
const saving = ref(false);
const offline = useComposerOffline();
const saved = ref(false);
const original = reactive<ProfileFields>({
	name: $i.name,
	description: $i.description,
	location: $i.location,
	birthday: $i.birthday,
	...drafts.get($i)?.base,
});
const basic = reactive({ ...original, ...drafts.get($i)?.values });
const initialDetails = !!(original.location || original.birthday || basic.location || basic.birthday);
const changes = computed(() => {
	const patch: Partial<ProfileFields> = {};
	for (const key of Object.keys(original) as (keyof ProfileFields)[]) {
		// Compare the value i/update will save, even if its response is lost.
		const value = (key === 'name' ? basic.name?.trim() : basic[key]) || null;
		if (value !== original[key]) patch[key] = value;
	}
	return patch;
});

for (const key of Object.keys(original) as (keyof ProfileFields)[]) {
	watch([() => $i[key], () => basic[key]], ([value]) => {
		if (key in changes.value && changes.value[key] !== value) return;
		if (original[key] !== value) basic[key] = value;
		original[key] = value;
	}, { immediate: true });
}

function beforeUnload(event: BeforeUnloadEvent) {
	if (!profileChanged.value && !incompleteFields.value && !messageChanged.value) return;
	event.preventDefault();
	event.returnValue = '';
}

const expectedBasic = computed(() => {
	const base: Partial<ProfileFields> = {};
	for (const key of Object.keys(changes.value) as (keyof ProfileFields)[]) base[key] = original[key];
	return base;
});

watch([changes, expectedBasic], ([patch, base]) => {
	if (Object.keys(patch).length) drafts.set($i, { values: patch, base });
	else drafts.delete($i);
}, { immediate: true });
window.addEventListener('beforeunload', beforeUnload);
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload));

const languages = [
	{ label: i18n.ts.notSet, value: null },
	...Object.entries(langmap).map(([code, def]) => ({ label: def.nativeName, value: code })),
];

const profileOptions = () => ({
	lang: assertVaildLang($i.lang) ? $i.lang : null,
	isBot: $i.isBot ?? false,
	isCat: $i.isCat ?? false,
});

const profile = reactive(profileOptions());
type OptionKey = keyof typeof profile;
const pendingOptions = new Map<OptionKey, symbol>();
let optionQueue = Promise.resolve();

const savingMessage = ref(false);
const restoredMessage = messageDrafts.has($i);
const currentMessage = computed(() => $i.followedMessage ?? '');
const originalMessage = ref(messageDrafts.get($i)?.base ?? currentMessage.value);
const welcomeMessage = ref(messageDrafts.get($i)?.values ?? currentMessage.value);
const messageChanged = computed(() => welcomeMessage.value !== originalMessage.value);
const messageConflict = computed(() => messageChanged.value && currentMessage.value !== originalMessage.value && currentMessage.value !== welcomeMessage.value);

function resolveMessage(keep: boolean) {
	originalMessage.value = currentMessage.value;
	if (!keep) welcomeMessage.value = currentMessage.value;
}

watch([welcomeMessage, currentMessage, originalMessage], () => {
	if (!messageChanged.value || welcomeMessage.value === currentMessage.value) resolveMessage(false);
	if (messageChanged.value) messageDrafts.set($i, { values: welcomeMessage.value, base: originalMessage.value });
	else messageDrafts.delete($i);
}, { immediate: true });

async function saveMessage() {
	if (offline.value || savingMessage.value || messageConflict.value || !messageChanged.value || !checkSession()) return;
	savingMessage.value = true;
	const base = originalMessage.value;
	try {
		const result = await os.apiWithDialog('i/update', { followedMessage: welcomeMessage.value || null, expectedProfile: { followedMessage: base || null } });
		if (!checkSession()) return;
		if (currentMessage.value !== base && currentMessage.value !== (result.followedMessage ?? '')) return;
		welcomeMessage.value = result.followedMessage ?? '';
		updateCurrentAccount({ followedMessage: result.followedMessage });
		messageDrafts.delete($i);
	} catch {
		if (!offline.value) void refreshCurrentAccount(true);
	} finally {
		savingMessage.value = false;
	}
}

watch(profileOptions, values => {
	for (const key of Object.keys(values) as OptionKey[]) {
		if (pendingOptions.has(key)) continue;
		Object.assign(profile, { [key]: values[key] });
	}
});

const restoredFields = fieldDrafts.get($i);

function editableFields(rows: PublicField[]) {
	return rows.map(({ name, value }) => ({ id: genId(), name, value }));
}

const fields = ref(editableFields(restoredFields?.values ?? $i.fields));

function addField() {
	if (fields.value.length >= 16) return;
	fields.value.push({
		id: genId(),
		name: '',
		value: '',
	});
}

if (!fields.value.length) {
	addField();
}

function moveField(event: MouseEvent, id: string) {
	const index = fields.value.findIndex(item => item.id === id);
	if (index < 0 || fields.value.length < 2) return;

	function move(delta: number) {
		const from = fields.value.findIndex(item => item.id === id);
		const to = from + delta;
		if (saving.value || from < 0 || to < 0 || to >= fields.value.length) return;
		const [item] = fields.value.splice(from, 1);
		fields.value.splice(to, 0, item);
	}

	os.popupMenu([
		index > 0 ? { text: i18n.ts._reviewUi.moveUp, icon: 'ti ti-arrow-up', action: () => move(-1) } : null,
		index < fields.value.length - 1 ? { text: i18n.ts._reviewUi.moveDown, icon: 'ti ti-arrow-down', action: () => move(1) } : null,
	], event.currentTarget as HTMLElement);
}

function deleteField(itemId: string) {
	fields.value = fields.value.filter(f => f.id !== itemId);
	if (!fields.value.length) addField();
}

function incomplete(field: { name: string; value: string }) {
	return !!field.name.trim() !== !!field.value.trim();
}

const incompleteFields = computed(() => fields.value.some(incomplete));

const filledFields = computed(() => fields.value.filter(field => field.name.trim() && field.value.trim()).map(({ name, value }) => ({ name: name.trim(), value: value.trim() })));
const originalFields = ref(restoredFields?.base ?? $i.fields);

function equalFields(a: PublicField[], b: PublicField[]) {
	return a.length === b.length && a.every(({ name, value }, i) => name.trim() === b[i].name.trim() && value.trim() === b[i].value.trim());
}

const fieldsChanged = computed(() => !equalFields(filledFields.value, originalFields.value));
const fieldConflict = computed(() => !equalFields(originalFields.value, $i.fields) && (incompleteFields.value || !equalFields(filledFields.value, $i.fields)));
const conflicts = computed(() => (Object.keys(changes.value) as (keyof ProfileFields)[]).filter(key => original[key] !== $i[key] && changes.value[key] !== $i[key]));
const conflictLabels = computed(() => {
	const titles = { name: i18n.ts._profile.name, description: i18n.ts._profile.description, location: labels.location, birthday: i18n.ts.birthday };
	return [...conflicts.value.map(key => titles[key]), ...(fieldConflict.value ? [labels.fieldsTitle] : [])];
});

function resolveFields(keep: boolean) {
	originalFields.value = $i.fields;
	if (!keep) {
		fields.value = editableFields($i.fields);
		if (!fields.value.length) addField();
	}
}

function resolveProfile(keep: boolean) {
	for (const key of conflicts.value) {
		original[key] = $i[key];
		if (!keep) basic[key] = $i[key];
	}
	if (fieldConflict.value) resolveFields(keep);
}

watch([() => $i.fields, fieldsChanged, incompleteFields, filledFields], ([incoming]) => {
	if (incompleteFields.value || equalFields(originalFields.value, incoming)) return;
	if (!fieldsChanged.value || equalFields(filledFields.value, incoming)) resolveFields(false);
}, { immediate: true });

watch([() => fields.value.map(({ name, value }) => ({ name, value })), originalFields], ([rows, base]) => {
	if (fieldsChanged.value || incompleteFields.value) fieldDrafts.set($i, { values: rows, base });
	else fieldDrafts.delete($i);
}, { flush: 'post', immediate: true });

const profileChanged = computed(() => fieldsChanged.value || Object.keys(changes.value).length > 0);
watch([profileChanged, incompleteFields], ([changed, invalid]) => {
	if (changed || invalid) saved.value = false;
});

function saveOption(key: OptionKey) {
	const version = Symbol();
	pendingOptions.set(key, version);
	const value = profile[key];
	optionQueue = optionQueue.then(async () => {
		if (pendingOptions.get(key) !== version || !checkSession()) return;
		const patch = { [key]: value };
		await os.apiWithDialog('i/update', patch);
		if (!checkSession()) return;
		updateCurrentAccount(patch);
		if (key === 'isCat' && value) claimAchievement('markedAsCat');
	}).catch(() => {
		// apiWithDialog displays errors. Only revert the failed edit.
		if (pendingOptions.get(key) !== version) return;
		Object.assign(profile, { [key]: profileOptions()[key] });
	}).finally(() => {
		if (pendingOptions.get(key) === version) pendingOptions.delete(key);
	});
}

async function saveProfile() {
	if (conflictLabels.value.length || offline.value || saving.value || incompleteFields.value || !profileChanged.value) return;
	for (const [value, max, label] of [
		[basic.name, 50, i18n.ts._profile.name],
		[basic.description, 1500, i18n.ts._profile.description],
		[basic.location, 50, labels.location],
	] as const) {
		if (value && Array.from(value).length > max) {
			await os.alert({ type: 'error', title: i18n.ts.tooLong, text: `${label} (${Array.from(value).length}/${max})` });
			return;
		}
	}
	const patch = changes.value;
	const base = expectedBasic.value;
	const fieldBase = originalFields.value;
	const editedFields = fieldsChanged.value ? filledFields.value : undefined;
	if (editedFields?.some(field => Array.from(field.name).length > 256 || Array.from(field.value).length > 1500)) {
		await os.alert({ type: 'error', title: i18n.ts.tooLong, text: i18n.ts._profile.metadataLabel + ' (256) · ' + i18n.ts._profile.metadataContent + ' (1500)' });
		return;
	}
	if (!checkSession()) return;
	saving.value = true;
	try {
		const account = await os.apiWithDialog('i/update', {
			...patch,
			...(editedFields ? { fields: editedFields } : {}),
			expectedProfile: { ...base, ...(editedFields ? { fields: fieldBase } : {}) },
		}, undefined, {
			'0b3f9f6a-2f4d-4b1f-9fb4-49d3a2fd7191': {
				title: i18n.ts.yourNameContainsProhibitedWords,
				text: i18n.ts.yourNameContainsProhibitedWordsDescription,
			},
		});
		if (!checkSession()) return;
		// A newer live update can arrive while this response is in transit.
		const keys = (Object.keys(patch) as (keyof ProfileFields)[]).filter(key => $i[key] === base[key] || $i[key] === account[key]);
		const applyFields = editedFields && (equalFields($i.fields, fieldBase) || equalFields($i.fields, account.fields));
		for (const key of keys) {
			original[key] = basic[key] = account[key];
		}
		if (applyFields) {
			originalFields.value = account.fields;
			fields.value = editableFields(account.fields);
			if (!fields.value.length) addField();
			fieldDrafts.delete($i);
		}
		saved.value = !profileChanged.value;
		if (!Object.keys(changes.value).length) drafts.delete($i);
		updateCurrentAccount({
			...Object.fromEntries(keys.map(key => [key, account[key]])),
			...(applyFields ? { fields: account.fields } : {}),
		});
		if (keys.length) {
			claimAchievement('profileFilled');
			if (basic.name === 'syuilo' || basic.name === 'しゅいろ') claimAchievement('setNameToSyuilo');
		}
	} catch {
		if (!offline.value) void refreshCurrentAccount(true);
	} finally {
		saving.value = false;
	}
}

function changeAvatar(ev: PointerEvent) {
	async function done(driveFile: Misskey.entities.DriveFile) {
		if (!driveFile || !checkSession()) return;
		const i = await os.apiWithDialog('i/update', {
			avatarId: driveFile.id,
		}, undefined, {
			'71bb5e53-4742-4609-b465-36081e131208': {
				title: i18n.ts.cannotSelectSensitiveMedia,
				text: i18n.ts.cannotSelectSensitiveMediaDescription,
			},
		}).catch(() => null); // エラーダイアログは apiWithDialog 側で表示済み
		if (i == null || !checkSession()) return;

		updateCurrentAccount({
			avatarId: i.avatarId,
			avatarUrl: i.avatarUrl,
			avatarBlurhash: i.avatarBlurhash,
		});
		claimAchievement('profileFilled');
	}

	os.popupMenu([{
		text: i18n.ts.avatar,
		type: 'label',
	}, {
		text: i18n.ts.upload,
		icon: 'ti ti-upload',
		action: async () => {
			const files = await os.chooseFileFromPc({ multiple: false });
			const file = files[0];
			if (!file || !checkSession()) return;

			let originalOrCropped = file;

			const { canceled } = await os.confirm({
				type: 'question',
				text: i18n.ts.cropImageAsk,
				okText: i18n.ts.cropYes,
				cancelText: i18n.ts.cropNo,
			});

			if (!canceled) {
				const cropped = await os.cropImageFile(file, {
					aspectRatio: 1,
				});
				if (!cropped) return;
				originalOrCropped = cropped;
			}

			const driveFile = (await os.launchUploader([originalOrCropped], { multiple: false }))[0];
			done(driveFile);
		},
	}, {
		text: i18n.ts.fromDrive,
		icon: 'ti ti-cloud',
		action: () => {
			chooseDriveFile({ multiple: false, excludeSensitive: true }).then(files => {
				done(files[0]);
			});
		},
	}, ...($i.avatarId != null ? [
			{ type: 'divider' as const },
			{
				type: 'button' as const,
				text: i18n.ts.detach,
				icon: 'ti ti-circle-x',
				action: () => {
					if (!checkSession()) return;
					os.apiWithDialog('i/update', {
						avatarId: null,
					}).then((res) => {
						if (!checkSession()) return;
						updateCurrentAccount({
							avatarId: res.avatarId,
							avatarUrl: res.avatarUrl,
							avatarBlurhash: res.avatarBlurhash,
						});
					}).catch(() => {
						// エラーダイアログは apiWithDialog 側で表示済み
					});
				},
			},
		] : [])], ev.currentTarget ?? ev.target);
}

function changeBanner(ev: PointerEvent) {
	async function done(driveFile: Misskey.entities.DriveFile) {
		if (!driveFile || !checkSession()) return;
		const i = await os.apiWithDialog('i/update', {
			bannerId: driveFile.id,
		}, undefined, {
			'e148b34c-9f33-4300-93e0-7817008fb366': {
				title: i18n.ts.cannotSelectSensitiveMedia,
				text: i18n.ts.cannotSelectSensitiveMediaDescription,
			},
		}).catch(() => null); // エラーダイアログは apiWithDialog 側で表示済み
		if (i == null || !checkSession()) return;
		updateCurrentAccount({
			bannerId: i.bannerId,
			bannerUrl: i.bannerUrl,
		});
	}

	os.popupMenu([{
		text: i18n.ts.banner,
		type: 'label',
	}, {
		text: i18n.ts.upload,
		icon: 'ti ti-upload',
		action: async () => {
			const files = await os.chooseFileFromPc({ multiple: false });
			const file = files[0];
			if (!file || !checkSession()) return;

			let originalOrCropped = file;

			const { canceled } = await os.confirm({
				type: 'question',
				text: i18n.ts.cropImageAsk,
				okText: i18n.ts.cropYes,
				cancelText: i18n.ts.cropNo,
			});

			if (!canceled) {
				const cropped = await os.cropImageFile(file, {
					aspectRatio: 2,
				});
				if (!cropped) return;
				originalOrCropped = cropped;
			}

			const driveFile = (await os.launchUploader([originalOrCropped], { multiple: false }))[0];
			done(driveFile);
		},
	}, {
		text: i18n.ts.fromDrive,
		icon: 'ti ti-cloud',
		action: () => {
			chooseDriveFile({ multiple: false, excludeSensitive: true }).then(files => {
				done(files[0]);
			});
		},
	}, ...($i.bannerId ? [
			{ type: 'divider' as const },
			{
				type: 'button' as const,
				text: i18n.ts.detach,
				icon: 'ti ti-circle-x',
				action: () => {
					if (!checkSession()) return;
					os.apiWithDialog('i/update', {
						bannerId: null,
					}).then((res) => {
						if (!checkSession()) return;
						updateCurrentAccount({
							bannerId: res.bannerId,
							bannerUrl: res.bannerUrl,
						});
					}).catch(() => {
						// エラーダイアログは apiWithDialog 側で表示済み
					});
				},
			},
		] : [])], ev.currentTarget ?? ev.target);
}

definePage(() => ({
	title: i18n.ts.profile,
	icon: 'ti ti-user-edit',
}));
</script>

<style lang="scss" module>
.extras {
	padding: 0 18px;
	> details:only-child {
		margin: 0;
		&[open] { padding-bottom: 18px; }
	}
}

.editor {
	border-start-start-radius: 0;
	border-start-end-radius: 0;
	display: flex;
	flex-direction: column;
	gap: 18px;
	padding: 22px;
	box-shadow: var(--home-shadow);
	color: var(--home-ink, var(--MI_THEME-fg));
	--MI-formHeight: 50px;
	--MI-formFieldBg: var(--MI_THEME-bg);
	--MI-controlRadius: 11px;
	--MI-formBorder: var(--MI_THEME-inputBorder);

	:global(._selectable) > :first-child { font-size: 1rem; margin-bottom: 1px; }
	textarea {
		min-height: 118px;
		border-radius: 11px;
		&:focus { border-color: var(--MI_THEME-accent) !important; }
	}
}

.appearance {
	container-type: inline-size;
	> div:first-child {
		background-size: cover;
		background-position: center;
		border-radius: var(--MI-controlRadius);
	}
}

.avatarContainer {
	position: relative;
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	margin: -30px 0 0 10px;
	gap: 8px;
}

.changeAvatar {
	isolation: isolate;
	position: relative;
	display: block;
	border-radius: 50%;
	> i {
		position: absolute;
		z-index: 1;
		bottom: 0;
		right: 0;
		display: grid;
		place-items: center;
		background: var(--MI_THEME-primaryButton, var(--MI_THEME-accent));
		color: var(--MI_THEME-primaryButtonFg, var(--MI_THEME-fgOnAccent));
		border: 2px solid var(--MI_THEME-panel);
		border-radius: 50%;
		width: 24px;
		height: 24px;
	}
}

.avatar {
	position: relative;
	z-index: 0;
	display: block;
	width: 74px;
	height: 74px;
	border: 4px solid var(--MI_THEME-panel);
	border-radius: 50%;
}

.tools {
	display: flex;
	justify-content: flex-end;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: 38px;
	a, button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		min-height: 44px;
		padding-inline: 12px;
		border-radius: 99px;
		background: var(--MI_THEME-bg);
		font-size: .92rem;
		font-weight: 600;
		&:hover { background: var(--MI_THEME-buttonHoverBg); text-decoration: none; }
	}
}

.editor .publicDetails .optional {
	&[open] + .optional { margin-block-start: 14px; }
	.pending {
		margin-inline-start: auto;
		color: var(--MI_THEME-accent);
	}
	&[open] .pending { display: none; }
	summary::after { flex-shrink: 0; }
	summary > span small { white-space: nowrap; }

	@container (max-width: 540px) {
		summary:has(.pending) {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 4px 8px;
			&::after { grid-column: 2; grid-row: 1; }
			.pending { margin-inline-start: 0; }
		}
	}
	margin-top: 0;
	border-block-start: 1px solid var(--MI_THEME-divider);

	summary {
		cursor: pointer;
		line-height: 1.5;
		padding-block: 12px;
	}

	small {
		font-size: var(--MI-captionSize);
		margin-inline-start: 6px;
		color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	}
}

.details {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 18px;
}

.editorActions {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	flex-wrap: wrap;

	> span { color: var(--MI_THEME-accent); font-size: .92rem; }
}

.save {
	padding: 0 24px;
	min-height: 44px;
	border-radius: 99px;
	align-self: flex-end;
	font-weight: bold;

	&:disabled { opacity: .5; }
}

@container (max-width: 540px) {
	.editor {
		padding: 0 17px 20px;
		border-radius: 0;
		@media (min-width: 961px) { border-radius: 0 0 var(--MI-radius) var(--MI-radius); overflow: clip; }
		gap: 13px;
		input, textarea { font-size: max(16px, 1rem); }
		textarea { min-height: 100px; background: var(--MI_THEME-bg); }
	}

	.appearance {
		margin-inline: -17px;
		> div:first-child { border-radius: 0; }
	}

	.avatarContainer { margin-inline: 13px; }
	.tools a, .tools button { padding-inline: 9px; }
	.details { grid-template-columns: minmax(0, 1fr); }
	.editorActions { display: block; }
	.editorActions > span { display: block; text-align: center; }
	.save { width: 100%; }
}

@container (width < 23rem) {
	.avatar { width: 60px; height: 60px; }
	.tools a, .tools button { padding-inline: 7px; font-size: .88rem; }
}

.incomplete {
	margin-block-start: 6px;
	font-size: .9rem;
	color: var(--MI_THEME-fg);
}

.metadataRoot {
	container-type: inline-size;
	> p:first-child { margin-bottom: 0; }
}

.addRow {
	margin-block-start: 10px;
}

.fieldDragItem {
	display: flex;
	padding: 10px;
	align-items: center;
	border-radius: var(--MI-controlRadius);

	@container (max-width: 484px) {
		padding-inline: 0;
		.dragItemHandle { margin-inline: 0; }
	}
}

.dragItemHandle {
	cursor: grab;
	width: 44px;
	height: 44px;
	margin: 0 8px 0 0;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	flex-shrink: 0;

	&:active {
		cursor: grabbing;
	}
}

.dragItemRemove {
	@extend .dragItemHandle;
	margin: 0 0 0 6px;

	color: var(--MI_THEME-error);
	cursor: pointer;

	&:hover, &:focus-visible {
		background: var(--MI_THEME-panelHighlight);
	}

	&:active {
		cursor: pointer;
	}
}

.dragItemForm {
	flex-grow: 1;
	min-width: 0;
}
</style>
