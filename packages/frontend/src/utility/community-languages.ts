/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export const communityLanguages = [
	['zh-CN', '简体中文'],
	['zh-TW', '繁體中文'],
	['en-US', 'English'],
	['ja-JP', '日本語'],
] as const;

// Keep a previously selected translation usable until the user chooses another one.
export function interfaceLanguages(current: string, available: readonly (readonly string[])[]) {
	const other = available.find(([code, name]) => code === current && !!name);
	return other && !communityLanguages.some(([code]) => code === current)
		? [...communityLanguages, other]
		: communityLanguages;
}
