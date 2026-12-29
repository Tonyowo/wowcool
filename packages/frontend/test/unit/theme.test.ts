/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, beforeEach, describe, test, vi } from 'vitest';
import tinycolor from 'tinycolor2';
import { compile, getBuiltinThemes, isLegacyTheme, resolveThemePair, themePairs } from '@@/js/theme.js';
import miLight from '@@/themes/l-light.json5';
import miVivid from '@@/themes/l-vivid.json5';
import light from '@@/themes/l-wowcool.json5';
import dark from '@@/themes/d-wowcool.json5';
import type { Theme } from '@@/js/theme.js';
import lightTheme from '@@/themes/_light.json5';
import darkTheme from '@@/themes/_dark.json5';

vi.mock('@/i18n.js', () => ({
	i18n: {
		ts: {
			_theme: {
				alreadyInstalled: 'already installed',
				invalid: 'invalid',
			},
		},
	},
	updateI18n: vi.fn(),
}));

vi.mock('@/os.js', () => ({
	alert: vi.fn(),
}));

const cloneTheme = <T>(value: T): T => structuredClone(value);

const createTheme = (base: 'light' | 'dark', options: {
	id: string;
	name: string;
	accent: string;
	bg: string;
	fg: string;
}): Theme => {
	const builtin = base === 'dark' ? darkTheme : lightTheme;

	return {
		id: options.id,
		name: options.name,
		author: 'tester',
		base,
		props: {
			...cloneTheme(builtin.props),
			accent: options.accent,
			bg: options.bg,
			fg: options.fg,
		},
	};
};

const primaryTheme = createTheme('light', {
	id: 'primary-theme',
	name: 'Primary Theme',
	accent: '#224488',
	bg: '#faf7f2',
	fg: '#1a1a1a',
});

const previewTheme = createTheme('dark', {
	id: 'preview-theme',
	name: 'Preview Theme',
	accent: '#55aa33',
	bg: '#101820',
	fg: '#f4f4f4',
});

const replacementTheme = createTheme('dark', {
	id: 'replacement-theme',
	name: 'Replacement Theme',
	accent: '#bb5500',
	bg: '#18110f',
	fg: '#f6e7df',
});

const loadThemeModule = async () => {
	vi.resetModules();
	return await import('@/theme.js');
};

const resetDocument = () => {
	window.localStorage.clear();
	document.head.innerHTML = '<meta name="theme-color" content="#000000">';
	document.documentElement.className = '';
	document.documentElement.removeAttribute('data-color-scheme');
	document.documentElement.removeAttribute('data-wowcool-theme');
	document.documentElement.style.cssText = '';
	Reflect.deleteProperty(document, 'startViewTransition');
	Object.defineProperty(document, 'visibilityState', {
		configurable: true,
		value: 'visible',
	});
};

describe('ThemeManager', () => {
	beforeEach(() => {
		resetDocument();
	});

	afterEach(() => {
		window.localStorage.clear();
	});

	test('refreshes saved wowcool palettes and isolates custom theme previews', async () => {
		const { themeManager } = await loadThemeModule();
		for (const theme of [light, dark]) {
			themeManager.updateTheme({ ...theme, props: { ...theme.props, primaryButton: '#123456' } });
			assert.isTrue(document.documentElement.hasAttribute('data-wowcool-theme'));
			assert.equal(document.documentElement.style.getPropertyValue('--MI_THEME-primaryButton'), 'rgb(6, 114, 181)');
			themeManager.previewTheme(previewTheme);
			assert.isFalse(document.documentElement.hasAttribute('data-wowcool-theme'));
			assert.equal(document.documentElement.style.getPropertyValue('--MI_THEME-primaryButton'), 'rgb(85, 170, 51)');
			themeManager.clearPreview();
		}
	});

	test('applies the theme without capturing navigation above the startup splash', async () => {
		const { themeManager } = await loadThemeModule();
		const splash = document.createElement('div');
		splash.id = 'splash';
		document.body.append(splash);
		const start = vi.fn();
		Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start });
		try {
			themeManager.updateTheme(primaryTheme);
			assert.strictEqual(start.mock.calls.length, 0);
			assert.strictEqual(document.documentElement.style.getPropertyValue('--MI_THEME-accent'), themeManager.currentCompiledTheme?.accent);
		} finally {
			splash.remove();
		}
	});

	test('通常テーマ適用後のプレビューは現在テーマのみを切り替え、キャッシュは保持する', async () => {
		const { themeManager, isPreviewMode } = await loadThemeModule();

		themeManager.updateTheme(primaryTheme);
		const cachedTheme = window.localStorage.getItem('theme');
		const cachedThemeId = window.localStorage.getItem('themeId');

		themeManager.previewTheme(previewTheme);

		assert.strictEqual(themeManager.theme?.id, primaryTheme.id);
		assert.strictEqual(themeManager.currentTheme?.id, previewTheme.id);
		assert.strictEqual(themeManager.currentThemeId, previewTheme.id);
		assert.strictEqual(themeManager.isPreviewMode, true);
		assert.strictEqual(isPreviewMode.value, true);
		assert.strictEqual(document.documentElement.dataset.colorScheme, 'dark');
		assert.strictEqual(document.documentElement.style.getPropertyValue('--MI_THEME-accent'), themeManager.currentCompiledTheme?.accent);
		assert.strictEqual(window.localStorage.getItem('theme'), cachedTheme);
		assert.strictEqual(window.localStorage.getItem('themeId'), cachedThemeId);
	});

	test('プレビュー解除で元のテーマと DOM 状態が復元される', async () => {
		const { themeManager, isPreviewMode } = await loadThemeModule();

		themeManager.updateTheme(primaryTheme);
		const originalCompiledThemeColor = themeManager.currentCompiledTheme?.htmlThemeColor;

		themeManager.previewTheme(previewTheme);
		const previewCompiledThemeColor = themeManager.currentCompiledTheme?.htmlThemeColor;
		assert.strictEqual(themeManager.currentTheme?.id, previewTheme.id);
		assert.notStrictEqual(previewCompiledThemeColor, originalCompiledThemeColor);

		themeManager.clearPreview();

		assert.strictEqual(themeManager.theme?.id, primaryTheme.id);
		assert.strictEqual(themeManager.currentTheme?.id, primaryTheme.id);
		assert.strictEqual(themeManager.currentCompiledTheme?.htmlThemeColor, originalCompiledThemeColor);
		assert.strictEqual(themeManager.isPreviewMode, false);
		assert.strictEqual(isPreviewMode.value, false);
		assert.strictEqual(document.documentElement.dataset.colorScheme, 'light');
		assert.strictEqual(document.documentElement.style.getPropertyValue('--MI_THEME-accent'), themeManager.currentCompiledTheme?.accent);
		assert.strictEqual(document.head.querySelector('meta[name="theme-color"]')?.getAttribute('content'), originalCompiledThemeColor);
		assert.strictEqual(window.localStorage.getItem('themeId'), primaryTheme.id);
	});

	test('プレビュー中に通常テーマを更新するとプレビューを抜けて新しい通常テーマが適用される', async () => {
		const { themeManager, isPreviewMode } = await loadThemeModule();

		themeManager.updateTheme(primaryTheme);
		themeManager.previewTheme(previewTheme);
		themeManager.updateTheme(replacementTheme);

		assert.strictEqual(themeManager.theme?.id, replacementTheme.id);
		assert.strictEqual(themeManager.currentTheme?.id, replacementTheme.id);
		assert.strictEqual(themeManager.isPreviewMode, false);
		assert.strictEqual(isPreviewMode.value, false);
		assert.strictEqual(document.documentElement.dataset.colorScheme, 'dark');
		assert.strictEqual(document.documentElement.style.getPropertyValue('--MI_THEME-accent'), themeManager.currentCompiledTheme?.accent);
		assert.strictEqual(window.localStorage.getItem('themeId'), replacementTheme.id);
	});

	test('themeChanging と themeChanged はプレビュー適用と復帰のたびに発火する', async () => {
		const { themeManager } = await loadThemeModule();
		const events: string[] = [];

		themeManager.on('themeChanging', () => {
			events.push('themeChanging');
		});
		themeManager.on('themeChanged', () => {
			events.push('themeChanged');
		});

		themeManager.updateTheme(primaryTheme);
		themeManager.previewTheme(previewTheme);
		themeManager.clearPreview();

		assert.deepStrictEqual(events, [
			'themeChanging',
			'themeChanged',
			'themeChanging',
			'themeChanged',
			'themeChanging',
			'themeChanged',
		]);
	});
});

test('wowcool defaults keep readable text and controls on both surfaces', () => {
	for (const [base, selected] of [[lightTheme, light], [darkTheme, dark]] as const) {
		const palette = compile({ ...selected, props: { ...base.props, ...selected.props } });
		for (const surface of ['panel', 'bg']) {
			for (const token of ['fg', 'muted', 'accent', 'renote', 'hashtag', 'link', 'love', 'saved', 'success', 'warn', 'error']) {
				assert.isAtLeast(tinycolor.readability(palette[token], palette[surface]), 4.5, selected.name + ' ' + token + '/' + surface);
			}
			assert.isAtLeast(tinycolor.readability(palette.inputBorder, palette[surface]), 3);
		}
		for (const key of ['renote', 'badge', 'link', 'hashtag', 'mention', 'navActive']) {
			assert.equal(palette[key], palette.accent, selected.name + ' ' + key);
		}
		assert.equal(palette.indicator, palette.error);
		assert.equal(palette.navIndicator, palette.indicator);
		assert.notEqual(palette.renote, palette.success);
		for (const fill of ['accent', 'buttonGradateA', 'buttonGradateB', 'indicator', 'renote', 'saved', 'love']) {
			assert.isAtLeast(tinycolor.readability(palette.fgOnAccent, palette[fill]), 4.5);
		}
		assert.isAtLeast(tinycolor.readability(palette.accent, palette.accentedBg), 4.5);
		assert.equal(tinycolor(palette.brand).toHexString(), '#1da1f2');
		assert.isAtLeast(tinycolor.readability(palette.primaryButtonFg, palette.primaryButton), 4.5);
		assert.equal(tinycolor(palette.primaryButtonFg).toHexString(), '#ffffff');
		assert.notEqual(palette.primaryButtonHover, palette.primaryButton);
		assert.isAtLeast(tinycolor.readability(palette.primaryButtonFg, palette.primaryButtonHover), 4.5);
		assert.isAtLeast(tinycolor.readability(palette.fg, palette.buttonBg), 4.5);
		assert.isAtLeast(tinycolor.readability(palette.fgOnError, palette.error), 4.5);
	}
});

test('wowcool uses red destructive actions with readable white labels in both modes', () => {
	for (const [base, selected] of [[lightTheme, light], [darkTheme, dark]] as const) {
		const palette = compile({ ...selected, props: { ...base.props, ...selected.props } });
		assert.equal(tinycolor(palette.dangerButton).toHexString(), '#d32f2f');
		assert.equal(tinycolor(palette.dangerButtonFg).toHexString(), '#ffffff');
		assert.notEqual(palette.dangerButton, palette.dangerButtonHover);
		for (const fill of [palette.dangerButton, palette.dangerButtonHover]) {
			assert.isAtLeast(tinycolor.readability(palette.dangerButtonFg, fill), 4.5);
		}
	}
});

test('wowcool guest colors survive compilation and keep the logo on white', () => {
	const day = compile({ ...light, props: { ...lightTheme.props, ...light.props } });
	const night = compile({ ...dark, props: { ...darkTheme.props, ...dark.props } });
	assert.equal(day.guestButton, day.brand);
	assert.equal(night.guestButton, night.primaryButton);
	assert.equal(night.wallpaperTint, day.wallpaperTint);
	for (const palette of [day, night]) {
		assert.equal(tinycolor(palette.logoSurface).toHexString(), '#ffffff');
		assert.isAtLeast(tinycolor.readability(palette.communityHeading, palette.panel), 4.5);
	}
});

test('warning text and achievement icons retain contrast across light and dark palettes', () => {
	for (const selected of [miLight, miVivid, light, dark]) {
		const base = selected.base === 'dark' ? darkTheme : lightTheme;
		const palette = compile({ ...selected, props: { ...base.props, ...selected.props } });
		assert.isAtLeast(tinycolor.readability(palette.warnText, palette.panel), 4.5, selected.name);
		assert.isAtLeast(tinycolor.readability(palette.fgOnSaved, palette.saved), 4.5, selected.name);
	}
});

test('custom themes inherit primary button colors without a wowcool override', () => {
	for (const base of [lightTheme, darkTheme]) {
		const palette = compile({ ...base, props: { ...base.props, accent: '#7623ab', fgOnAccent: '#fefefe', renote: '#229e82' } });
		assert.equal(tinycolor(palette.renote).toHexString(), '#229e82');
		assert.equal(palette.primaryButton, palette.accent);
		assert.equal(palette.dangerButton, palette.error);
		assert.equal(palette.dangerButtonFg, palette.fgOnError);
		assert.equal(palette.guestButton, palette.brand);
		assert.equal(palette.logoSurface, palette.panel);
		assert.notEqual(palette.primaryButtonHover, palette.primaryButton);
		assert.equal(palette.primaryButtonFg, palette.fgOnAccent);
	}
});

describe('wowcool legacy default migration', () => {
	test('updates both stored defaults without changing the installed theme', async () => {
		const { migrateSelectedTheme } = await import('@/preferences/theme-migration.js');
		for (const [key, id, theme] of [
			['lightTheme', 'twitterpurewhite', light],
			['darkTheme', 'twitterpuredark', dark],
		] as const) {
			const old = { ...theme, id };
			const updated = migrateSelectedTheme(key, old);
			assert.deepEqual(updated, theme);
			assert.notStrictEqual(updated, theme);
			assert.equal(old.id, id);
			assert.strictEqual(migrateSelectedTheme(key, updated), updated);
			assert.isNull(migrateSelectedTheme(key, null));
			const custom = { ...old, name: 'Twitter Pure Dark', id: 'custom' };
			assert.strictEqual(migrateSelectedTheme(key, custom), custom);
			assert.strictEqual(migrateSelectedTheme(key === 'lightTheme' ? 'darkTheme' : 'lightTheme', old), old);
		}
	});
});

test('wowcool offers five distinct readable palettes per mode and hides legacy choices', async () => {
	const choices = await getBuiltinThemes();
	assert.isTrue(isLegacyTheme(miLight));
	assert.isTrue(isLegacyTheme(miVivid));
	assert.equal(new Set(choices.map(t => t.id)).size, 10);
	for (const mode of ['light', 'dark']) {
		const group = choices.filter(t => t.base === mode);
		assert.lengthOf(group, 5);
		assert.equal(new Set(group.map(t => t.props.accent)).size, 5);
		for (const theme of group) {
			assert.isFalse(isLegacyTheme(theme));
			const base = mode === 'dark' ? darkTheme : lightTheme;
			const colors = compile({ ...theme, props: { ...base.props, ...theme.props } });
			assert.equal(tinycolor(colors.publishButtonFg).toHexString(), '#ffffff');
			for (const [foreground, surface] of [
				['switchOffFg', 'switchOffBg'], ['switchOnFg', 'switchOnBg'],
				...['switchOffBg', 'switchOnBg', 'inputBorder', 'focus'].flatMap(k => [[k, 'panel'], [k, 'bg']]),
			]) {
				assert.equal(tinycolor(colors[foreground]).getAlpha(), 1);
				assert.isAtLeast(tinycolor.readability(colors[foreground], colors[surface]), 3, theme.name + ' ' + foreground + '/' + surface);
			}
			for (const surface of [colors.publishButton, colors.publishButtonHover]) {
				assert.isAtLeast(tinycolor.readability(colors.publishButtonFg, surface), 4.5, theme.name + ' publish');
			}
			if (theme.id !== light.id && theme.id !== dark.id) {
				assert.equal(colors.brand, colors.accent);
				assert.equal(colors.wallpaperTint, tinycolor(light.props.brand).toRgbString());
			}
			for (const [text, surface] of [['fg', 'panel'], ['fg', 'bg'], ['muted', 'panel'], ['muted', 'bg'], ['muted', 'accentedBg'], ['muted', 'buttonBg'], ['accent', 'buttonHoverBg'], ['accent', 'panel'], ['accent', 'accentedBg'], ['link', 'panel'], ['link', 'bg'], ['fgOnAccent', 'accent'], ['primaryButtonFg', 'primaryButton'], ['primaryButtonFg', 'primaryButtonHover']]) {
				assert.isAtLeast(tinycolor.readability(colors[text], colors[surface]), 4.5, theme.name + ' ' + text);
			}
		}
	}
});

test('each color family stays paired across mode changes and legacy mismatches', () => {
	for (const pair of themePairs) {
		if (pair.light.id !== light.id) {
			assert.lengthOf(pair.light.name, 3);
			assert.equal(pair.light.name, pair.dark.name);
			assert.isAtLeast(tinycolor(pair.light.props.primaryButton).toHsl().l, 0.6);
		}
		const hue = (t: Theme) => tinycolor(t.props.accent).toHsl().h;
		assert.isBelow(Math.abs(hue(pair.light) - hue(pair.dark)), 10);
		for (const darkMode of [false, true]) {
			assert.strictEqual(resolveThemePair(pair.light, pair.dark, darkMode), pair);
			assert.strictEqual(resolveThemePair(null, pair.dark, darkMode), pair);
			assert.strictEqual(resolveThemePair(pair.light, null, darkMode), pair);
			assert.strictEqual(resolveThemePair(pair.light, dark, darkMode), darkMode ? themePairs[0] : pair);
		}
	}
	assert.strictEqual(resolveThemePair(miLight, null, false), themePairs[0]);
});
