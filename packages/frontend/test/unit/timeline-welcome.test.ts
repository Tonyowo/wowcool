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
import { useCreatorSuggestions } from '@/composables/use-creator-suggestions.js';

const { api, post, recent } = vi.hoisted(() => ({ api: vi.fn(), post: vi.fn(), recent: new Set<string>() }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/pages/user/relationship-cache.js', () => ({ useRelationshipRefresh: refresh }));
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
			stubs: { MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' }, MkLoading: true },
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

test('empty following never loads unrelated posts or duplicates the desktop people list', () => {
	localStorage.setItem('topicPicks:me', JSON.stringify({ hidden: ['skip'] }));
	const view = show();
	expect(api).not.toHaveBeenCalled();
	expect(view.getByText('#anime')).toBeTruthy();
	expect(view.queryByText('#skip')).toBeNull();
	expect(view.getByText(i18n.ts._community.myTopics).getAttribute('href')).toBe('/explore#subscriptions');
	expect(view.queryByText(i18n.ts._community.recommended)).toBeNull();
});

test('mobile can retry people without sending opted-out interests or loading posts', async () => {
	localStorage.setItem('topicPicks:me', JSON.stringify({ personal: false }));
	api.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([{ user: { id: 'author' } }]);
	const view = show(false);
	await fireEvent.click(await view.findByRole('button'));
	await view.findByText('creator');
	expect(view.queryByText('#anime')).toBeNull();
	expect(view.queryByText(i18n.ts._community.recommended)).toBeNull();
	expect(api.mock.calls.map(([path, params]) => [path, params.interests])).toEqual([['users/discovery', []], ['users/discovery', []]]);
	globalEvents.emit('unfollowConfirmed', 'author');
	await view.findByText(i18n.ts._community.emptyFollowing);
	expect((await view.findByText(i18n.ts._community.recommended)).getAttribute('href')).toBe('/explore');
	expect(view.queryByText('creator')).toBeNull();
});

test('plaza avoids recently seen, excluded, restricted and spoiler content', async () => {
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
	const view = plaza();
	expect((await view.findByRole('link')).getAttribute('href')).toBe('/notes/ok');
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

test('a late plaza request cannot restore a deleted note', async () => {
	const pending = Promise.withResolvers<unknown>();
	api.mockReturnValueOnce(pending.promise);
	const view = plaza();
	globalEvents.emit('noteDeleted', 'removed');
	pending.resolve([note('removed', 'gone'), note('surviving', 'author')]);
	await view.findByText('surviving');
	expect(view.queryByText('removed')).toBeNull();
});

test('suggestions skip blocked and duplicate accounts and remove pending applications', async () => {
	authorFilter.setBlocked('blocked', true);
	api.mockResolvedValueOnce(['blocked', 'one', 'one', 'two'].map(id => ({ user: { id } })));
	const view = show(false);
	expect(await view.findAllByText('creator')).toHaveLength(2);
	globalEvents.emit('followRequested', 'one');
	await nextTick();
	expect(view.getAllByText('creator')).toHaveLength(1);
	globalEvents.emit('followConfirmed', 'two');
	await nextTick();
	expect(view.queryByText('creator')).toBeNull();
});

test('an empty recommendation list recovers after another session unblocks an author', async () => {
	authorFilter.setBlocked('blocked', true);
	api.mockResolvedValueOnce([]).mockResolvedValueOnce([{ user: { id: 'blocked', isBlocking: false, isBlocked: false } }]);
	const view = render({
		setup: () => useCreatorSuggestions(() => []),
		template: '<div v-for="item in people" :key="item.user.id">{{ item.user.id }}</div>',
	});
	await nextTick();
	expect(view.queryByText('blocked')).toBeNull();
	refresh.mock.calls.at(-1)![0]();
	expect(await view.findByText('blocked')).toBeTruthy();
});

test('the setup step keeps selected rows in place across background changes but still removes excluded users', async () => {
	api.mockResolvedValueOnce([{ user: { id: 'one' } }, { user: { id: 'two' } }, { user: { id: 'pending', hasPendingFollowRequestFromYou: true } }]);
	const view = render({
		setup: () => useCreatorSuggestions(() => [], false, true),
		template: '<div v-for="item in people" :key="item.user.id">{{ item.user.id }}</div>',
	});
	const first = await view.findByText('one');
	const second = view.getByText('two');
	expect(view.queryByText('pending')).toBeNull();
	globalEvents.emit('followRequested', 'one');
	globalEvents.emit('followConfirmed', 'two');
	window.document.dispatchEvent(new Event('visibilitychange'));
	await nextTick();
	expect(view.getByText('one')).toBe(first);
	expect(view.getByText('two')).toBe(second);
	expect(api).toHaveBeenCalledTimes(1);
	globalEvents.emit('unfollowConfirmed', 'two');
	globalEvents.emit('authorExcluded', 'one');
	await nextTick();
	expect(view.queryByText('one')).toBeNull();
	expect(view.getByText('two')).toBe(second);
});

test('plaza picks prefer subscriptions, keep the current summary stable and respect opt-out', async () => {
	const rows = [note('plain'), note('more'), { ...note('music'), tags: ['music'] }];
	api.mockResolvedValue(rows);
	const view = plaza();
	await view.findAllByText('plain');
	await view.rerender({ topics: ['music'] });
	expect(view.getAllByRole('link')[0].getAttribute('href')).toBe('/notes/music');
	recent.add('music');
	localStorage.setItem('feedSeen:me', JSON.stringify({ ids: ['music'] }));
	await view.rerender({ notes: [note('loaded')] });
	expect(view.getAllByRole('link')[0].getAttribute('href')).toBe('/notes/music');
	view.unmount();
	localStorage.setItem('topicPicks:me', JSON.stringify({ personal: false }));
	const anonymous = plaza();
	await anonymous.findAllByText('plain');
	await anonymous.rerender({ topics: ['music'] });
	expect(anonymous.queryByText('music')).toBeNull();
});

test('same-text suggestions give other posts a turn without discarding creators or their links', async () => {
	api.mockResolvedValueOnce(['photo', 'ｐｈｏｔｏ', 'photo ', 'art'].map((text, index) => ({
		user: { id: String(index) }, tag: 'summer', note: { ...note(String(index)), text },
	})));
	const view = render({
		setup: () => useCreatorSuggestions(() => []),
		template: '<div v-for="item in people" :key="item.user.id">{{ item.note.id }}{{ item.repeatedPreview ? "*" : "" }}</div>',
	});
	await view.findByText('3');
	expect(view.container.textContent).toBe('031*2*');
});
