/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { imageCompression, videoDimensions } from '@/utility/media-compression.js';

describe('media compression', () => {
	test('comic strips keep a readable short edge in both orientations', () => {
		expect(imageCompression(3000, 12000)).toMatchObject({ maxWidth: 2560, maxHeight: 12000 });
		expect(imageCompression(12000, 3000)).toMatchObject({ maxWidth: 12000, maxHeight: 2560 });
		expect(imageCompression(3840, 2160)).toMatchObject({ maxWidth: 2560, quality: 0.9 });
		expect(imageCompression(0, 1080)).toBeNull();
	});
	test('video uses one dimension and never upscales', () => {
		expect(videoDimensions(3840, 2160)).toEqual({ width: 1920 });
		expect(videoDimensions(2160, 3840)).toEqual({ height: 1920 });
		expect(videoDimensions(640, 480)).toEqual({});
		expect(videoDimensions(1080, 1920)).toEqual({});
	});
});
