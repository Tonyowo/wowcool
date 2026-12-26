/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { i18n } from '@/i18n.js';

// Stable edition identifiers. Keep existing free-form subtitle file formats intact.
export const videoFormats = ['Video/Hardsub', 'Video/Softsub'] as const;
export type VideoFormat = typeof videoFormats[number];

export function isVideoFormat(format: string): format is VideoFormat {
	return videoFormats.some(value => value === format);
}

export function subtitleFormatLabel(format: string): string {
	if (!isVideoFormat(format)) return format;
	const labels = i18n.ts._subtitles;
	return labels.video + ' · ' + (format === videoFormats[0] ? labels.burned : labels.selectable);
}
