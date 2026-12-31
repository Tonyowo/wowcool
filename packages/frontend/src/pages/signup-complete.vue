<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<Teleport v-if="active" to="body">
	<div :class="styles.backdrop"><MkGuestBackground/></div>
	<MkModalWindow :width="480" :height="null" branded auth @close="leave" @esc="leave">
		<template #header>{{ i18n.ts._accountMail.signup }}</template>
		<div :class="[styles.body, '_gaps_s']">
			<div v-if="failure" role="alert" :class="styles.message">{{ failure }}</div>
			<template v-if="terminal && !submitting">
				<MkButton v-if="$i" large primary full rounded @click="leave">{{ i18n.ts.home }}</MkButton>
				<template v-else>
					<MkButton large primary full rounded @click="continueAs('signin')">{{ i18n.ts.login }}</MkButton>
					<MkButton v-if="!confirmed" large full rounded @click="continueAs('signup')">{{ i18n.ts._communityLayout.newAccount }}</MkButton>
				</template>
			</template>
			<form v-else class="_gaps_m" @submit.prevent="submit">
				<div>{{ i18n.ts._accountMail.welcome }}</div>
				<MkButton large primary full rounded type="submit" :disabled="submitting" data-testid="admin-ok">
					{{ submitting ? i18n.ts.processing : i18n.ts._accountMail.register }}<MkEllipsis v-if="submitting"/>
				</MkButton>
			</form>
		</div>
	</MkModalWindow>
</Teleport>
</template>

<script lang="ts" setup>
import { onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue';
import MkButton from '@/components/MkButton.vue';
import styles from './auth-link.module.scss';
import MkGuestBackground from '@/components/MkGuestBackground.vue';
import MkModalWindow from '@/components/MkModalWindow.vue';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { login } from '@/accounts.js';
import { takeSignupLanding } from '@/utility/note-return.js';
import { $i } from '@/i.js';
import { mainRouter } from '@/router.js';
import { signin, signup } from '@/utility/please-login.js';

const submitting = ref(false);

const props = defineProps<{
	code: string;
}>();

const failure = ref('');
const terminal = ref(false);
const confirmed = ref(false);
const active = ref(true);
let generation = 0;

function reset() {
	generation++;
	submitting.value = false;
	failure.value = '';
	terminal.value = false;
	confirmed.value = false;
}

watch(() => props.code, reset);
onActivated(() => { active.value = true; });
onBeforeUnmount(() => { generation++; });
onDeactivated(() => {
	active.value = false;
	reset();
});

function leave() {
	if (!submitting.value) window.location.replace('/');
}

function continueAs(mode: 'signin' | 'signup') {
	if (submitting.value || !active.value) return;
	mainRouter.replace('/');
	if (mode === 'signin') void signin();
	else void signup();
}

async function submit() {
	if (submitting.value || terminal.value || !active.value) return;
	submitting.value = true;
	failure.value = '';
	const current = generation;
	try {
		const res = await misskeyApi('signup-pending', { code: props.code }, null, AbortSignal.timeout?.(30000));
		if (current !== generation) return;
		if (!res?.i || typeof res.i !== 'string') {
			failure.value = i18n.ts.gotInvalidResponseErrorDescription;
			return;
		}
		// A confirmed code is single-use, even when saving the login fails.
		terminal.value = true;
		confirmed.value = true;
		if (await login(res.i, $i ? '/' : takeSignupLanding) === false && current === generation) {
			failure.value = i18n.ts._communityLayout.signupLoginFailed;
		}
	} catch (error) {
		if (current !== generation) return;
		const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
		if (terminal.value) {
			failure.value = i18n.ts._communityLayout.signupLoginFailed;
		} else if (error === 'Bad Request' || code === 'EXPIRED') {
			terminal.value = true;
			failure.value = i18n.ts._communityLayout.signupExpired;
		} else {
			failure.value = code === 'RATE_LIMIT_EXCEEDED' ? i18n.ts.cannotPerformTemporaryDescription : i18n.ts._firstSteps.network;
		}
	} finally {
		if (current === generation) submitting.value = false;
	}
}
</script>
