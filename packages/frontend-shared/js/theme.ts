/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import tinycolor from 'tinycolor2';
import day from '@@/themes/l-wowcool.json5';
import night from '@@/themes/d-wowcool.json5';
import lightTheme from '@@/themes/_light.json5';
import type { BundledTheme } from 'shiki/themes';

export type Theme = {
	id: string;
	name: string;
	author: string;
	desc?: string;
	base?: 'dark' | 'light';
	kind?: 'dark' | 'light'; // legacy
	props: Record<string, string>;
	codeHighlighter?: {
		base: BundledTheme;
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		overrides?: Record<string, any>;
	} | {
		base: '_none_';
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		overrides: Record<string, any>;
	};
};

export type CompiledTheme = Record<string, string>;

const MAX_THEME_REFERENCE_DEPTH = 8;

export const themeProps = Object.keys(lightTheme.props).filter(key => !key.startsWith('X'));

function palette(base: Theme, id: string, name: string, colors: Record<string, string>): Theme {
	return { ...base, id, name, props: { ...base.props, brand: '@accent', wallpaperTint: base.props.brand, guestButton: '@primaryButton', publishButtonFg: '#FFFFFF', publishButtonHover: ':darken<6<@publishButton', ...colors } };
}

export const themePairs = [
	{ light: day, dark: night },
	{
		light: palette(day, '6ab078b1-85ce-46e1-830c-6c2f05720a3c', '樱花粉', {
			bg: '#FFF5FA', panel: '#FFFFFF',
			fg: '#393341', muted: '#746575',
			accent: '#BF326E', accentedBg: '#FFE6F2',
			divider: '#F3DCE8', inputBorder: '#B57094',
			publishButton: '#CD377A',
			primaryButton: '#FF97BE', primaryButtonHover: '#FF80AE',
			primaryButtonFg: '#58213D',
			buttonBg: '@bg', buttonHoverBg: '@accentedBg',
		}),
		dark: palette(night, '02c2614b-ba7e-487f-88ee-cb096db62712', '樱花粉', {
			bg: '#211E29', panel: '#302B37',
			fg: '#F3EAF1', muted: '#C4B7C4',
			accent: '#FFA7CA', accentedBg: '#513247',
			divider: '#483E4D', inputBorder: '#B78AA8',
			publishButton: '#CD377A',
			primaryButton: '#FF9BC2', primaryButtonHover: '#FF86B4',
			primaryButtonFg: '#58213D',
			buttonBg: '@bg', buttonHoverBg: '@accentedBg',
			fgOnAccent: '@bg', communityHeading: '@fg',
		}),
	},
	{
		light: palette(day, 'cdd2299e-94ed-4023-ae41-cf15dd326bcf', '薄荷绿', {
			bg: '#EFFBF8', panel: '#FFFFFF',
			fg: '#283B41', muted: '#556E70',
			accent: '#00796B', accentedBg: '#D7F8EF',
			divider: '#D2EEE7', inputBorder: '#60958A',
			publishButton: '#00836C',
			primaryButton: '#63E0C3', primaryButtonHover: '#45CFB0',
			primaryButtonFg: '#12473E',
			buttonBg: '@bg', buttonHoverBg: '@accentedBg',
		}),
		dark: palette(night, 'f8b8975b-c4c4-496c-a2a7-8528c40a4a92', '薄荷绿', {
			bg: '#182429', panel: '#253338',
			fg: '#E6F2F0', muted: '#B3C6C7',
			accent: '#77EAD0', accentedBg: '#204A44',
			divider: '#39494F', inputBorder: '#80AEA4',
			publishButton: '#00836C',
			primaryButton: '#6BE1C5', primaryButtonHover: '#4CD3B4',
			primaryButtonFg: '#12473E',
			buttonBg: '@bg', buttonHoverBg: '@accentedBg',
			fgOnAccent: '@bg', communityHeading: '@fg',
		}),
	},
	{
		light: palette(day, 'a6420d8c-29fc-4582-854a-0ae76cbf6830', '柠檬黄', {
			bg: '#FFFBEF', panel: '#FFFFFF',
			fg: '#38383E', muted: '#6E695F',
			accent: '#886700', accentedBg: '#FFF3AF',
			divider: '#F4EAC3', inputBorder: '#A18B45',
			publishButton: '#996D00',
			primaryButton: '#FFE568', primaryButtonHover: '#FFDA46',
			primaryButtonFg: '#4F400D',
			buttonBg: '@bg', buttonHoverBg: '@accentedBg',
		}),
		dark: palette(night, '7069683d-15e8-4cf4-bbc7-199a2e470318', '柠檬黄', {
			bg: '#242120', panel: '#332F2B',
			fg: '#FAF3E7', muted: '#CEC2B2',
			accent: '#FFE674', accentedBg: '#554329',
			divider: '#50473F', inputBorder: '#B39A77',
			publishButton: '#996D00',
			primaryButton: '#FFE36B', primaryButtonHover: '#FFDA46',
			primaryButtonFg: '#4F400D',
			buttonBg: '@bg', buttonHoverBg: '@accentedBg',
			fgOnAccent: '@bg', communityHeading: '@fg',
		}),
	},
	{
		light: palette(day, 'eea42c97-567b-4b23-b157-03b935f5b260', '星云紫', {
			bg: '#F7F5FF', panel: '#FFFFFF',
			fg: '#363449', muted: '#69657C',
			accent: '#7950C2', accentedBg: '#EEE7FF',
			divider: '#E8E0F9', inputBorder: '#9481BE',
			publishButton: '#8454CE',
			primaryButton: '#CBB0FF', primaryButtonHover: '#BFA0FF',
			primaryButtonFg: '#3F256A',
			buttonBg: '@bg', buttonHoverBg: '@accentedBg',
		}),
		dark: palette(night, 'ba6dbd02-7eb1-4fa9-b148-857fa1858495', '星云紫', {
			bg: '#1E1E30', panel: '#2C2C41',
			fg: '#EFEAFB', muted: '#BDBBD3',
			accent: '#CFB7FF', accentedBg: '#44365F',
			divider: '#44445C', inputBorder: '#A294CB',
			publishButton: '#8454CE',
			primaryButton: '#CBB0FF', primaryButtonHover: '#BFA0FF',
			primaryButtonFg: '#3F256A',
			buttonBg: '@bg', buttonHoverBg: '@accentedBg',
			fgOnAccent: '@bg', communityHeading: '@fg',
		}),
	},
];

export function resolveThemePair(light: Theme | null, dark: Theme | null, darkMode: boolean) {
	const byLight = themePairs.find(pair => pair.light.id === light?.id);
	const byDark = themePairs.find(pair => pair.dark.id === dark?.id);
	return (darkMode ? byDark ?? byLight : byLight ?? byDark) ?? themePairs[0];
}

export const wowCoolThemes = themePairs.flatMap(pair => [pair.light, pair.dark]);

export const getBuiltinThemes = () => Promise.resolve(wowCoolThemes);

export function isLegacyTheme(theme: Theme): boolean {
	return /^Mi/i.test(theme.name.trimStart());
}

function getThemeReferenceColor(theme: Theme, key: string, stack: string[], depth: number): tinycolor.Instance {
	if (depth >= MAX_THEME_REFERENCE_DEPTH) {
		throw new Error('Theme reference limit exceeded');
	}

	if (stack.includes(key)) {
		throw new Error('Theme contains circular references');
	}

	const nextValue = theme.props[key];
	if (typeof nextValue !== 'string') {
		throw new Error(`Theme references missing property: ${key}`);
	}

	return getColor(theme, nextValue, [...stack, key], depth + 1);
}

function getColor(theme: Theme, val: string, stack: string[] = [], depth = 0): tinycolor.Instance {
	if (val[0] === '@') { // ref (prop)
		return getThemeReferenceColor(theme, val.substring(1), stack, depth);
	} else if (val[0] === '$') { // ref (const)
		return getThemeReferenceColor(theme, val, stack, depth);
	} else if (val[0] === ':') { // func
		if (depth >= MAX_THEME_REFERENCE_DEPTH) {
			throw new Error('Theme reference limit exceeded');
		}

		const parts = val.split('<');
		const funcTxt = parts.shift();
		const argTxt = parts.shift();

		if (funcTxt && argTxt) {
			const func = funcTxt.substring(1);
			const arg = parseFloat(argTxt);
			const color = getColor(theme, parts.join('<'), stack, depth + 1);

			switch (func) {
				case 'darken': return color.darken(arg);
				case 'lighten': return color.lighten(arg);
				case 'alpha': return color.setAlpha(arg);
				case 'hue': return color.spin(arg);
				case 'saturate': return color.saturate(arg);
			}
		}
	}

	// other case
	return tinycolor(val);
}

export function compile(theme: Theme): CompiledTheme {
	const props = {} as CompiledTheme;

	for (const [k, v] of Object.entries(theme.props)) {
		if (k.startsWith('$')) continue; // ignore const

		props[k] = v.startsWith('"') ? v.replace(/^"\s*/, '') : genValue(getColor(theme, v));
	}

	return Object.fromEntries(
		Object.entries(props).filter(([key]) => themeProps.includes(key)),
	) as CompiledTheme;
}

function genValue(c: tinycolor.Instance): string {
	return c.toRgbString();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function validateTheme(theme: Record<string, any>): boolean {
	if (theme.id == null || typeof theme.id !== 'string') return false;
	if (theme.name == null || typeof theme.name !== 'string') return false;
	if (theme.base == null || !['light', 'dark'].includes(theme.base)) return false;
	if (theme.props == null || typeof theme.props !== 'object') return false;
	return true;
}
