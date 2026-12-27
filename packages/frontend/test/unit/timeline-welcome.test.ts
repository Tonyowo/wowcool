/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { nextTick, ref } from 'vue';
import Welcome from '@/pages/timeline.welcome.vue';
import Plaza from '@/pages/plaza-discussion.vue';
import { globalEvents } from '@/events.js';
import { i18n } from '@/i18n.js';
import { authorFilter } from '@/utility/author-filter.js';

const { api, post, recent } = vi.hoisted(() => ({ api: vi.fn(), post: vi.fn(), recent: new Set<string>() }));
vi.mock('@/os.js', () => ({ post }));
vi.mock('@/i.js', () => ({ $i: { id: 'me' } }));
vi.mock('@/composables/use-discovery-exposure.js', () => ({ vExposure: {}, recentDiscovery: () => new Set(recent) }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/utility/temporary-hide.js', () => ({ hideList: () => null, matchHiddenNote: () => false }));
vi.mock('@/composables/use-note.js', () => ({ checkNoteWordMute: (note: { id: string }) => note.id === 'muted' }));
vi.mock('@/composables/use-topic-subscriptions.js', () => ({
	useTopicSubscriptions: () => ({ topics: ref(['anime', 'skip']), loading: ref(false) }),
}));
vi.mock('@/components/MkNote.vue', () => ({ default: { props: ['note'], template: '<div>{{ note.id }}</div>' } }));
vi.mock('@/components/MkCreatorRow.vue', () => ({ default: { template: '<div>creator</div>' } }));

function note(id: string, userId = id) {
	return { id, userId, user: { id: userId, username: userId, host: null }, text: id, visibility: 'public' };
}

function plaza() {
	return render(Plaza, {
		props: { notes: [] },
		global: { stubs: { MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' }, MkAvatar: true, MkTime: true } },
	});
}

function show(sidebar = true) {
	return render(Welcome, {
		global: {
			provide: { communitySidebarSearch: ref(sidebar) },
			stubs: { XArt: true, MkA: { template: '<a><slot/></a>' }, MkLoading: true },
		},
	});
}

afterEach(() => {
	cleanup();
	api.mockReset();
	post.mockReset();
	recent.clear();
	authorFilter.setBlocked('blocked', false);
	sessionStorage.removeItem('wowcool:plaza-discussion:me');
	localStorage.removeItem('recommendationFeedback:me');
	localStorage.removeItem('feedSeen:me');
	localStorage.removeItem('topicPicks:me');
});

test('keeps the desktop sidebar as the sole people list and respects exclusions', async () => {
	localStorage.setItem('topicPicks:me', JSON.stringify({ hidden: ['skip'] }));
	api.mockResolvedValueOnce([
		note('mine', 'me'), { ...note('hidden'), tags: ['skip'] }, note('muted'),
		note('fresh', 'bob'), note('other', 'alice'),
	]);
	const view = show();
	await view.findByText('fresh');
	expect(api).toHaveBeenCalledTimes(1);
	expect(view.getByText('#anime')).toBeTruthy();
	for (const text of ['#skip', 'mine', 'hidden', 'muted']) expect(view.queryByText(text)).toBeNull();
	globalEvents.emit('authorExcluded', 'bob');
	globalEvents.emit('noteDeleted', 'other');
	await nextTick();
	expect(view.queryByText('fresh')).toBeNull();
	expect(view.queryByText('other')).toBeNull();
});

test('mobile can retry discussions independently without sending opted-out interests', async () => {
	localStorage.setItem('topicPicks:me', JSON.stringify({ personal: false }));
	recent.add('recent');
	localStorage.setItem('recommendationFeedback:me', JSON.stringify([{ post: 'skipped', until: Date.now() + 60000 }]));
	api.mockResolvedValueOnce([{ user: { id: 'author' } }]).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([note('skipped'), note('recent')]);
	const view = show(false);
	await view.findByText('creator');
	expect(view.queryByText('#anime')).toBeNull();
	expect(api.mock.calls[0][1].interests).toEqual([]);
	expect(api.mock.calls[1][1].personalize).toBe(false);
	await fireEvent.click(view.getByRole('button'));
	await view.findByText('recent');
	expect(view.queryByText('skipped')).toBeNull();
	expect(view.getByText(i18n.ts._communityLayout.discussions)).toBeTruthy();
});

test('empty following avoids recently seen, excluded, restricted and spoiler content', async () => {
	recent.add('screen');
	authorFilter.setBlocked('blocked', true);
	localStorage.setItem('feedSeen:me', JSON.stringify({ ids: ['read'] }));
	localStorage.setItem('recommendationFeedback:me', JSON.stringify([
		{ post: 'skipped', until: Date.now() + 60000 }, { post: 'old', tag: 'game', until: Date.now() + 60000 },
	]));
	api.mockResolvedValueOnce([
		note('screen'), note('blocked'), note('read'), note('skipped'), { ...note('reduced'), tags: ['game'] },
		{ ...note('private'), visibility: 'followers' }, { ...note('spoiler'), tags: ['show_ep3'] },
		{ ...note('sensitive'), files: [{ isSensitive: true }] }, { ...note('reply'), replyId: 'parent' },
		{ ...note('official'), user: { host: null, verification: { kind: 'official' } } }, note('ok'),
	]);
	const view = show();
	await view.findByText('ok');
	expect(view.container.querySelectorAll('[data-scroll-anchor]')).toHaveLength(1);
});

test('plaza comment opens the right top-level editor without following the post link', async () => {
	const target = note('discuss', 'author');
	recent.add('screen');
	api.mockResolvedValueOnce([note('screen'), { ...note('private'), visibility: 'specified' }, target]);
	const view = plaza();
	const comment = await view.findByRole('button', { name: i18n.ts._community.comment });
	const link = view.getByRole('link');
	expect(link.getAttribute('href')).toBe('/notes/discuss');
	expect(link.contains(comment)).toBe(false);
	expect(comment.getAttribute('aria-describedby')).toBe(link.id);
	await fireEvent.click(comment);
	expect(post).toHaveBeenCalledWith({ reply: target, commentContext: { targetId: target.id, topLevel: true } });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.close }));
	expect(view.queryByRole('link')).toBeNull();
	view.unmount();
	plaza();
	expect(api).toHaveBeenCalledTimes(1);
});

test('a single discussion update keeps one clear link to its thread and a compact safe summary', async () => {
	api.mockResolvedValueOnce([]);
	const view = plaza();
	const row = { note: { ...note('root', 'me'), text: 'new\nphoto', files: [{}] }, threadId: 'top', commentId: 'reply', participated: true };
	await view.rerender({ continuation: row, suggest: false });
	const link = view.getByRole('link');
	expect(link.getAttribute('href')).toBe('/notes/root?comment=top&discussion=reply');
	expect(link.textContent).toContain(i18n.ts._communityLayout.resumePost);
	expect(view.queryByText(i18n.ts._communityLayout.resumeDiscussion)).toBeNull();
	expect(view.getByText('new photo')).toBeTruthy();
	await view.rerender({ continuation: { ...row, note: { ...row.note, text: null } } });
	expect(link.textContent).toContain(i18n.tsx.withNFiles({ n: 1 }));
	await view.rerender({ continuation: { ...row, note: { ...row.note, cw: 'spoilers' } } });
	expect(link.textContent).toContain('spoilers');
	expect(link.textContent).not.toContain('photo');
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.close }));
	expect(view.queryByRole('link')).toBeNull();
});

test.each(['plaza', 'following'])('a late %s request cannot restore a deleted note', async surface => {
	const pending = Promise.withResolvers<unknown>();
	api.mockReturnValueOnce(pending.promise);
	const view = surface === 'plaza' ? plaza() : show();
	globalEvents.emit('noteDeleted', 'removed');
	pending.resolve([note('removed', 'gone'), note('surviving', 'author')]);
	await view.findByText('surviving');
	expect(view.queryByText('removed')).toBeNull();
});
