<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.signinRoot" :aria-busy="waiting">
	<Transition
		mode="out-in"
		:enterActiveClass="$style.transition_enterActive"
		:leaveActiveClass="$style.transition_leaveActive"
		:enterFromClass="$style.transition_enterFrom"
		:leaveToClass="$style.transition_leaveTo"
	>
		<!-- 1. 外部サーバーへの転送・username入力・パスキー -->
		<XInput
			v-if="page === 'input'"
			key="input"
			ref="inputPageEl"
			:inert="waiting"
			:message="message"
			:openOnRemote="openOnRemote"
			:initialUsername="signinId"

			@recover="recoverPassword"
			@identifierSubmitted="onIdentifierSubmitted"
			@passkeyClick="onPasskeyLogin"
		/>

		<!-- 2. パスワード入力 -->
		<XPassword
			v-else-if="page === 'password'"
			key="password"
			ref="passwordPageEl"
			:inert="waiting"

			:user="userInfo"
			:identifier="signinId"
			:needCaptcha="needCaptcha"

			@recover="recoverPassword"
			@passwordSubmitted="onPasswordSubmitted"
		/>

		<!-- 3. ワンタイムパスワード -->
		<XTotp
			v-else-if="page === 'totp'"
			key="totp"
			:inert="waiting"

			@totpSubmitted="onTotpSubmitted"
		/>

		<!-- 4. パスキー -->
		<XPasskey
			v-else-if="page === 'passkey'"
			key="passkey"
			:inert="waiting"

			:credentialRequest="credentialRequest!"
			:isPerformingPasswordlessLogin="doingPasskeyFromInputPage"

			@done="onPasskeyDone"
			@retry="retryPasskey"
			@useTotp="onUseTotp"
		/>
	</Transition>
	<button v-if="page !== 'input'" type="button" class="_textButton" :class="$style.back" :disabled="waiting" data-testid="signin-back" @click="backToInput">
		{{ page === 'password' ? i18n.ts._communityLayout.switchAccount : i18n.ts._communityLayout.returnLogin }}
	</button>
	<div v-if="waiting" :class="$style.waitingRoot">
		<MkLoading/>
	</div>
</div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef } from 'vue';
import * as Misskey from 'misskey-js';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON, AuthenticationResponseJSON } from '@simplewebauthn/browser';
import type { OpenOnRemoteOptions } from '@/utility/please-login.js';
import type { PwResponse } from '@/components/MkSignin.password.vue';
import { misskeyApi } from '@/utility/misskey-api.js';
import { showSuspendedDialog } from '@/utility/show-suspended-dialog.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';

import XInput from '@/components/MkSignin.input.vue';
import XPassword from '@/components/MkSignin.password.vue';
import XTotp from '@/components/MkSignin.totp.vue';
import XPasskey from '@/components/MkSignin.passkey.vue';
import { login } from '@/accounts.js';

type SigninInputMode = 'username' | 'email';

const emit = defineEmits<{
	(ev: 'recover', trigger: HTMLButtonElement, email: string): void;
	(ev: 'login', v: Misskey.entities.SigninFlowResponse & { finished: true }): void;
}>();

const props = withDefaults(defineProps<{
	inlineRecovery?: boolean;
	autoSet?: boolean;
	message?: string,
	openOnRemote?: OpenOnRemoteOptions,
	initialUsername?: string;
}>(), {
	autoSet: false,
	message: '',
	openOnRemote: undefined,
	initialUsername: undefined,
});

const page = ref<'input' | 'password' | 'totp' | 'passkey'>('input');
let recovering = false;

async function recoverPassword(trigger: HTMLButtonElement, identifier = signinId.value) {
	const email = /^[^@\s]+@[^@\s]+$/u.test(identifier.trim()) ? identifier.trim() : '';
	if (props.inlineRecovery) {
		emit('recover', trigger, email);
		return;
	}
	if (recovering) return;
	recovering = true;
	try {
		const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkForgotPassword.vue').then(x => x.default), { initialEmail: email }, {
			closed: () => {
				recovering = false;
				dispose();
				void nextTick(() => trigger.focus({ preventScroll: true }));
			},
		});
	} catch (err) {
		recovering = false;
		throw err;
	}
}

const waiting = ref(false);
defineExpose({ waiting, page });

const inputPageEl = useTemplateRef('inputPageEl');
const passwordPageEl = useTemplateRef('passwordPageEl');
const needCaptcha = ref(false);

const userInfo = ref<null | Misskey.entities.SigninFlowUser>(null);
const signinId = ref(props.initialUsername ?? '');
const signinMode = ref<SigninInputMode>(props.initialUsername?.includes('@') ? 'email' : 'username');
const password = ref('');
let disposed = false;

function backToInput() {
	if (waiting.value) return;
	page.value = 'input';
	password.value = '';
	userInfo.value = null;
	needCaptcha.value = false;
	credentialRequest.value = null;
	passkeyContext.value = '';
	doingPasskeyFromInputPage.value = false;
}

//#region Passkey Passwordless
const credentialRequest = shallowRef<PublicKeyCredentialRequestOptionsJSON | null>(null);
const passkeyContext = ref('');
const doingPasskeyFromInputPage = ref(false);

function onPasskeyLogin(identifier: string): void {
	if (waiting.value || page.value !== 'input' || !browserSupportsWebAuthn()) return;
	signinId.value = identifier;
	requestPasswordlessChallenge();
}

function requestPasswordlessChallenge() {
	doingPasskeyFromInputPage.value = true;
	waiting.value = true;
	misskeyApi('signin-with-passkey', {}, undefined, AbortSignal.timeout?.(20000))
		.then((res) => {
			if (disposed) return;
			if (!res?.context || !res.option?.challenge) throw new Error('Missing passkey challenge');
			passkeyContext.value = res.context;
			credentialRequest.value = res.option;
			page.value = 'passkey';
			waiting.value = false;
		})
		.catch(onSigninApiError);
}

function retryPasskey() {
	if (waiting.value || page.value !== 'passkey') return;
	// Challenges expire and verification consumes them even if its response is lost.
	if (doingPasskeyFromInputPage.value) {
		requestPasswordlessChallenge();
	} else {
		waiting.value = true;
		void tryLogin({ username: signinId.value, password: password.value });
	}
}

function onPasskeyDone(credential: AuthenticationResponseJSON): void {
	if (waiting.value || page.value !== 'passkey') return;
	waiting.value = true;

	if (doingPasskeyFromInputPage.value) {
		misskeyApi('signin-with-passkey', {
			credential: credential,
			context: passkeyContext.value,
		}, undefined, AbortSignal.timeout?.(20000)).then((res) => {
			if (disposed) return;
			if (res.signinResponse == null) {
				onSigninApiError();
				return;
			}
			return onLoginSucceeded(res.signinResponse);
		}).catch(onSigninApiError);
	} else if (signinId.value !== '') {
		tryLogin({
			username: signinId.value,
			password: password.value,
			credential: credential,
		});
	}
}

function onUseTotp(): void {
	if (waiting.value || page.value !== 'passkey') return;
	page.value = 'totp';
}
//#endregion

async function onIdentifierSubmitted({ identifier, mode, password: enteredPassword }: { identifier: string; mode: SigninInputMode; password?: string }) {
	if (waiting.value || page.value !== 'input') return;
	password.value = enteredPassword ?? '';
	waiting.value = true;
	signinId.value = identifier;
	signinMode.value = mode;
	userInfo.value = null;

	await tryLogin({
		username: identifier,
		password: enteredPassword,
	});
}

async function onPasswordSubmitted(pw: PwResponse) {
	if (waiting.value || page.value !== 'password') return;
	waiting.value = true;
	password.value = pw.password;

	if (signinId.value === '') {
		await os.alert({
			type: 'error',
			title: i18n.ts.noSuchUser,
			text: i18n.ts.signinFailed,
		});
		waiting.value = false;
		return;
	} else {
		await tryLogin({
			username: signinId.value,
			password: pw.password,
			'hcaptcha-response': pw.captcha.hCaptchaResponse,
			'm-captcha-response': pw.captcha.mCaptchaResponse,
			'g-recaptcha-response': pw.captcha.reCaptchaResponse,
			'turnstile-response': pw.captcha.turnstileResponse,
			'testcaptcha-response': pw.captcha.testcaptchaResponse,
		});
	}
}

async function onTotpSubmitted(token: string) {
	if (waiting.value || page.value !== 'totp') return;
	waiting.value = true;

	if (signinId.value === '') {
		await os.alert({
			type: 'error',
			title: i18n.ts.noSuchUser,
			text: i18n.ts.signinFailed,
		});
		waiting.value = false;
		return;
	} else {
		await tryLogin({
			username: signinId.value,
			password: password.value,
			token,
		});
	}
}

async function tryLogin(req: Partial<Misskey.entities.SigninFlowRequest>): Promise<Misskey.entities.SigninFlowResponse | null> {
	const _req = {
		username: req.username ?? signinId.value,
		...req,
	};

	function assertIsSigninFlowRequest(x: Partial<Misskey.entities.SigninFlowRequest>): x is Misskey.entities.SigninFlowRequest {
		return x.username != null;
	}

	if (!assertIsSigninFlowRequest(_req)) {
		throw new Error('Invalid request');
	}

	return await misskeyApi('signin-flow', _req, undefined, AbortSignal.timeout?.(20000)).then(async (res) => {
		if (disposed) return null;
		if (res.finished) {
			await onLoginSucceeded(res);
		} else {
			userInfo.value = res.user;
			switch (res.next) {
				case 'captcha': {
					needCaptcha.value = true;
					page.value = 'password';
					break;
				}
				case 'password': {
					needCaptcha.value = false;
					page.value = 'password';
					break;
				}
				case 'totp': {
					page.value = 'totp';
					break;
				}
				case 'passkey': {
					if (browserSupportsWebAuthn()) {
						if (!res.authRequest?.challenge) throw new Error('Missing second-factor challenge');
						credentialRequest.value = res.authRequest;
						page.value = 'passkey';
					} else {
						page.value = 'totp';
					}
					break;
				}
			}

			passwordPageEl.value?.resetCaptcha();
			// A browser can complete the prompt as soon as the passkey panel mounts.
			waiting.value = false;
		}
		return res;
	}).catch((err) => {
		onSigninApiError(err);
		return null;
	});
}

async function onLoginSucceeded(res: Misskey.entities.SigninFlowResponse & { finished: true }) {
	// Keep the form and the selected post alive until account lookup and persistence succeed.
	if (props.autoSet) {
		if (!res.i) throw new Error('Missing signin response');
		if (await login(res.i) === false) {
			waiting.value = false;
			backToInput();
			return;
		}
	}
	if (!disposed) emit('login', res);
}

function showSigninIdentifierNotFoundError(): void {
	os.alert({
		type: 'error',
		title: i18n.ts.signinAccountNotFoundTitle,
		text: signinMode.value === 'email' ? i18n.ts.signinEmailNotFound : i18n.ts.signinUsernameNotFound,
	});
}

function onSigninApiError(err?: any): void {
	if (disposed) return;
	const id = err?.id ?? null;

	switch (id) {
		case '6cc579cc-885d-43d8-95c2-b8c7fc963280': {
			showSigninIdentifierNotFoundError();
			break;
		}
		case '932c904e-9460-45b7-9ce6-7ed33be7eb2c': {
			// This code is also returned for passkey failures. Only reset a rejected, visible password.
			const form = page.value === 'password' ? passwordPageEl.value : inputPageEl.value;
			if (form && password.value && !doingPasskeyFromInputPage.value) {
				password.value = '';
				passwordPageEl.value?.resetCaptcha();
				waiting.value = false;
				form.rejectPassword();
				return;
			}
			os.alert({
				type: 'error',
				title: i18n.ts.loginFailed,
				text: doingPasskeyFromInputPage.value ? i18n.ts.passkeyVerificationFailed : i18n.ts.incorrectPassword,
			});
			break;
		}
		case 'e03a5f46-d309-4865-9b69-56282d94e1eb': {
			showSuspendedDialog();
			break;
		}
		case '22d05606-fbcf-421a-a2db-b32610dcfd1b': {
			password.value = '';
			page.value = 'input';
			os.alert({
				type: 'error',
				title: i18n.ts.loginFailed,
				text: Number.isFinite(err.retryAfter) && err.retryAfter > 0
					? i18n.tsx._communityContent.loginRetry({ seconds: err.retryAfter })
					: i18n.ts.rateLimitExceeded,
			});
			break;
		}
		case 'cdf1235b-ac71-46d4-a3a6-84ccce48df6f': {
			os.alert({
				type: 'error',
				title: i18n.ts.loginFailed,
				text: i18n.ts.incorrectTotp,
			});
			break;
		}
		case '36b96a7d-b547-412d-aeed-2d611cdc8cdc': {
			os.alert({
				type: 'error',
				title: i18n.ts.loginFailed,
				text: i18n.ts.unknownWebAuthnKey,
			});
			break;
		}
		case '2d16e51c-007b-4edd-afd2-f7dd02c947f6':
		case '93b86c4b-72f9-40eb-9815-798928603d1e':
		case 'b18c89a7-5b5e-4cec-bb5b-0419f332d430': {
			os.alert({
				type: 'error',
				title: i18n.ts.loginFailed,
				text: i18n.ts.passkeyVerificationFailed,
			});
			break;
		}
		case '2d84773e-f7b7-4d0b-8f72-bb69b584c912': {
			os.alert({
				type: 'error',
				title: i18n.ts.loginFailed,
				text: i18n.ts.passkeyVerificationSucceededButPasswordlessLoginDisabled,
			});
			break;
		}
		default: {
			const networkFailure = err instanceof TypeError || err?.name === 'TimeoutError' || err?.name === 'AbortError';
			os.alert({
				type: 'error',
				title: i18n.ts.loginFailed,
				text: networkFailure ? i18n.ts._communityLayout.networkFailure : i18n.ts.tryAgain,
			});
		}
	}

	if (doingPasskeyFromInputPage.value === true) {
		doingPasskeyFromInputPage.value = false;
		page.value = 'input';
		password.value = '';
	}
	passwordPageEl.value?.resetCaptcha();
	nextTick(() => {
		waiting.value = false;
	});
}

onBeforeUnmount(() => {
	disposed = true;
	signinId.value = '';
	password.value = '';
	needCaptcha.value = false;
	userInfo.value = null;
});
</script>

<style lang="scss" module>
.transition_enterActive,
.transition_leaveActive {
	transition: opacity var(--MI-motionFast) var(--MI-motionEase), transform var(--MI-motionFast) var(--MI-motionEase);
}
.transition_enterFrom {
	opacity: 0;
	transform: translateY(5px);
}
.transition_leaveTo {
	opacity: 0;
	transform: translateY(-5px);
}

.signinRoot {
	overflow-x: hidden;
	overflow-x: clip;

	position: relative;
}

.back {
	display: block;
	margin: 4px auto 0;
	min-height: 44px;
}

.waitingRoot {
	position: absolute;
	top: 0;
	left: 0;
	width: 100%;
	height: 100%;
	background-color: color-mix(in srgb, var(--MI_THEME-panel), transparent 50%);
	display: flex;
	justify-content: center;
	align-items: center;
	z-index: 1;
}
</style>
