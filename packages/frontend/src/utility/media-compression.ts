/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// One policy for all uploaders. Long strips need extra room for readable text.
export function imageCompression(width: number, height: number) {
	if (!width || !height) return null;
	const edge = 2560;
	const long = Math.max(width, height) >= Math.min(width, height) * 2.5;
	const extended = long ? 12000 : edge;
	return {
		maxWidth: width > height ? extended : edge,
		maxHeight: height > width ? extended : edge,
		quality: 0.9,
	};
}

export function videoDimensions(width: number, height: number) {
	const edge = 1920;
	if (Math.max(width, height) <= edge) return {};
	return width > height ? { width: edge } : { height: edge };
}
