/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { afterEach, expect, test, vi } from 'vitest';
import FollowRequests from '@/pages/follow-requests.vue';
import FollowList from '@/pages/user/follow-list.vue';
import { i18n } from '@/i18n.js';

const api = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const apply = vi.hoisted(() => vi.fn());
vi.mock('@/i.js', () => ({ $i: { id: 'me', isLocked: true, policies: { chatAvailability: 'available' } } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/os.js', () => ({ apiWithDialog: apply }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/pages/user/relationship-cache.js', () => ({ invalidateRelationships: vi.fn(), useRelationshipRefresh: refresh }));
vi.mock('@/utility/get-user-menu.js', () => ({}));
vi.mock('@/preferences.js', () => ({ prefer: { s: {}, r: { enableInfiniteScroll: { value: false } } } }));
vi.mock('@/components/MkPaginationControl.vue', () => ({ default: {} }));
vi.mock('@/components/MkPullToRefresh.vue', () => ({ default: {} }));
vi.mock('@/components/MkFollowButton.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/components/MkProfileHeader.vue', () => ({ default: { template: '<header/>' } }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button/>' } }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<div><slot/></div>' } }));
vi.mock('@/pages/user/relation-tabs.vue', () => ({ default: { template: '<nav/>' } }));
vi.mock('@/pages/user/relation-row.vue', () => ({ default: { props: ['user'], template: '<div><span>{{ user.username }}</span><slot/></div>' } }));

const global = {
	directives: { appear: vi.fn() },
	stubs: { MkA: true, MkLoading: true, MkError: true, MkResult: true, PageWithHeader: { template: '<main><slot/></main>' } },
};

const me = { id: 'me', username: 'me', followersCount: 1 };
const rows = ['spring', 'winter'].map(id => ({ id, follower: { id, username: id, host: null } }));

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('a delayed request refresh does not flash the remaining requests or undo an approval', async () => {
	const pending = Promise.withResolvers<typeof rows>();
	api.mockResolvedValueOnce(rows).mockResolvedValueOnce(me);
	const view = render(FollowRequests, { global });
	const kept = await view.findByText('winter');
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityRelations.approve + ' @spring' }));
	await waitFor(() => expect(view.queryByText('spring')).toBeNull());
	expect(apply).toHaveBeenCalledOnce();
	api.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(me);
	refresh.mock.calls[0][0]();
	await waitFor(() => expect(api).toHaveBeenCalledTimes(4));
	expect(view.getByText('winter')).toBe(kept);
	pending.resolve([rows[1]]);
	await pending.promise;
	expect(view.getByText('winter')).toBe(kept);
});

test('own fan rows remain mounted as counts change, and a failed refresh leaves the list usable', async () => {
	api.mockResolvedValueOnce(me).mockResolvedValueOnce(rows);
	const view = render(FollowList, { props: { type: 'followers', acct: 'me' }, global });
	const kept = await view.findByText('winter');
	api.mockResolvedValueOnce({ ...me, followingCount: 1 }).mockRejectedValueOnce(new Error('offline'));
	refresh.mock.calls[0][0]();
	const retry = await view.findByText(i18n.ts._viewFeedback.retryPage);
	expect(view.getByText('winter')).toBe(kept);
	api.mockRejectedValueOnce(new Error('counts unavailable'));
	await fireEvent.click(retry);
	await view.findByText(i18n.ts._viewFeedback.retryPage);
	expect(view.getByText('winter')).toBe(kept);
	api.mockResolvedValueOnce({ ...me, followersCount: 1 }).mockResolvedValueOnce([rows[1]]);
	await fireEvent.click(view.getByText(i18n.ts._viewFeedback.retryPage));
	await waitFor(() => expect(view.queryByText('spring')).toBeNull());
	expect(view.getByText('winter')).toBe(kept);
	expect(view.queryByText(i18n.ts._viewFeedback.retryPage)).toBeNull();
});

test('a newly private list disappears without a second fan request', async () => {
	const other = { id: 'other', username: 'other', followersVisibility: 'public' };
	api.mockResolvedValueOnce(other).mockResolvedValueOnce(rows);
	const view = render(FollowList, { props: { type: 'followers', acct: 'other' }, global });
	await view.findByText('winter');
	api.mockResolvedValueOnce({ ...other, followersVisibility: 'private' });
	refresh.mock.calls[0][0]();
	await view.findByText(i18n.ts.private);
	expect(view.queryByText('winter')).toBeNull();
	expect(api).toHaveBeenCalledTimes(3);
});
