/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import type { entities } from 'misskey-js';
import type { StoredDrafts } from '@/utility/community-drafts.js';
import { chooseDraftSource, createDraftSession, getDeviceDrafts, isRestorableDraft, matchesCloudDraft, matchesCloudTargets, readDrafts } from '@/utility/community-drafts.js';
import { excludedNotificationTypes } from '@/utility/notification-categories.js';
import { miLocalStorage } from '@/local-storage.js';

const draft: StoredDrafts[string] = {
	updatedAt: '2026-12-01T00:00:00Z',
	data: {
		text: 'draft', useCw: false, cw: null, localOnly: false, visibility: 'public', files: [],
		poll: null, quoteId: null, reactionAcceptance: null, scheduledAt: null,
	},
};

describe('concurrent draft sessions', () => {
	afterEach(() => window.localStorage.removeItem('drafts'));

	test('keeps divergent replies separate through retries, restoration and clearing', () => {
		const first = createDraftSession();
		const second = createDraftSession();
		const key = 'reply:123:a';
		first.write(key, draft);
		second.restored(key, readDrafts()[key]);
		first.write(key, { data: { ...draft.data, text: 'newer' } });
		second.write(key, null);
		expect(readDrafts()[key].data.text).toBe('newer');
		const copy = second.write(key, draft);
		expect(copy).not.toBe(key);
		expect(second.write(key, draft)).toBe(copy);
		expect(getDeviceDrafts(readDrafts(), 'a').map(x => x.replyId)).toEqual(['123', '123']);
		expect(getDeviceDrafts(readDrafts(), 'b')).toEqual([]);
		const resumed = createDraftSession();
		resumed.restored(copy, readDrafts()[copy]);
		resumed.write(copy, null);
		expect(Object.keys(readDrafts())).toEqual([key]);
	});

	test('preserves both pending publication and private content across a concurrent cloud edit', () => {
		const key = 'cloud:42:a';
		const pending = createDraftSession();
		const other = createDraftSession();
		pending.write(key, { ownerId: 'a', data: { ...draft.data, publicationId: 'pending', publishUnknown: true } });
		const copy = other.write(key, { ownerId: 'a', data: { ...draft.data, cloudRevision: 5, visibility: 'specified' } });
		expect(readDrafts()[key].data.publicationId).toBe('pending');
		expect(getDeviceDrafts(readDrafts(), 'a').find(row => row.key === copy)).toMatchObject({ cloudId: '42', preview: null });
		const resumed = createDraftSession();
		resumed.restored(copy, readDrafts()[copy]);
		expect(resumed.write(key, readDrafts()[copy])).toBe(copy);
		expect(getDeviceDrafts(readDrafts(), 'b')).toEqual([]);
	});

	test('opening the cloud version leaves the declined device changes and their pending receipt intact', async () => {
		const key = 'cloud:42:a';
		const cloud = { id: '42', userId: 'a', revision: 5 } as entities.NoteDraft;
		const device = createDraftSession();
		device.write(key, { ownerId: 'a', data: { ...draft.data, text: 'unsynced', cloudRevision: 5, publicationId: 'pending', publishUnknown: true } });
		const pending = readDrafts()[key];
		const source = await chooseDraftSource(cloud, async () => false);
		expect(source).toEqual({ local: undefined, baseline: undefined, publishUnknown: true });
		const editor = createDraftSession();
		editor.restored(key, source.baseline);
		editor.write(key, null);
		const copy = editor.write(key, { ownerId: 'a', data: { ...draft.data, cloudRevision: 5 } });
		expect(copy).not.toBe(key);
		expect(editor.write(key, { ownerId: 'a', data: { ...draft.data, publicationId: 'second' } })).toBe(copy);
		expect(readDrafts()[key]).toEqual(pending);
		expect(readDrafts()[copy].data.publicationId).toBe('second');
	});

	test('choosing a device version does not claim changes made in another window during confirmation', async () => {
		const key = 'cloud:42:a';
		const cloud = { id: '42', userId: 'a', revision: 5 } as entities.NoteDraft;
		const device = createDraftSession();
		device.write(key, { ...draft, ownerId: 'a' });
		const source = await chooseDraftSource(cloud, async () => {
			device.write(key, { ownerId: 'a', data: { ...draft.data, text: 'newer' } });
			return true;
		});
		expect(source.local?.data.text).toBe('draft');
		const editor = createDraftSession();
		editor.restored(key, source.baseline);
		expect(editor.write(key, draft)).not.toBe(key);
		expect(readDrafts()[key].data.text).toBe('newer');
	});

	test('a failed local write does not invalidate the last saved version on retry', () => {
		const key = 'note:a';
		const session = createDraftSession();
		session.write(key, draft);
		const storage = vi.spyOn(miLocalStorage, 'setItemAsJson').mockImplementationOnce(() => {
			throw new Error('quota');
		});
		try {
			expect(() => session.write(key, draft)).toThrow('quota');
		} finally {
			storage.mockRestore();
		}
		expect(session.write(key, draft)).toBe(key);
		expect(Object.keys(readDrafts())).toEqual([key]);
	});

	test('cloud migration only removes the uploaded revision, including when another editor wrote during upload', () => {
		const first = createDraftSession();
		const second = createDraftSession();
		first.write('note:a', draft);
		second.restored('note:a', readDrafts()['note:a']);
		first.write('note:a', { data: { ...draft.data, text: 'newer' } });
		second.write('cloud:42:a', draft);
		expect(readDrafts()['note:a'].data.text).toBe('newer');
		first.write('cloud:43:a', draft);
		expect(Object.keys(readDrafts())).toEqual(['cloud:42:a', 'cloud:43:a']);
	});
});

describe('device drafts', () => {
	test('keeps quick and full drafts separate and scoped to their owner', () => {
		const rows = getDeviceDrafts({
			'quick:a': draft, 'note:a': draft, 'quick:b': draft, 'quick:extra:a': draft,
		}, 'a');
		expect(rows.map(row => row.key)).toEqual(['quick:a', 'note:a']);
	});

	test('lists only the current account’s work essays and conceals spoiler previews', () => {
		const rows = getDeviceDrafts({
			'essay:work:a': { ...draft, data: { ...draft.data, useCw: true } },
			'essay:work:b': draft,
		}, 'a');
		expect(rows.map(x => [x.key, x.preview])).toEqual([['essay:work:a', null]]);
	});

	test('includes versioned review shares and divergent copies only for the author', () => {
		const rows = getDeviceDrafts({
			'kuping:work:v1:a': draft,
			'copy:abc:kuping:work:v2:a': { ...draft, data: { ...draft.data, useCw: true } },
			'kuping:work:v1:b': draft,
			'kuping:work:a': draft,
			'kuping:work:v1:b:a': draft,
		}, 'a');
		expect(rows.map(x => [x.key, x.preview])).toEqual([['kuping:work:v1:a', 'draft'], ['copy:abc:kuping:work:v2:a', null]]);
	});

	test('isolates accounts and ignores unattributed edit drafts', () => {
		const drafts = getDeviceDrafts({
			'note:b': draft, 'reply:123:b': draft, 'edit:123': draft, 'edit:124': { ...draft, ownerId: 'b' },
			'note:a': draft, 'cloud:5:b': draft, 'edit:125': { ...draft, ownerId: 'a' },
		}, 'a');
		expect(drafts.map(x => x.key)).toEqual(['note:a', 'edit:125']);
	});

	test('keeps drafts for different topics separate, including hashtag-only drafts', () => {
		const drafts = getDeviceDrafts({
			'topic:abc:a': draft,
			'topic:xyz:a': { ...draft, data: { ...draft.data, text: '', hashtags: 'xyz' } },
			'topic:abc:b': draft,
			'note:a': draft,
		}, 'a');
		expect(drafts.map(x => x.key)).toEqual(['topic:abc:a', 'topic:xyz:a', 'note:a']);
	});

	test('keeps subtitle editions and batches separate from regular posts and other accounts', () => {
		const rows = getDeviceDrafts({
			'subtitle:edition-0:a': draft, 'subtitle:edition-3:a': draft, 'subtitle:other-3:a': draft,
			'subtitle:edition-3:b': draft, 'subtitle:a': draft, 'note:a': draft,
		}, 'a');
		expect(rows.map(row => row.key)).toEqual(['subtitle:edition-0:a', 'subtitle:edition-3:a', 'subtitle:other-3:a', 'note:a']);
	});

	test('rejects incomplete targets instead of turning replies into standalone posts', () => {
		expect(getDeviceDrafts({ 'reply:a': draft, 'renote:a': draft, 'note:b:a': draft, 'cloud:a': draft }, 'a')).toEqual([]);
	});

	test('retains channel, quote and reply targets and sorts by latest change', () => {
		const drafts = getDeviceDrafts({
			'channel:roomrenote:456:a': draft,
			'channel:roomreply:123:a': { ...draft, updatedAt: '2026-12-02T00:00:00Z' },
			'channel:roomnote:a': draft,
		}, 'a');
		expect(drafts.map(x => x.channelId)).toEqual(['room', 'room', 'room']);
		expect(drafts[0].replyId).toBe('123');
		expect(drafts[1].renoteId).toBe('456');
	});

	test('does not preview hidden content, private messages or blank drafts', () => {
		const drafts = getDeviceDrafts({
			'note:a': { ...draft, data: { ...draft.data, text: '   ' } },
			'reply:1:a': { ...draft, data: { ...draft.data, visibility: 'specified' } },
			'reply:2:a': { ...draft, data: { ...draft.data, useCw: true } },
			'reply:3:a': { ...draft, data: { ...draft.data, text: '$[replyVisible secret]' } },
		}, 'a');
		expect(drafts.map(x => x.preview)).toEqual([null, null, null]);
	});

	test('only previews topics and thumbnails for visible drafts with safe images', () => {
		const image = { type: 'image/png', isSensitive: false } as entities.DriveFile;
		const preview = (change: Partial<StoredDrafts[string]['data']>) => getDeviceDrafts({
			'note:a': { ...draft, data: { ...draft.data, files: [image], hashtags: '#插画', ...change } },
		}, 'a')[0];
		expect(preview({}).cover).toBe(image);
		expect(preview({ files: [{ ...image, isSensitive: true }] }).cover).toBeUndefined();
		for (const change of [{ useCw: true }, { visibility: 'specified' as const }, { visibility: 'followers' as const }, { privateAudience: 'self' as const }, { text: '$[replyVisible hidden]' }]) {
			expect(preview(change).preview).toBeNull();
			expect(preview(change).cover).toBeUndefined();
			expect(preview(change).hashtags).toBeUndefined();
		}
	});

	test('refuses to detach a cloud draft from its original context', () => {
		const cloud = { userId: 'a' } as entities.NoteDraft;
		expect(isRestorableDraft(cloud, 'a')).toBe(true);
		expect(isRestorableDraft(cloud, 'b')).toBe(false);
		expect(isRestorableDraft({ ...cloud, replyId: 'missing' }, 'a')).toBe(false);
		expect(isRestorableDraft({ ...cloud, channelId: 'missing' }, 'a')).toBe(false);
		expect(isRestorableDraft({ ...cloud, isActuallyScheduled: true }, 'a')).toBe(false);
	});

	test('local text cannot silently inherit a new cloud target or lose the original one', () => {
		const quote = { ...draft, data: { ...draft.data, quoteId: 'target' } };
		const cloud = { renoteId: 'target' } as entities.NoteDraft;
		expect(matchesCloudTargets(draft, cloud)).toBe(false);
		expect(matchesCloudTargets(quote, cloud)).toBe(true);
		expect(matchesCloudTargets(quote, { ...cloud, renoteId: null })).toBe(false);
		expect(matchesCloudTargets(quote, { ...cloud, replyId: 'new' })).toBe(false);
		expect(matchesCloudTargets({ ...quote, replyId: 'old' }, cloud)).toBe(false);
	});

	test('only skips a conflict prompt for the same saved revision, audience, content and targets', () => {
		const copy = { ...draft, ownerId: 'a', data: { ...draft.data, cloudRevision: 1 } };
		const cloud = {
			userId: 'a', text: 'draft', revision: 1, privateAudience: undefined, localOnly: false, visibility: 'public',
			channelId: null, replyId: null, renoteId: null, cw: null, scheduledAt: null, reactionAcceptance: null,
			visibleUserIds: [], fileIds: [], hashtag: '',
		} as unknown as entities.NoteDraft;
		expect(matchesCloudDraft(copy, cloud)).toBe(true);
		for (const changes of [
			{ confirmAuthor: true }, { cloudRevision: undefined }, { cloudRevision: 2 }, { publishUnknown: true }, { publicationId: 'pending' },
			{ text: 'changed' }, { hashtags: 'art' }, { useCw: true }, { privateAudience: 'self' as const },
			{ localOnly: true }, { quoteId: 'other' }, { visibleUserIds: ['b'] }, { files: [{ id: 'new' } as entities.DriveFile] },
		]) {
			expect(matchesCloudDraft({ ...copy, data: { ...copy.data, ...changes } }, cloud)).toBe(false);
		}
		for (const changes of [{ userId: 'b' }, { replyId: 'other' }, { channelId: 'channel' }, { isActuallyScheduled: true }]) {
			expect(matchesCloudDraft(copy, { ...cloud, ...changes })).toBe(false);
		}
	});
});

describe('notification filters', () => {
	test('keeps social activity separate from system notifications', () => {
		expect(excludedNotificationTypes('all')).toBeNull();
		for (const [tab, type] of [['comments', 'reply'], ['mentions', 'mention'], ['likes', 'reaction'], ['reposts', 'quote'], ['reposts', 'renote']]) {
			expect(excludedNotificationTypes(tab)).not.toContain(type);
			expect(excludedNotificationTypes('system')).toContain(type);
		}
		expect(excludedNotificationTypes('system')).toContain('follow');
		expect(excludedNotificationTypes('followers')).not.toContain('follow');
	});
});
