<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div class="_spacer" style="--MI_SPACER-w: 700px; --MI_SPACER-min: 16px; --MI_SPACER-max: 32px;">
		<SearchMarker path="/admin/moderation" :label="i18n.ts._communityPanel.rules" :keywords="['moderation']" icon="ti ti-file-certificate" :inlining="['serverRules']">
			<div class="_gaps_m">
				<SearchMarker :keywords="['open', 'registration']">
					<MkSwitch :key="registrationKey" :disabled="saving" :modelValue="enableRegistration" @update:modelValue="onChange_enableRegistration">
						<template #label><SearchLabel>{{ i18n.ts._serverSettings.openRegistration }}</SearchLabel></template>
						<template #caption><SearchText>{{ i18n.ts._communityPanel.registrationNotice }}</SearchText></template>
					</MkSwitch>
				</SearchMarker>

				<SearchMarker :keywords="['email', 'required', 'signup']">
					<MkSwitch :key="'mail-' + mailKey" :disabled="saving || (!emailRequiredForSignup && !mailReady)" :modelValue="emailRequiredForSignup" @update:modelValue="onChange_emailRequiredForSignup">
						<template #label><SearchLabel>{{ i18n.ts._communityPanel.verifySignup }}</SearchLabel> ({{ i18n.ts.recommended }})</template>
					</MkSwitch>
				</SearchMarker>

				<MkA class="_link" to="/admin/email-settings">
					<i class="ti ti-mail" aria-hidden="true"></i> {{ mailReady ? i18n.ts.emailServer : i18n.ts.noEmailServerWarning }}
					<i class="ti ti-chevron-right" aria-hidden="true"></i>
				</MkA>

				<SearchMarker :keywords="['ugc', 'content', 'visibility', 'visitor', 'guest']">
					<MkSelect :disabled="saving" :modelValue="ugcVisibilityForVisitor" :items="ugcVisibilityForVisitorDef" @update:modelValue="onChange_ugcVisibilityForVisitor">
						<template #label><SearchLabel>{{ i18n.ts._communityPanel.visitorVisibility }}</SearchLabel></template>
						<template #caption>
							<details>
								<summary class="_link">{{ i18n.ts.details }}</summary>
								<SearchText>{{ i18n.ts._serverSettings.userGeneratedContentsVisibilityForVisitor_description }}</SearchText>
							</details>
							<div><i class="ti ti-alert-triangle" style="color: var(--MI_THEME-warn);"></i> <SearchText>{{ i18n.ts._communityPanel.visitorNotice }}</SearchText></div>
						</template>
					</MkSelect>
				</SearchMarker>

				<XServerRules/>

				<SearchMarker :keywords="['preserved', 'usernames']">
					<MkFolder>
						<template #icon><SearchIcon><i class="ti ti-lock-star"></i></SearchIcon></template>
						<template #label><SearchLabel>{{ i18n.ts.preservedUsernames }}</SearchLabel></template>

						<div class="_gaps">
							<MkTextarea v-model="preservedUsernames" :ariaLabel="i18n.ts.preservedUsernames">
								<template #caption>{{ i18n.ts.preservedUsernamesDescription }}</template>
							</MkTextarea>
							<div v-if="preservedUsernames !== savedLists.preservedUsernames" class="_buttons">
								<MkButton rounded primary :disabled="saving" @click="saveList('preservedUsernames')">{{ i18n.ts.save }}</MkButton>
								<MkButton rounded :disabled="saving" @click="preservedUsernames = savedLists.preservedUsernames">{{ i18n.ts.cancel }}</MkButton>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker :keywords="['sensitive', 'words']">
					<MkFolder>
						<template #icon><SearchIcon><i class="ti ti-message-exclamation"></i></SearchIcon></template>
						<template #label><SearchLabel>{{ i18n.ts.sensitiveWords }}</SearchLabel></template>

						<div class="_gaps">
							<MkTextarea v-model="sensitiveWords" :ariaLabel="i18n.ts.sensitiveWords">
								<template #caption>{{ i18n.ts.sensitiveWordsDescription }}<br>{{ i18n.ts.sensitiveWordsDescription2 }}</template>
							</MkTextarea>
							<div v-if="sensitiveWords !== savedLists.sensitiveWords" class="_buttons">
								<MkButton rounded primary :disabled="saving" @click="saveList('sensitiveWords')">{{ i18n.ts.save }}</MkButton>
								<MkButton rounded :disabled="saving" @click="sensitiveWords = savedLists.sensitiveWords">{{ i18n.ts.cancel }}</MkButton>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker :keywords="['prohibited', 'words']">
					<MkFolder>
						<template #icon><SearchIcon><i class="ti ti-message-x"></i></SearchIcon></template>
						<template #label><SearchLabel>{{ i18n.ts.prohibitedWords }}</SearchLabel></template>

						<div class="_gaps">
							<MkTextarea v-model="prohibitedWords" :ariaLabel="i18n.ts.prohibitedWords">
								<template #caption>{{ i18n.ts.prohibitedWordsDescription }}<br>{{ i18n.ts.prohibitedWordsDescription2 }}</template>
							</MkTextarea>
							<div v-if="prohibitedWords !== savedLists.prohibitedWords" class="_buttons">
								<MkButton rounded primary :disabled="saving" @click="saveList('prohibitedWords')">{{ i18n.ts.save }}</MkButton>
								<MkButton rounded :disabled="saving" @click="prohibitedWords = savedLists.prohibitedWords">{{ i18n.ts.cancel }}</MkButton>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker :keywords="['prohibited', 'name', 'user']">
					<MkFolder>
						<template #icon><SearchIcon><i class="ti ti-user-x"></i></SearchIcon></template>
						<template #label><SearchLabel>{{ i18n.ts.prohibitedWordsForNameOfUser }}</SearchLabel></template>

						<div class="_gaps">
							<MkTextarea v-model="prohibitedWordsForNameOfUser" :ariaLabel="i18n.ts.prohibitedWordsForNameOfUser">
								<template #caption>{{ i18n.ts.prohibitedWordsForNameOfUserDescription }}<br>{{ i18n.ts.prohibitedWordsDescription2 }}</template>
							</MkTextarea>
							<div v-if="prohibitedWordsForNameOfUser !== savedLists.prohibitedWordsForNameOfUser" class="_buttons">
								<MkButton rounded primary :disabled="saving" @click="saveList('prohibitedWordsForNameOfUser')">{{ i18n.ts.save }}</MkButton>
								<MkButton rounded :disabled="saving" @click="prohibitedWordsForNameOfUser = savedLists.prohibitedWordsForNameOfUser">{{ i18n.ts.cancel }}</MkButton>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker :keywords="['hidden', 'tags', 'hashtags']">
					<MkFolder>
						<template #icon><SearchIcon><i class="ti ti-eye-off"></i></SearchIcon></template>
						<template #label><SearchLabel>{{ i18n.ts.hiddenTags }}</SearchLabel></template>

						<div class="_gaps">
							<MkTextarea v-model="hiddenTags" :ariaLabel="i18n.ts.hiddenTags">
								<template #caption>{{ i18n.ts.hiddenTagsDescription }}</template>
							</MkTextarea>
							<div v-if="hiddenTags !== savedLists.hiddenTags" class="_buttons">
								<MkButton rounded primary :disabled="saving" @click="saveList('hiddenTags')">{{ i18n.ts.save }}</MkButton>
								<MkButton rounded :disabled="saving" @click="hiddenTags = savedLists.hiddenTags">{{ i18n.ts.cancel }}</MkButton>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker :keywords="['silenced', 'servers', 'hosts']">
					<MkFolder>
						<template #icon><SearchIcon><i class="ti ti-volume-off"></i></SearchIcon></template>
						<template #label><SearchLabel>{{ i18n.ts.silencedInstances }}</SearchLabel></template>

						<div class="_gaps">
							<MkTextarea v-model="silencedHosts" :ariaLabel="i18n.ts.silencedInstances">
								<template #caption>{{ i18n.ts.silencedInstancesDescription }}</template>
							</MkTextarea>
							<div v-if="silencedHosts !== savedLists.silencedHosts" class="_buttons">
								<MkButton rounded primary :disabled="saving" @click="saveList('silencedHosts')">{{ i18n.ts.save }}</MkButton>
								<MkButton rounded :disabled="saving" @click="silencedHosts = savedLists.silencedHosts">{{ i18n.ts.cancel }}</MkButton>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker :keywords="['media', 'silenced', 'servers', 'hosts']">
					<MkFolder>
						<template #icon><SearchIcon><i class="ti ti-photo-off"></i></SearchIcon></template>
						<template #label><SearchLabel>{{ i18n.ts.mediaSilencedInstances }}</SearchLabel></template>

						<div class="_gaps">
							<MkTextarea v-model="mediaSilencedHosts" :ariaLabel="i18n.ts.mediaSilencedInstances">
								<template #caption>{{ i18n.ts.mediaSilencedInstancesDescription }}</template>
							</MkTextarea>
							<div v-if="mediaSilencedHosts !== savedLists.mediaSilencedHosts" class="_buttons">
								<MkButton rounded primary :disabled="saving" @click="saveList('mediaSilencedHosts')">{{ i18n.ts.save }}</MkButton>
								<MkButton rounded :disabled="saving" @click="mediaSilencedHosts = savedLists.mediaSilencedHosts">{{ i18n.ts.cancel }}</MkButton>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker :keywords="['blocked', 'servers', 'hosts']">
					<MkFolder>
						<template #icon><SearchIcon><i class="ti ti-ban"></i></SearchIcon></template>
						<template #label><SearchLabel>{{ i18n.ts.blockedInstances }}</SearchLabel></template>

						<div class="_gaps">
							<MkTextarea v-model="blockedHosts" :ariaLabel="i18n.ts.blockedInstances">
								<template #caption>{{ i18n.ts.blockedInstancesDescription }}</template>
							</MkTextarea>
							<div v-if="blockedHosts !== savedLists.blockedHosts" class="_buttons">
								<MkButton rounded primary :disabled="saving" @click="saveList('blockedHosts')">{{ i18n.ts.save }}</MkButton>
								<MkButton rounded :disabled="saving" @click="blockedHosts = savedLists.blockedHosts">{{ i18n.ts.cancel }}</MkButton>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>
			</div>
		</SearchMarker>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { ref, reactive } from 'vue';
import * as Misskey from 'misskey-js';
import XServerRules from './server-rules.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkInput from '@/components/MkInput.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { fetchInstance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { useMkSelect } from '@/composables/use-mkselect.js';
import MkButton from '@/components/MkButton.vue';
import FormLink from '@/components/form/link.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkSelect from '@/components/MkSelect.vue';

const meta = await misskeyApi('admin/meta');

const saving = ref(false);
const registrationKey = ref(0);
const mailKey = ref(0);
const mailReady = meta.enableEmail && /^[^\s@]+@[^\s@]+$/.test(meta.email?.trim() ?? '') && !!meta.smtpHost?.trim() &&
	(meta.smtpPort == null || (meta.smtpPort >= 1 && meta.smtpPort <= 65535));
const enableRegistration = ref(!meta.disableRegistration);
const emailRequiredForSignup = ref(meta.emailRequiredForSignup);
const {
	model: ugcVisibilityForVisitor,
	def: ugcVisibilityForVisitorDef,
} = useMkSelect({
	items: [
		{ label: i18n.ts._serverSettings._userGeneratedContentsVisibilityForVisitor.all, value: 'all' },
		{ label: i18n.ts._serverSettings._userGeneratedContentsVisibilityForVisitor.localOnly, value: 'local' },
		{ label: i18n.ts._serverSettings._userGeneratedContentsVisibilityForVisitor.none, value: 'none' },
	],
	initialValue: meta.ugcVisibilityForVisitor,
});
const sensitiveWords = ref(meta.sensitiveWords.join('\n'));
const prohibitedWords = ref(meta.prohibitedWords.join('\n'));
const prohibitedWordsForNameOfUser = ref(meta.prohibitedWordsForNameOfUser.join('\n'));
const hiddenTags = ref(meta.hiddenTags.join('\n'));
const preservedUsernames = ref(meta.preservedUsernames.join('\n'));
const blockedHosts = ref(meta.blockedHosts.join('\n'));
const silencedHosts = ref(meta.silencedHosts?.join('\n') ?? '');
const mediaSilencedHosts = ref(meta.mediaSilencedHosts.join('\n'));

async function updateAccess(settings: Misskey.entities.AdminUpdateMetaRequest, apply?: () => void, warn = false, check?: () => Promise<boolean>) {
	if (saving.value) return;
	saving.value = true;
	try {
		if (check && !await check()) return;
		if (warn && (await os.confirm({ type: 'warning', text: i18n.ts.acknowledgeNotesAndEnable })).canceled) return;
		await os.apiWithDialog('admin/update-meta', settings, undefined, {
			'7042709d-f227-46c5-9266-a2049037a5e1': { text: i18n.ts._communityPanel.mailLock },
		});
		apply?.();
		void fetchInstance(true);
	} catch {
		// apiWithDialog already displays the failure.
	} finally {
		saving.value = false;
	}
}

async function onChange_enableRegistration(value: boolean) {
	await updateAccess({ disableRegistration: !value }, () => enableRegistration.value = value, value);
	// A native checkbox toggles before confirmation, even if the request is cancelled.
	if (enableRegistration.value !== value) registrationKey.value++;
}

async function onChange_emailRequiredForSignup(value: boolean) {
	await updateAccess({ emailRequiredForSignup: value }, () => emailRequiredForSignup.value = value);
	if (emailRequiredForSignup.value !== value) mailKey.value++;
}

function onChange_ugcVisibilityForVisitor(value: typeof ugcVisibilityForVisitor.value) {
	return updateAccess({ ugcVisibilityForVisitor: value }, () => ugcVisibilityForVisitor.value = value);
}

const ruleLists = {
	preservedUsernames,
	sensitiveWords,
	prohibitedWords,
	prohibitedWordsForNameOfUser,
	hiddenTags,
	blockedHosts,
	silencedHosts,
	mediaSilencedHosts,
};

const savedLists = reactive(Object.fromEntries(Object.entries(ruleLists).map(([key, list]) => [key, list.value])));

function saveList(key: keyof typeof ruleLists) {
	const draft = ruleLists[key].value;
	if (draft === savedLists[key]) return;
	let entries = draft.split('\n').filter(line => line.trim().length > 0);
	// Mirror the server's host normalization so consecutive saves compare like for like.
	if (key === 'blockedHosts') entries = entries.map(host => host.toLowerCase());
	if (key === 'silencedHosts' || key === 'mediaSilencedHosts') entries = [...new Set(entries)].sort();
	return updateAccess({ [key]: entries }, () => {
		savedLists[key] = entries.join('\n');
		if (ruleLists[key].value === draft) ruleLists[key].value = savedLists[key];
	}, false, async () => {
		// Compare only this list. Leave unrelated settings and any edits made while saving alone.
		try {
			const current = await misskeyApi('admin/meta', {}, undefined, AbortSignal.timeout(15000));
			if ((current[key] ?? []).join('\n') === savedLists[key]) return true;
			await os.alert({ type: 'warning', text: i18n.ts._communityPanel.listChanged });
		} catch {
			await os.alert({ type: 'error', text: i18n.ts.tryAgain });
		}
		return false;
	});
}

definePage(() => ({
	title: i18n.ts._communityPanel.rules,
	icon: 'ti ti-file-certificate',
}));
</script>
