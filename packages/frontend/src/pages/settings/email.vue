<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/email" :label="i18n.ts.email" :keywords="['email']" icon="ti ti-mail">
	<AccountPanel :title="i18n.ts.email" securityChild>
		<MkInfo v-if="!instance.enableEmail">{{ i18n.ts.emailNotSupported }}</MkInfo>
		<form v-else @submit.prevent="save">
			<fieldset :disabled="!instance.enableEmail || busy" :class="$style.fields">
				<SearchMarker :keywords="['email', 'address', i18n.ts.emailAddress]">
					<label :class="ui.field">
						<SearchLabel>{{ i18n.ts._communityAccount.address }}</SearchLabel>
						<input v-model="address" type="email" autocomplete="email" :required="instance.emailRequiredForSignup"/>
						<small v-if="address && address === $i.email">{{ $i.emailVerified ? i18n.ts.emailVerified : i18n.ts.verificationEmailSent }}</small>
					</label>
				</SearchMarker>
				<button type="submit" :disabled="!changed" :class="ui.save" class="_buttonPrimary">{{ labels.save }}</button>
			</fieldset>
		</form>
		<p v-if="instance.enableEmail" :class="ui.hint">{{ $i.email && $i.emailVerified ? labels.securityMailHint : labels.verifyForAlerts }}</p>
	</AccountPanel>
</SearchMarker>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import AccountPanel from './account-panel.vue';
import ui from './account.module.scss';
import MkInfo from '@/components/MkInfo.vue';
import * as os from '@/os.js';
import { settingsSession } from './session.js';
import { updateCurrentAccount } from '@/accounts.js';
import { ensureSignin } from '@/i.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { instance } from '@/instance.js';

const $i = ensureSignin();
const checkSession = settingsSession($i);
const labels = i18n.ts._communityAccount;
const address = ref($i.email ?? '');
const busy = ref(false);
const changed = computed(() => address.value.trim().toLowerCase() !== ($i.email ?? '').trim().toLowerCase());

watch(() => $i.email, (email, previous) => {
	if (address.value === (previous ?? '')) address.value = email ?? '';
});

async function save() {
	if (busy.value || !instance.enableEmail || !changed.value) return;
	busy.value = true;
	try {
		const auth = await os.authenticateDialog();
		if (auth.canceled || !checkSession()) return;
		const updated = await os.apiWithDialog('i/update-email', {
			password: auth.result.password,
			token: auth.result.token,
			email: address.value.trim() || null,
		});
		if (!checkSession()) return;
		updateCurrentAccount({ email: updated.email, emailVerified: updated.emailVerified });
		address.value = updated.email ?? '';
	} catch {
		// The dialog reports the error. Keep the address for retry.
	} finally {
		busy.value = false;
	}
}

definePage(() => ({ title: i18n.ts.email, icon: 'ti ti-mail' }));
</script>

<style lang="scss" module>
.fields {
	min-width: 0;
	margin: 0;
	border: 0;
	padding: 0;
	&:disabled { opacity: .65; }
	button:disabled { opacity: .55; cursor: default; }
}
</style>
