<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.content" data-testid="password-recovery">
	<template v-if="expired">
		<p role="alert">{{ labels.resetExpired }}</p>
		<MkButton type="a" href="/reset-password" large primary rounded full>{{ labels.recoverTitle }}</MkButton>
		<button class="_textButton" type="button" data-testid="recover-back" @click="close">{{ labels.returnLogin }}</button>
	</template>
	<form v-else-if="token" :class="$style.form" @submit.prevent="onSubmit">
		<MkInput v-model="password" type="password" large autocomplete="new-password" :ariaLabel="i18n.ts.newPassword" required autofocus :disabled="processing" data-testid="reset-password">
			<template #label>{{ i18n.ts.newPassword }}</template>
		</MkInput>
		<MkInput v-model="confirmation" type="password" large autocomplete="new-password" :ariaLabel="labels.repeatPassword" required :disabled="processing" data-testid="reset-confirm">
			<template #label>{{ labels.repeatPassword }}</template>
			<template v-if="confirmation && confirmation !== password" #caption><span role="alert">{{ i18n.ts.passwordNotMatched }}</span></template>
		</MkInput>
		<MkButton type="submit" full large rounded primary :disabled="processing || !password || password !== confirmation" data-testid="reset-submit" :wait="processing">{{ labels.saveLogin }}</MkButton>
	</form>
	<p v-if="token && !expired" :class="$style.hint">{{ labels.newPasswordHint }}</p>
	<template v-if="!token">
		<p role="status">{{ sent ? labels.resetSent : instance.enableEmail ? labels.recoverHint : i18n.ts._forgotPassword.contactAdmin }}</p>
		<form v-if="instance.enableEmail && !sent" :class="$style.form" @submit.prevent="onSubmit">
			<MkInput v-model="email" type="email" large autocomplete="email" autocapitalize="none" :ariaLabel="i18n.ts.email" :spellcheck="false" autofocus required :disabled="processing" data-testid="recover-email" @input.capture="normalizeEmailInput">
				<template #label>{{ i18n.ts.email }}</template>
			</MkInput>
			<MkButton type="submit" full large rounded primary :disabled="processing || !email.trim()" :wait="processing" data-testid="recover-submit">{{ labels.sendLink }}</MkButton>
		</form>
		<p v-if="instance.enableEmail" :class="$style.hint">{{ labels.mailHint }}</p>
		<MkButton v-if="sent" large rounded full data-testid="recover-edit" @click="sent = false">{{ labels.editEmail }}</MkButton>
		<button class="_textButton" type="button" :disabled="processing" data-testid="recover-back" @click="close">{{ labels.returnLogin }}</button>
	</template>
	<p v-if="failure" role="alert">{{ failure }}</p>
</div>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import MkButton from '@/components/MkButton.vue';
import MkInput from '@/components/MkInput.vue';
import { normalizeEmailInput } from '@/utility/first-steps.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { instance } from '@/instance.js';
import { i18n } from '@/i18n.js';

const props = defineProps<{ token?: string; initialEmail?: string }>();
const emit = defineEmits<{
	(ev: 'done'): void;
	(ev: 'back'): void;
}>();

const labels = i18n.ts._communityLayout;
const email = ref(props.initialEmail ?? '');
const password = ref('');
const confirmation = ref('');
const sent = ref(false);
const processing = ref(false);
const failure = ref('');
const expired = ref(false);

defineExpose({ processing, sent });

function close() {
	if (!processing.value) emit('back');
}

async function onSubmit() {
	if (processing.value || sent.value || expired.value) return;
	failure.value = '';
	processing.value = true;
	try {
		if (props.token) {
			if (!password.value || password.value !== confirmation.value) return;
			await misskeyApi('reset-password', { token: props.token, password: password.value }, null, AbortSignal.timeout?.(30000));
			emit('back');
		} else {
			if (!instance.enableEmail || !email.value.trim()) return;
			await misskeyApi('request-reset-password', { email: email.value.trim() }, null, AbortSignal.timeout?.(30000));
			sent.value = true;
		}
		emit('done');
	} catch (error) {
		const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
		if (props.token && (code === 'INVALID_RESET_REQUEST' || (code === 'INVALID_PARAM' && !/^[a-z0-9]{64}$/u.test(props.token)))) {
			password.value = confirmation.value = '';
			expired.value = true;
		} else if (code === 'RATE_LIMIT_EXCEEDED') {
			failure.value = i18n.ts.cannotPerformTemporaryDescription;
		} else {
			failure.value = error instanceof Error ? labels.networkFailure : i18n.ts.gotInvalidResponseErrorDescription;
		}
	} finally {
		processing.value = false;
	}
}
</script>

<style lang="scss" module>
.content {
	padding: 16px var(--MI-authPadding) var(--MI-authBottom);
	text-align: center;

	p {
		color: var(--MI_THEME-muted, var(--MI_THEME-fg));
		font-size: .93rem;
		line-height: 1.8;
		margin: 0 0 17px;
	}

	.hint {
		margin: 12px 0 var(--MI-authHintGap);
	}

	> button {
		margin-top: 8px;
		min-height: 42px;
	}

	@media (min-width: 601px) {
		.hint {
			margin-top: 16px;
		}

		p[role=status] {
			margin: 2px 0 21px;
		}
	}

	[role=alert] {
		color: var(--MI_THEME-error);
	}
}

.form {
	display: grid;
	gap: 18px;

	> button {
		margin-top: 3px;
		min-height: 45px;
	}
	grid-template-columns: minmax(0, 1fr);
	text-align: left;
}
</style>
