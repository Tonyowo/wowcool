<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<Teleport v-if="active" to="body">
	<div :class="styles.backdrop"><MkGuestBackground/></div>
	<MkModalWindow :width="480" :height="null" branded auth @close="leave" @esc="leave">
		<template #header><span aria-live="polite">{{ succeeded ? i18n.ts.emailVerified : i18n.ts._accountMail.verify }}</span></template>
		<div :class="[styles.body, '_gaps_s']">
			<div v-if="failure" role="alert">{{ failure }}</div>
			<MkButton v-if="terminal" large primary full rounded type="routerLink" to="/" linkBehavior="browser">{{ i18n.ts.home }}</MkButton>
			<form v-else class="_gaps_m" @submit.prevent="submit">
				<div>{{ i18n.ts._accountMail.confirm }}</div>
				<MkButton large primary full rounded type="submit" :disabled="submitting">
					{{ submitting ? i18n.ts.processing : i18n.ts._accountMail.verify }}<MkEllipsis v-if="submitting"/>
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

const submitting = ref(false);
const succeeded = ref(false);

const props = defineProps<{
	code: string;
}>();

const failure = ref('');
const terminal = ref(false);
const active = ref(true);
let generation = 0;

function reset() {
	generation++;
	submitting.value = false;
	failure.value = '';
	terminal.value = false;
	succeeded.value = false;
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

async function submit() {
	if (submitting.value || terminal.value || !active.value) return;
	submitting.value = true;
	failure.value = '';
	const current = generation;
	try {
		await misskeyApi('verify-email', { code: props.code }, null, AbortSignal.timeout?.(30000));
		if (current !== generation) return;
		succeeded.value = true;
		terminal.value = true;
	} catch (error) {
		if (current !== generation) return;
		const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
		if (code === 'NO_SUCH_CODE' || code === 'EMAIL_ALREADY_USED') {
			terminal.value = true;
			failure.value = code === 'EMAIL_ALREADY_USED' ? i18n.ts._emailUnavailable.used : i18n.ts.emailVerificationFailedError;
		} else {
			failure.value = code === 'RATE_LIMIT_EXCEEDED' ? i18n.ts.cannotPerformTemporaryDescription : i18n.ts._firstSteps.network;
		}
	} finally {
		if (current === generation) submitting.value = false;
	}
}
</script>
