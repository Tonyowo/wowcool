/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { startPulse } from '@/utility/community-pulse.js';
import { watch, version as vueVersion } from 'vue';
import { compareVersions } from 'compare-versions';
import { version, lang, isSafeMode } from '@@/js/config.js';
import defaultLightTheme from '@@/themes/l-wowcool.json5';
import defaultDarkTheme from '@@/themes/d-wowcool.json5';
import { storeBootloaderErrors } from '@@/js/store-boot-errors';
import type { App } from 'vue';
import widgets from '@/widgets/index.js';
import directives from '@/directives/index.js';
import components from '@/components/index.js';
import { activeThemePair, initializeThemeMode, themeManager } from '@/theme.js';
import { isDeviceDarkmode } from '@/utility/is-device-darkmode.js';
import { i18n } from '@/i18n.js';
import { refreshCurrentAccount, login } from '@/accounts.js';
import { store } from '@/store.js';
import { fetchInstance, instance } from '@/instance.js';
import { updateDeviceKind } from '@/utility/device-kind.js';
import { reloadChannel } from '@/utility/unison-reload.js';
import { getUrlWithoutLoginId } from '@/utility/login-id.js';
import { getAccountFromId } from '@/utility/get-account-from-id.js';
import { deckStore } from '@/ui/deck/deck-store.js';
import { analytics, initAnalytics } from '@/analytics.js';
import { miLocalStorage } from '@/local-storage.js';
import { fetchCustomEmojis } from '@/custom-emojis.js';
import { migrateSelectedTheme } from '@/preferences/theme-migration.js';
import { prefer } from '@/preferences.js';
import { mediaSession } from '@/utility/media-session.js';
import { $i } from '@/i.js';
import { launchPlugins } from '@/plugin.js';
import { initTelemetry } from '@/telemetry.js';
import { onAppResume } from '@/utility/app-resume.js';
import { accountSessionChanged } from '@/utility/account-session.js';

export async function common(createVue: () => Promise<App<Element>>) {
	console.info(`Misskey v${version}`);

	if (_DEV_) {
		console.warn('Development mode!!!');

		console.info(`vue ${vueVersion}`);

		window.addEventListener('error', event => {
			console.error(event);
			/*
			alert({
				type: 'error',
				title: 'DEV: Unhandled error',
				text: event.message
			});
			*/
		});

		window.addEventListener('unhandledrejection', event => {
			console.error(event);
			/*
			alert({
				type: 'error',
				title: 'DEV: Unhandled promise rejection',
				text: event.reason
			});
			*/
		});
	}

	let isClientUpdated = false;

	//#region クライアントが更新されたかチェック
	const lastVersion = miLocalStorage.getItem('lastVersion');
	if (lastVersion !== version) {
		miLocalStorage.setItem('lastVersion', version);

		try { // 変なバージョン文字列来るとcompareVersionsでエラーになるため
			if (lastVersion != null && compareVersions(version, lastVersion) === 1) {
				isClientUpdated = true;
			}
		} catch (err) { /* empty */ }
	}
	//#endregion

	//#region Detect language & fetch translations
	storeBootloaderErrors({ ...i18n.ts._bootErrors, reload: i18n.ts.reload });

	if (import.meta.hot) {
		import.meta.hot.on('locale-update', async (updatedLang: string) => {
			console.info(`Locale updated: ${updatedLang}`);
			if (updatedLang === lang) {
				await new Promise(resolve => {
					window.setTimeout(resolve, 500);
				});
				// fetch with cache: 'no-store' to ensure the latest locale is fetched
				await window.fetch(`/assets/locales/${lang}.${version}.json`, { cache: 'no-store' }).then(async res => res.status === 200 && await res.text());
				window.location.reload();
			}
		});
	}
	//#endregion

	// タッチデバイスでCSSの:hoverを機能させる
	window.document.addEventListener('touchend', () => {}, { passive: true });

	// URLに#pswpを含む場合は取り除く
	if (window.location.hash === '#pswp') {
		window.history.replaceState(null, '', window.location.href.replace('#pswp', ''));
	}

	// 一斉リロード
	reloadChannel.addEventListener('message', path => {
		if (path.data !== null) window.location.href = path.data;
		else window.location.reload();
	});

	// BroadcastChannel covers normal account switches. The storage event also
	// protects sleeping or restored tabs when that message was not delivered.
	const accountSnapshot = miLocalStorage.getItem('account');
	window.addEventListener('storage', event => {
		if ((event.key !== 'account' && event.key !== null) || !accountSessionChanged(accountSnapshot, event.key === null ? null : event.newValue)) return;
		window.location.reload();
	});

	// A page restored from Safari's back-forward cache may have missed both events.
	function checkSession() {
		if (!window.document.hidden && accountSessionChanged(accountSnapshot, miLocalStorage.getItem('account'))) window.location.reload();
	}

	window.addEventListener('pageshow', event => {
		if (event.persisted) checkSession();
	});
	window.document.addEventListener('visibilitychange', checkSession);
	let renewedAt = 0;
	let pending: Promise<void> | null = null;

	function renewMedia() {
		if (pending || accountSessionChanged(accountSnapshot, miLocalStorage.getItem('account')) || Date.now() - renewedAt < 240000) return pending;
		pending = mediaSession($i?.token).then(ok => {
			if (ok) renewedAt = Date.now();
			pending = null;
		});
		return pending;
	}

	const mediaReady = renewMedia();
	if ($i?.token) {
		onAppResume(() => {
			void refreshCurrentAccount(true);
			void renewMedia();
		});
		window.addEventListener('online', () => { void renewMedia(); });
		window.setInterval(() => {
			if (!window.document.hidden) void renewMedia();
		}, 60000);
	}

	//#region Set lang attr
	const html = window.document.documentElement;
	html.setAttribute('lang', lang);
	//#endregion

	await store.ready;
	await deckStore.ready;

	// Warm only our own attachment host. Do not request a file or infer
	// third-party hosts from a post. Skip touch-first devices, where the extra
	// connection showed no consistent benefit in mobile tests.
	if ($i?.token && window.location.origin === 'https://wowcool.moe' && window.location.pathname === '/' &&
		window.matchMedia('(min-width: 960px) and (pointer: fine)').matches &&
		!prefer.s.dataSaver.media && !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) {
		const link = window.document.createElement('link');
		link.rel = 'preconnect';
		link.href = 'https://cdn.wowcool.moe';
		window.document.head.appendChild(link);
	}

	// The guest entrance has its own retry screen. A failed bootstrap refresh
	// should neither reject in the background nor initialise analytics with incomplete metadata.
	const fetchInstanceMetaPromise = fetchInstance().catch(() => null);

	void fetchInstanceMetaPromise.then(meta => {
		if (meta) miLocalStorage.setItem('v', meta.version);
	});

	//#region loginId
	const params = new URLSearchParams(window.location.search);
	const loginId = params.get('loginId');

	if (loginId) {
		const target = getUrlWithoutLoginId(window.location.href);

		if (!$i || $i.id !== loginId) {
			const account = await getAccountFromId(loginId);
			if (account) {
				await login(account.token, target);
			}
		}

		window.history.replaceState({ misskey: 'loginId' }, '', target);
	}
	//#endregion

	//#region Sync dark mode
	if (prefer.s.syncDeviceDarkMode) {
		store.set('darkMode', isDeviceDarkmode());
	}

	window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (mql) => {
		if (prefer.s.syncDeviceDarkMode) {
			store.set('darkMode', mql.matches);
		}
	});
	//#endregion

	if (!isSafeMode) {
		// TODO: instance.defaultLightTheme/instance.defaultDarkThemeが不正な形式だった場合のケア
		if (prefer.s.lightTheme == null && instance.defaultLightTheme != null) prefer.commit('lightTheme', migrateSelectedTheme('lightTheme', JSON.parse(instance.defaultLightTheme)));
		if (prefer.s.darkTheme == null && instance.defaultDarkTheme != null) prefer.commit('darkTheme', migrateSelectedTheme('darkTheme', JSON.parse(instance.defaultDarkTheme)));
	}

	// NOTE: この処理は必ずクライアント更新チェック処理より後に来ること(テーマ再構築のため)
	// NOTE: この処理は必ずダークモード判定処理より後に来ること(初回のテーマ適用のため)
	// NOTE: この処理は必ずサーバーテーマ適用処理より後に来ること(二重発火を防ぐため)
	// see: https://github.com/misskey-dev/misskey/issues/16562
	initializeThemeMode(store.s.darkMode);
	watch(() => {
		if (isSafeMode) return store.r.darkMode.value ? defaultDarkTheme : defaultLightTheme;
		return store.r.darkMode.value ? activeThemePair.value.dark : activeThemePair.value.light;
	}, theme => themeManager.updateTheme(theme), { immediate: true });

	window.document.documentElement.dataset.colorScheme = store.s.darkMode ? 'dark' : 'light';

	watch(prefer.r.overridedDeviceKind, (kind) => {
		updateDeviceKind(kind);
	}, { immediate: true });

	watch(prefer.r.animation, enabled => {
		html.style.setProperty('--MI-indicator-blink-iterations', enabled ? 'infinite' : '0');
	}, { immediate: true });

	watch(prefer.r.useBlurEffectForModal, v => {
		window.document.documentElement.style.setProperty('--MI-modalBgFilter', v ? 'blur(4px)' : 'none');
	}, { immediate: true });

	watch(prefer.r.useBlurEffect, v => {
		if (v) {
			window.document.documentElement.style.removeProperty('--MI-blur');
		} else {
			window.document.documentElement.style.setProperty('--MI-blur', 'none');
		}
	}, { immediate: true });

	// Keep screen on
	const onVisibilityChange = () => window.document.addEventListener('visibilitychange', () => {
		if (window.document.visibilityState === 'visible') {
			void navigator.wakeLock.request('screen').catch(() => undefined);
		}
	});
	if (prefer.s.keepScreenOn && 'wakeLock' in navigator) {
		navigator.wakeLock.request('screen')
			.then(onVisibilityChange)
			.catch(() => {
				// On WebKit-based browsers, user activation is required to send wake lock request
				// https://webkit.org/blog/13862/the-user-activation-api/
				window.document.addEventListener(
					'click',
					() => navigator.wakeLock.request('screen').then(onVisibilityChange).catch(() => undefined),
					{ once: true },
				);
			});
	}

	if (prefer.s.makeEveryTextElementsSelectable) {
		window.document.documentElement.classList.add('forceSelectableAll');
	}

	//#region Fetch user
	if ($i && $i.token) {
		if (_DEV_) {
			console.log('account cache found. refreshing...');
		}

		refreshCurrentAccount();
	}
	//#endregion

	// Emoji consumers react to the catalogue arriving after the first render.
	void fetchCustomEmojis().catch(() => undefined);

	// analytics
	void fetchInstanceMetaPromise.then(async meta => {
		if (!meta) return;
		await initAnalytics(meta);

		if ($i) {
			analytics.identify($i.id);
		}

		analytics.page({
			path: window.location.pathname,
		});
	});

	// Download the UI while renewing the media session, but never mount
	// components or start their attachment requests before renewal settles.
	const [app] = await Promise.all([createVue(), mediaReady]);

	if (_DEV_) {
		app.config.performance = true;
	}

	widgets(app);
	directives(app);
	components(app);

	// https://github.com/misskey-dev/misskey/pull/8575#issuecomment-1114239210
	// なぜか2回実行されることがあるため、mountするdivを1つに制限する
	const rootEl = ((): HTMLElement => {
		const MISSKEY_MOUNT_DIV_ID = 'misskey_app';

		const currentRoot = window.document.getElementById(MISSKEY_MOUNT_DIV_ID);

		if (currentRoot) {
			console.warn('multiple import detected');
			return currentRoot;
		}

		const root = window.document.createElement('div');
		root.id = MISSKEY_MOUNT_DIV_ID;
		window.document.body.appendChild(root);
		return root;
	})();

	await initTelemetry(instance, app);

	try {
		await launchPlugins();
	} catch (error) {
		console.error('Failed to launch plugins:', error);
	}

	app.mount(rootEl);
	startPulse();

	// boot.jsのやつを解除
	window.onerror = null;
	window.onunhandledrejection = null;

	removeSplash();

	//#region Self-XSS 対策メッセージ
	if (!_DEV_) {
		console.log(
			`%c${i18n.ts._selfXssPrevention.warning}`,
			'color: #f00; background-color: #ff0; font-size: 36px; padding: 4px;',
		);
		console.log(
			`%c${i18n.ts._selfXssPrevention.title}`,
			'color: #f00; font-weight: 900; font-family: "Hiragino Sans W9", "Hiragino Kaku Gothic ProN", sans-serif; font-size: 24px;',
		);
		console.log(
			`%c${i18n.ts._selfXssPrevention.description1}`,
			'font-size: 16px; font-weight: 700;',
		);
		console.log(
			`%c${i18n.ts._selfXssPrevention.description2}`,
			'font-size: 16px;',
			'font-size: 20px; font-weight: 700; color: #f00;',
		);
		console.log(i18n.tsx._selfXssPrevention.description3({ link: 'https://misskey-hub.net/docs/for-users/resources/self-xss/' }));
	}
	//#endregion

	return {
		isClientUpdated,
		lastVersion,
		app,
	};
}

function removeSplash() {
	const splash = window.document.getElementById('splash');
	if (!splash) return;

	function dismiss() {
		if (!splash) return;
		splash.style.opacity = '0';
		splash.style.pointerEvents = 'none';
		window.setTimeout(() => splash.remove(), 500);
	}

	// Never hold a ready page behind the splash just to finish its animation.
	// Keep the existing fade and allow a nearly complete rebound to settle.
	const rebound = splash.querySelector('#splashIcon')?.getAnimations?.()
		.find(animation => 'animationName' in animation && animation.animationName === 'splashSettle');
	const remaining = Number(rebound?.effect?.getComputedTiming().endTime) - Number(rebound?.currentTime);
	if (!splash.classList.contains('withNote') && remaining > 0 && remaining <= 120) {
		window.setTimeout(dismiss, remaining);
	} else {
		dismiss();
	}
}
