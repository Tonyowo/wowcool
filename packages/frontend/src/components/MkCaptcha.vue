<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div>
	<div v-if="failed" role="alert">
		{{ i18n.ts._captcha._error._requestFailed.title }}
		<button type="button" class="_textButton" @click="load">{{ i18n.ts.retry }}</button>
	</div>
	<span v-else-if="!available" role="status">{{ i18n.ts.loading }}<MkEllipsis/></span>
	<div v-if="props.provider == 'mcaptcha'">
		<iframe
			v-if="mCaptchaIframeUrl != null"
			ref="mCaptchaIframe"
			:key="mCaptchaKey"
			:src="mCaptchaIframeUrl"
			:title="i18n.ts._captcha.verify"
			style="border: none; max-width: 320px; width: 100%; height: 100%; max-height: 80px;"
		></iframe>
	</div>
	<div v-if="props.provider == 'testcaptcha'" style="background: #eee; border: solid 1px #888; padding: 8px; color: #000; max-width: 320px; display: flex; gap: 10px; align-items: center; box-shadow: 2px 2px 6px #0004; border-radius: 4px;">
		<img src="/client-assets/testcaptcha.png" style="width: 60px; height: 60px; "/>
		<div v-if="testcaptchaPassed">
			<div style="color: green;">Test captcha passed!</div>
		</div>
		<div v-else>
			<div style="font-size: 13px; margin-bottom: 4px;">Type "ai-chan-kawaii" to pass captcha</div>
			<input v-model="testcaptchaInput" data-testid="testcaptcha-input"/>
			<button type="button" data-testid="testcaptcha-submit" @click="testcaptchaSubmit">Submit</button>
		</div>
	</div>
	<div v-else ref="captchaEl"></div>
</div>
</template>

<script lang="ts">
// APIs provided by Captcha services
// see: https://docs.hcaptcha.com/configuration/#javascript-api
// see: https://developers.google.com/recaptcha/docs/display?hl=ja
// see: https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/#explicitly-render-the-turnstile-widget
export type Captcha = {
	render(container: string | Node, options: {
		readonly [_ in 'sitekey' | 'theme' | 'type' | 'size' | 'tabindex' | 'callback' | 'expired' | 'expired-callback' | 'error-callback' | 'endpoint']?: unknown;
	}): string;
	remove(id: string): void;
	execute(id: string): void;
	reset(id?: string): void;
	getResponse(id: string): string;
};

export type CaptchaProvider = 'hcaptcha' | 'recaptcha' | 'turnstile' | 'mcaptcha' | 'testcaptcha';

type CaptchaContainer = {
	readonly [_ in CaptchaProvider]?: Captcha;
};

declare global {
	// Window を拡張してるため、空ではない
	// eslint-disable-next-line @typescript-eslint/no-empty-object-type
	interface Window extends CaptchaContainer { }
}

// Registration and sign-in may coexist in the same dialog. Share only the SDK.
const pendingScripts = new Map<string, Promise<void>>();

function loadScript(id: string, src: string, ready: () => boolean): Promise<void> {
	const pending = pendingScripts.get(id);
	if (pending) return pending;
	if (ready()) return Promise.resolve();

	const promise = new Promise<void>((resolve, reject) => {
		const script = window.document.getElementById(id) ?? Object.assign(window.document.createElement('script'), { async: true, id, src });
		const timeout = window.setTimeout(fail, 15000);
		let timer: number | undefined;

		function cleanup() {
			window.clearTimeout(timeout);
			window.clearTimeout(timer);
			script.removeEventListener('load', check);
			script.removeEventListener('error', fail);
		}

		function check() {
			// Some providers expose render() after the script load event.
			if (!ready()) {
				timer = window.setTimeout(check, 100);
				return;
			}
			cleanup();
			resolve();
		}

		function fail() {
			cleanup();
			script.remove();
			reject(new Error('Captcha SDK unavailable'));
		}

		script.addEventListener('load', check);
		script.addEventListener('error', fail);
		if (!script.isConnected) window.document.head.appendChild(script);
	}).finally(() => pendingScripts.delete(id));
	pendingScripts.set(id, promise);
	return promise;
}
</script>

<script lang="ts" setup>
import { ref, useTemplateRef, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { i18n } from '@/i18n.js';
import { store } from '@/store.js';

const props = defineProps<{
	provider: CaptchaProvider;
	sitekey: string | null; // null will show error on request
	secretKey?: string | null;
	instanceUrl?: string | null;
	modelValue?: string | null;
}>();

const emit = defineEmits<{
	(ev: 'update:modelValue', v: string | null): void;
}>();

const available = ref(false);
const failed = ref(false);
let generation = 0;
let visibilityObserver: ResizeObserver | undefined;

const captchaEl = useTemplateRef('captchaEl');
const captchaWidgetId = ref<string | undefined>(undefined);

const mCaptchaIframe = useTemplateRef('mCaptchaIframe');
const mCaptchaKey = ref(0);
const mCaptchaIframeUrl = computed(() => {
	if (props.provider === 'mcaptcha' && props.instanceUrl && props.sitekey) {
		const url = new URL('/widget', props.instanceUrl);
		url.searchParams.set('sitekey', props.sitekey);
		return url.toString();
	}
	return null;
});

const testcaptchaInput = ref('');
const testcaptchaPassed = ref(false);

const variable = computed(() => {
	switch (props.provider) {
		case 'hcaptcha': return 'hcaptcha';
		case 'recaptcha': return 'grecaptcha';
		case 'turnstile': return 'turnstile';
		case 'mcaptcha': return 'mcaptcha';
		case 'testcaptcha': return 'testcaptcha';
	}
});

const src = computed(() => {
	switch (props.provider) {
		case 'hcaptcha': return 'https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off';
		case 'recaptcha': return 'https://www.recaptcha.net/recaptcha/api.js?render=explicit';
		case 'turnstile': return 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
		case 'mcaptcha': return null;
		case 'testcaptcha': return null;
	}
});

function captcha(): Captcha | undefined {
	return (window as any)[variable.value];
}

watch(() => [props.instanceUrl, props.sitekey, props.secretKey], () => {
	callback(undefined);
	void load();
});

async function load() {
	const current = ++generation;
	clearWidget();
	failed.value = false;
	available.value = false;
	if (!src.value) {
		available.value = true;
		return;
	}
	try {
		const name = variable.value;
		await loadScript(`script-${props.provider}`, src.value, () => typeof (window as any)[name]?.render === 'function');
		if (current !== generation) return;
		available.value = true;
		await nextTick();
		if (current !== generation || !captchaEl.value) return;
		if (!captchaEl.value.getClientRects().length && typeof ResizeObserver !== 'undefined') {
			// v-show hides the inactive form. Do not initialise a zero-width widget.
			visibilityObserver = new ResizeObserver(() => {
				if (current !== generation || !captchaEl.value?.getClientRects().length) return;
				visibilityObserver?.disconnect();
				visibilityObserver = undefined;
				requestRender(current);
			});
			visibilityObserver.observe(captchaEl.value.closest('form') ?? captchaEl.value);
		} else {
			requestRender(current);
		}
	} catch {
		if (current === generation) showFailure();
	}
}

function showFailure() {
	failed.value = true;
	callback(undefined);
}

function reset() {
	const sdk = captcha();
	if (sdk?.reset && captchaWidgetId.value !== undefined) {
		try {
			sdk.reset(captchaWidgetId.value);
		} catch (error: unknown) {
			// ignore
			if (_DEV_) console.warn(error);
		}
	}

	testcaptchaPassed.value = false;
	testcaptchaInput.value = '';

	if (props.provider === 'mcaptcha') mCaptchaKey.value++;
}

function remove() {
	const sdk = captcha();
	if (sdk?.remove && captchaWidgetId.value !== undefined) {
		try {
			sdk.remove(captchaWidgetId.value);
		} catch (error: unknown) {
			if (_DEV_) console.warn(error);
		}
	}
	captchaWidgetId.value = undefined;
}

function requestRender(current: number) {
	const sdk = captcha();
	if (!sdk?.render || !captchaEl.value || !props.sitekey) {
		showFailure();
		return;
	}
	const elem = window.document.createElement('div');
	captchaEl.value.appendChild(elem);
	try {
		captchaWidgetId.value = sdk.render(elem, {
			sitekey: props.sitekey,
			...(props.provider === 'turnstile' && captchaEl.value.clientWidth < 300 ? { size: 'compact' } : {}),
			theme: store.s.darkMode ? 'dark' : 'light',
			callback: (token: string) => {
				if (current !== generation) return;
				failed.value = false;
				callback(token);
			},
			'expired-callback': () => {
				if (current === generation) callback(undefined);
			},
			'error-callback': () => {
				if (current === generation) showFailure();
			},
		});
	} catch {
		showFailure();
	}
}

function clearWidget() {
	visibilityObserver?.disconnect();
	visibilityObserver = undefined;
	testcaptchaPassed.value = false;
	testcaptchaInput.value = '';
	remove();

	if (captchaEl.value) {
		// レンダリング先のコンテナの中身を掃除し、フォームが増殖するのを抑止
		captchaEl.value.innerHTML = '';
	}
}

function callback(response?: string) {
	emit('update:modelValue', typeof response === 'string' ? response : null);
}

function onReceivedMessage(message: MessageEvent) {
	if (props.provider !== 'mcaptcha' || !props.instanceUrl || !mCaptchaIframe.value) return;
	if (message.source === mCaptchaIframe.value.contentWindow && message.origin === new URL(props.instanceUrl).origin && typeof message.data?.token === 'string') {
		callback(message.data.token);
	}
}

function testcaptchaSubmit() {
	testcaptchaPassed.value = testcaptchaInput.value === 'ai-chan-kawaii';
	callback(testcaptchaPassed.value ? 'testcaptcha-passed' : undefined);
	if (!testcaptchaPassed.value) testcaptchaInput.value = '';
}

onMounted(() => {
	if (props.provider === 'mcaptcha') window.addEventListener('message', onReceivedMessage);
	void load();
});

onBeforeUnmount(() => {
	generation++;
	window.removeEventListener('message', onReceivedMessage);
	clearWidget();
});

defineExpose({
	reset() {
		callback(undefined);
		reset();
	},
});

</script>
