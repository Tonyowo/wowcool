<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.form">
	<div :class="$style.fields">
		<form autocomplete="on" @submit.prevent="onSubmit">
			<MkInput v-if="instance.disableRegistration" v-model="invitationCode" :disabled="submitting" large :ariaLabel="i18n.ts.invitationCode" type="text" autocapitalize="none" autocomplete="off" :spellcheck="false" required data-testid="signup-invitation-code">
				<template #label>{{ i18n.ts.invitationCode }}</template>
				<template #prefix><i class="ti ti-key" aria-hidden="true"></i></template>
				<template #caption>{{ i18n.ts.invitationRequiredToRegister }}</template>
			</MkInput>
			<MkInput v-model="username" :disabled="submitting" large :ariaLabel="i18n.ts.username" type="text" pattern="^[a-zA-Z0-9_]{1,20}$" :spellcheck="false" autocapitalize="none" autocomplete="username" required data-testid="signup-username" @input.capture="normalizeUsernameInput" @update:modelValue="onChangeUsername">
				<template #label>{{ i18n.ts.username }}</template>
				<template #caption>
					<div>{{ i18n.ts._communityLayout.setupUsername }}</div>
					<div role="status">
						<span v-if="usernameState === 'wait'" style="color: var(--MI_THEME-muted)"><MkLoading :em="true"/> {{ i18n.ts.checking }}</span>
						<span v-else-if="usernameState === 'ok'" style="color: var(--MI_THEME-success)"><i class="ti ti-check ti-fw" aria-hidden="true"></i> {{ i18n.ts.available }}</span>
						<span v-else-if="usernameState === 'unavailable'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._firstSteps.unavailable }}</span>
						<span v-else-if="usernameState === 'error'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._firstSteps.network }} <button type="button" class="_textButton" @click="onChangeUsername">{{ i18n.ts.retry }}</button></span>
						<span v-else-if="usernameState === 'invalid-format'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts.usernameInvalidFormat }}</span>
						<span v-else-if="usernameState === 'max-range'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts.tooLong }}</span>
					</div>
				</template>
			</MkInput>
			<MkInput v-if="instance.emailRequiredForSignup" v-model="email" :disabled="submitting" large :ariaLabel="i18n.ts.email" :debounce="450" autocomplete="email" autocapitalize="none" type="email" :spellcheck="false" required data-testid="signup-email" @input.capture="normalizeEmailInput" @change="onInputEmail" @update:modelValue="onChangeEmail">
				<template #label>{{ i18n.ts.email }}</template>
				<template #caption>
					<div role="status">
						<span v-if="!emailState">{{ i18n.ts._communityLayout.verificationHint }}</span>
						<span v-else-if="emailState === 'wait'" style="color: var(--MI_THEME-muted)"><MkLoading :em="true"/> {{ i18n.ts.checking }}</span>
						<span v-else-if="emailState === 'ok'" style="color: var(--MI_THEME-success)"><i class="ti ti-check ti-fw" aria-hidden="true"></i> {{ i18n.ts.available }}</span>
						<span v-else-if="emailState === 'unavailable:used'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._emailUnavailable.used }}</span>
						<span v-else-if="emailState === 'unavailable:format'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._emailUnavailable.format }}</span>
						<span v-else-if="emailState === 'unavailable:disposable'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._emailUnavailable.disposable }}</span>
						<span v-else-if="emailState === 'unavailable:banned'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._emailUnavailable.banned }}</span>
						<span v-else-if="emailState === 'unavailable:mx'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._emailUnavailable.mx }}</span>
						<span v-else-if="emailState === 'unavailable:smtp'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._emailUnavailable.smtp }}</span>
						<span v-else-if="emailState === 'unavailable'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts.unavailable }}</span>
						<span v-else-if="emailState === 'error'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts._firstSteps.network }} <button type="button" class="_textButton" @click="onChangeEmail">{{ i18n.ts.retry }}</button></span>
					</div>
				</template>
			</MkInput>
			<MkInput v-model="nickname" :disabled="submitting" large :ariaLabel="i18n.ts._communityLayout.signupNickname" type="text" autocomplete="nickname" data-testid="signup-nickname" @update:modelValue="invalidName = false">
				<template #label>{{ i18n.ts._communityLayout.signupNickname }}</template>
				<template #caption>
					<span v-if="invalidName || nameTooLong" role="alert" style="color: var(--MI_THEME-error)">{{ nameTooLong ? i18n.ts.tooLong : i18n.ts.yourNameContainsProhibitedWords }}</span>
					<span v-else>{{ i18n.ts._communityLayout.signupNicknameHint }}</span>
				</template>
			</MkInput>
			<MkInput v-model="password" :disabled="submitting" large :ariaLabel="i18n.ts._communityLayout.createPassword" type="password" autocomplete="new-password" required data-testid="signup-password" @update:modelValue="onChangePassword">
				<template #label>{{ i18n.ts._communityLayout.createPassword }}</template>
				<template #caption>
					<span v-if="passwordStrength == 'low'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts.weakPassword }}</span>
					<span v-if="passwordStrength == 'medium'" style="color: var(--MI_THEME-warn)"><i class="ti ti-check ti-fw" aria-hidden="true"></i> {{ i18n.ts.normalPassword }}</span>
					<span v-if="passwordStrength == 'high'" style="color: var(--MI_THEME-success)"><i class="ti ti-check ti-fw" aria-hidden="true"></i> {{ i18n.ts.strongPassword }}</span>
				</template>
			</MkInput>
			<MkInput v-model="retypedPassword" :disabled="submitting" large :ariaLabel="i18n.ts._communityLayout.repeatPassword" type="password" autocomplete="new-password" required data-testid="signup-password-retype">
				<template #label>{{ i18n.ts._communityLayout.repeatPassword }}</template>
				<template #caption>
					<span v-if="passwordRetypeState == 'match'" style="color: var(--MI_THEME-success)"><i class="ti ti-check ti-fw" aria-hidden="true"></i> {{ i18n.ts.passwordMatched }}</span>
					<span v-if="passwordRetypeState == 'not-match'" style="color: var(--MI_THEME-error)"><i class="ti ti-alert-triangle ti-fw" aria-hidden="true"></i> {{ i18n.ts.passwordNotMatched }}</span>
				</template>
			</MkInput>
			<MkCaptcha v-if="instance.enableHcaptcha" ref="hcaptcha" v-model="hCaptchaResponse" :class="$style.captcha" provider="hcaptcha" :sitekey="instance.hcaptchaSiteKey"/>
			<MkCaptcha v-if="instance.enableMcaptcha" ref="mcaptcha" v-model="mCaptchaResponse" :class="$style.captcha" provider="mcaptcha" :sitekey="instance.mcaptchaSiteKey" :instanceUrl="instance.mcaptchaInstanceUrl"/>
			<MkCaptcha v-if="instance.enableRecaptcha" ref="recaptcha" v-model="reCaptchaResponse" :class="$style.captcha" provider="recaptcha" :sitekey="instance.recaptchaSiteKey"/>
			<MkCaptcha v-if="instance.enableTurnstile" ref="turnstile" v-model="turnstileResponse" :class="[$style.captcha, $style.turnstile]" provider="turnstile" :sitekey="instance.turnstileSiteKey"/>
			<MkCaptcha v-if="instance.enableTestcaptcha" ref="testcaptcha" v-model="testcaptchaResponse" :class="$style.captcha" provider="testcaptcha" :sitekey="null"/>
			<MkButton type="submit" :disabled="shouldDisableSubmitting" large primary full rounded data-testid="signup-submit">
				<template v-if="submitting">
					<MkLoading :em="true" :colored="false"/>
				</template>
				<template v-else>{{ i18n.ts._communityLayout.register }}</template>
			</MkButton>
		</form>
	</div>
</div>
</template>

<script lang="ts" setup>
import { ref, computed, onBeforeUnmount } from 'vue';
import * as Misskey from 'misskey-js';
import * as config from '@@/js/config.js';
import MkButton from './MkButton.vue';
import { normalizeEmailInput, normalizeSigninIdentifier, signupIssue } from '@/utility/first-steps.js';
import MkInput from './MkInput.vue';
import type { Captcha } from '@/components/MkCaptcha.vue';
import MkCaptcha from '@/components/MkCaptcha.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { instance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import { login } from '@/accounts.js';
import { rememberSignupNote } from '@/utility/note-return.js';

const props = withDefaults(defineProps<{
	autoSet?: boolean;
}>(), {
	autoSet: false,
});

const emit = defineEmits<{
	(ev: 'signup', user: Misskey.entities.SignupResponse): void;
	(ev: 'signupEmailPending'): void;
}>();

const hcaptcha = ref<Captcha | undefined>();
const mcaptcha = ref<Captcha | undefined>();
const recaptcha = ref<Captcha | undefined>();
const turnstile = ref<Captcha | undefined>();
const testcaptcha = ref<Captcha | undefined>();

const username = ref<string>('');
const nickname = ref('');
const invalidName = ref(false);
const nameTooLong = computed(() => Array.from(nickname.value.trim()).length > 50);
const password = ref<string>('');
const retypedPassword = ref<string>('');
const invitationCode = ref<string>('');
const email = ref('');
const usernameState = ref<null | 'wait' | 'ok' | 'unavailable' | 'error' | 'invalid-format' | 'max-range'>(null);
const emailState = ref<null | 'wait' | 'ok' | 'unavailable:used' | 'unavailable:format' | 'unavailable:disposable' | 'unavailable:banned' | 'unavailable:mx' | 'unavailable:smtp' | 'unavailable' | 'error'>(null);
const passwordStrength = ref<'' | 'low' | 'medium' | 'high'>('');
const passwordRetypeState = computed(() => {
	if (!retypedPassword.value) return null;
	return password.value === retypedPassword.value ? 'match' : 'not-match';
});
const submitting = ref<boolean>(false);
defineExpose({ submitting });
const hCaptchaResponse = ref<string | null>(null);
const mCaptchaResponse = ref<string | null>(null);
const reCaptchaResponse = ref<string | null>(null);
const turnstileResponse = ref<string | null>(null);
const testcaptchaResponse = ref<string | null>(null);
let usernameAbortController: AbortController | null = null;
let emailAbortController: AbortController | null = null;

const shouldDisableSubmitting = computed((): boolean => {
	return submitting.value ||
		instance.enableHcaptcha && !hCaptchaResponse.value ||
		instance.enableMcaptcha && !mCaptchaResponse.value ||
		instance.enableRecaptcha && !reCaptchaResponse.value ||
		instance.enableTurnstile && !turnstileResponse.value ||
		instance.enableTestcaptcha && !testcaptchaResponse.value ||
		instance.emailRequiredForSignup && emailState.value !== 'ok' ||
		instance.disableRegistration && invitationCode.value.trim() === '' ||
		usernameState.value !== 'ok' || invalidName.value || nameTooLong.value ||
		passwordRetypeState.value !== 'match';
});

function getPasswordStrength(source: string): number {
	let strength = 0;
	let power = 0.018;

	// 英数字
	if (/[a-zA-Z]/.test(source) && /[0-9]/.test(source)) {
		power += 0.020;
	}

	// 大文字と小文字が混ざってたら
	if (/[a-z]/.test(source) && /[A-Z]/.test(source)) {
		power += 0.015;
	}

	// 記号が混ざってたら
	if (/[!\x22\#$%&@'()*+,-./_]/.test(source)) {
		power += 0.02;
	}

	strength = power * source.length;

	return Math.max(0, Math.min(1, strength));
}

let usernameTimer: number | undefined;
onBeforeUnmount(() => {
	window.clearTimeout(usernameTimer);
	usernameAbortController?.abort();
	emailAbortController?.abort();
});

// Normalize before MkInput reads the value, leaving composition and the caret intact.
function normalizeUsernameInput(event: Event): void {
	const field = event.target;
	if (!(field instanceof HTMLInputElement) || (event instanceof InputEvent && event.isComposing)) return;
	const normalized = normalizeSigninIdentifier(field.value);
	if (normalized === field.value) return;
	const { selectionStart, selectionEnd, selectionDirection } = field;
	// Width conversion preserves length. Only a stripped handle prefix or leading space moves the caret.
	const leading = field.value.length - field.value.trimStart().length + (field.value.trim().length - normalized.length);
	field.value = normalized;
	field.setSelectionRange(Math.max(0, (selectionStart ?? 0) - leading), Math.max(0, (selectionEnd ?? 0) - leading), selectionDirection ?? undefined);
}

function onChangeUsername(): void {
	window.clearTimeout(usernameTimer);
	// 前の値の問い合わせの結果で状態を上書きしないよう中断する
	usernameAbortController?.abort();
	usernameAbortController = null;

	if (username.value === '') {
		usernameState.value = null;
		return;
	}

	{
		const err =
			!username.value.match(/^[a-zA-Z0-9_]+$/) ? 'invalid-format' :
			username.value.length > 20 ? 'max-range' :
			null;

		if (err) {
			usernameState.value = err;
			return;
		}
	}

	usernameState.value = 'wait';
	const abortController = new AbortController();
	usernameAbortController = abortController;

	const candidate = username.value;
	usernameTimer = window.setTimeout(() => {
		const timer = window.setTimeout(() => {
			abortController.abort();
			usernameState.value = 'error';
		}, 15000);
		misskeyApi('username/available', {
			username: candidate,
		}, undefined, abortController.signal).then(result => {
			if (abortController.signal.aborted) return;
			usernameState.value = result.available ? 'ok' : 'unavailable';
		}).catch(() => {
			if (!abortController.signal.aborted) usernameState.value = 'error';
		}).finally(() => window.clearTimeout(timer));
		abortController.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
	}, 300);
}

// 入力欄は debounce されていて email が更新されるのは遅延後なので、
// それまでの間に前のアドレスの確認結果で送信できてしまわないよう、打鍵の時点で状態をクリアする
function onInputEmail(ev: Event): void {
	// type="email" は前後の空白を取り除くので、打鍵しても値が変わらないことがある。
	// その場合は update:modelValue が来ないので、状態を維持するか、クリア済みならここで確認し直す
	if ((ev.target as HTMLInputElement).value === email.value) {
		if (emailState.value === null) onChangeEmail();
		return;
	}

	emailAbortController?.abort();
	emailAbortController = null;
	emailState.value = null;
}

function onChangeEmail(): void {
	// 前の値の問い合わせの結果で状態を上書きしないよう中断する
	emailAbortController?.abort();
	emailAbortController = null;

	if (email.value === '') {
		emailState.value = null;
		return;
	}

	emailState.value = 'wait';
	const abortController = new AbortController();
	emailAbortController = abortController;

	const timer = window.setTimeout(() => {
		abortController.abort();
		emailState.value = 'error';
	}, 15000);
	misskeyApi('email-address/available', {
		emailAddress: email.value,
	}, undefined, abortController.signal).then(result => {
		if (abortController.signal.aborted) return;
		emailState.value = result.available ? 'ok' :
			result.reason === 'used' ? 'unavailable:used' :
			result.reason === 'format' ? 'unavailable:format' :
			result.reason === 'disposable' ? 'unavailable:disposable' :
			result.reason === 'banned' ? 'unavailable:banned' :
			result.reason === 'mx' ? 'unavailable:mx' :
			result.reason === 'smtp' ? 'unavailable:smtp' :
			'unavailable';
	}).catch(() => {
		if (!abortController.signal.aborted) emailState.value = 'error';
	}).finally(() => window.clearTimeout(timer));
	abortController.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
}

function onChangePassword(): void {
	if (password.value === '') {
		passwordStrength.value = '';
		return;
	}

	const strength = getPasswordStrength(password.value);
	passwordStrength.value = strength > 0.7 ? 'high' : strength > 0.3 ? 'medium' : 'low';
}

async function onSubmit(): Promise<void> {
	if (shouldDisableSubmitting.value) return;
	submitting.value = true;

	const signupPayload: Misskey.entities.SignupRequest = {
		name: nickname.value.trim() || undefined,
		username: username.value,
		password: password.value,
		emailAddress: email.value,
		invitationCode: invitationCode.value.trim(),
		'hcaptcha-response': hCaptchaResponse.value,
		'm-captcha-response': mCaptchaResponse.value,
		'g-recaptcha-response': reCaptchaResponse.value,
		'turnstile-response': turnstileResponse.value,
		'testcaptcha-response': testcaptchaResponse.value,
	};

	try {
		const res = await window.fetch(`${config.apiUrl}/signup`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Accept-Language': config.lang,
			},
			body: JSON.stringify(signupPayload),
			signal: AbortSignal.timeout?.(30000),
		}).catch(() => null);

		if (res?.status === 204) {
			if (props.autoSet) rememberSignupNote(signupPayload.username);
			os.alert({
				type: 'success',
				title: i18n.ts._signup.almostThere,
				text: i18n.tsx._signup.emailSent({ email: email.value }),
			});
			emit('signupEmailPending');
			return;
		}

		if (!res?.ok) {
			if (res?.status === 400) {
				const failure = await res.json().catch(() => null);
				const code = failure?.error?.code ?? failure?.message;
				invalidName.value = code === 'INVALID_NAME';
				if (typeof code === 'string' && /^(?:Error: )?(?:DUPLICATED|USED|DENIED)_USERNAME$/.test(code)) {
					usernameState.value = 'unavailable';
				}
			}
			onSignupApiError(res?.status);
			return;
		}

		const user = (await res.json().catch(() => null)) as Misskey.entities.SignupResponse | null;
		if (!user || typeof user.token !== 'string' || !user.token || typeof user.id !== 'string' || !user.id) {
			onSignupApiError();
			return;
		}

		emit('signup', user);
		if (props.autoSet) {
			await login(user.token).catch(() => os.alert({ type: 'error', text: i18n.ts.failedToFetchAccountInformation }));
		}
	} finally {
		submitting.value = false;
	}
}

function onSignupApiError(status?: number) {
	const issue = signupIssue(status, instance.disableRegistration);
	hcaptcha.value?.reset?.();
	mcaptcha.value?.reset?.();
	recaptcha.value?.reset?.();
	turnstile.value?.reset?.();
	testcaptcha.value?.reset?.();

	os.alert({
		type: 'error',
		text: usernameState.value === 'unavailable' ? i18n.ts._firstSteps.unavailable :
			invalidName.value ? i18n.ts.yourNameContainsProhibitedWords : issue === 'network' ? i18n.ts._communityLayout.networkFailure :
			issue === 'limit' ? i18n.ts.rateLimitExceeded : i18n.ts._firstSteps[issue],
	});
}
</script>

<style lang="scss" module>
.form {
	background: var(--MI_THEME-panel);
	min-height: 0;
}

.captcha {
	margin: 4px auto;
	max-width: 100%;
}

.turnstile {
	width: min(300px, 100%);

	@container (width < 300px) {
		width: 150px;
	}
}

.fields {
	padding: 16px var(--MI-authPadding, 20px) 4px;

	form {
		container-type: inline-size;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
	}
}

@media (max-width: 600px) {
	.fields {
		--MI-formHeight: 44px;
		--MI-formLabelGap: 3px;
		--MI-formCaptionGap: 4px;
		padding-top: 8px;
		line-height: 1.45;

		form {
			gap: 10px;
		}
	}
}
</style>
