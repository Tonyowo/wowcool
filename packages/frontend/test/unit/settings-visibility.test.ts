/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { visibleSettings } from '@/utility/settings-visibility.js';

test('developer tools are searchable only where visible, including the existing opt-in', () => {
	const common = { label: '', texts: [], keywords: [] };
	const entries = [
		{ ...common, id: 'advanced', path: '/settings/other' },
		{ ...common, id: 'flags', parentId: 'advanced', keywords: ['technical-only'] },
		{ ...common, id: 'experiment', parentId: 'flags' },
		{ ...common, id: 'developer', parentId: 'advanced', keywords: ['developer-tools'] },
		{ ...common, id: 'close', parentId: 'advanced' },
	];
	expect(visibleSettings(entries, false, true).map(item => item.id)).toEqual(['advanced', 'close']);
	expect(visibleSettings(entries, false, true, true, undefined, { hardWords: true, temporary: true, developerTools: true }).map(item => item.id)).toEqual(['advanced', 'developer', 'close']);
	expect(visibleSettings(entries, true, true)).toEqual(entries);
});

test('the sidebar button option is searchable only in the classic layout', () => {
	const items = [{ id: 'sidebar', label: '', keywords: ['classic-sidebar'], texts: [] }];
	expect(visibleSettings(items, true, true)).toEqual([]);
	expect(visibleSettings(items, false, false)).toEqual(items);
});

test('disabling email hides the whole email search branch without hiding security', () => {
	const common = { label: '', texts: [], keywords: [] };
	const items = [
		{ ...common, id: 'security', path: '/settings/security' },
		{ ...common, id: 'email', path: '/settings/email' },
		{ ...common, id: 'address', parentId: 'email' },
	];
	expect(visibleSettings(items, true, false, false)).toEqual([items[0]]);
	expect(visibleSettings(items, false, true, true)).toEqual(items);
});

test('unavailable chat and watermark fields disappear along with their nested choices', () => {
	const common = { label: '', texts: [], keywords: [] };
	const items = [
		{ ...common, id: 'image', path: '/settings/drive' },
		{ ...common, id: 'mark', parentId: 'image', keywords: ['watermark', 'credit'] },
		{ ...common, id: 'sync', parentId: 'mark' },
		{ ...common, id: 'frame', parentId: 'image', keywords: ['frame', 'credit'] },
		{ ...common, id: 'chat', path: '/settings/preferences', keywords: ['chat', 'messaging'] },
	];
	expect(visibleSettings(items, false, true, true, { watermarkAvailable: false, chatAvailability: 'unavailable' })).toEqual([items[0], items[3]]);
	expect(visibleSettings(items, false, true, true, { watermarkAvailable: true, chatAvailability: 'readonly' })).toEqual(items);
});

test('empty protection shortcuts are omitted while the word editor stays searchable', () => {
	const common = { label: '', texts: [], keywords: [] };
	const entries = [
		{ ...common, id: 'words' },
		{ ...common, id: 'hard', keywords: ['active-hard-mute'] },
		{ ...common, id: 'hidden', keywords: ['active-temporary-hide'] },
	];
	const results = (hardWords: boolean, temporary: boolean) =>
		visibleSettings(entries, false, true, true, undefined, { hardWords, temporary }).map(item => item.id);
	expect(results(false, false)).toEqual(['words']);
	expect(results(true, false)).toEqual(['words', 'hard']);
	expect(results(false, true)).toEqual(['words', 'hidden']);
	expect(results(true, true)).toEqual(['words', 'hard', 'hidden']);
});
