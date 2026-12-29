/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/vue';
import { nextTick } from 'vue';
import { userDetailed } from '../../.storybook/fakes.js';
import MkFollowButton from '@/components/MkFollowButton.vue';
import { i18n } from '@/i18n.js';
import { globalEvents } from '@/events.js';
import { prefer } from '@/preferences.js';
import { PreferencesManager } from '@/preferences/manager.js';
import { instance } from '@/instance.js';
import { refreshCurrentAccount } from '@/accounts.js';

const { api, login, ask, claim } = vi.hoisted(() => ({ api: vi.fn(), login: vi.fn(), ask: vi.fn(), claim: vi.fn() }));
vi.mock('@/i.js', () => ({ $i: { id: 'viewer', followingCount: 0 } }));
vi.mock('@/accounts.js', () => ({ refreshCurrentAccount: vi.fn() }));
vi.mock('@/utility/please-login.js', () => ({ pleaseLogin: login }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/utility/haptic.js', () => ({ haptic: vi.fn() }));
vi.mock('@/utility/achievements.js', () => ({ claimAchievement: claim }));
vi.mock('@/instance.js', () => ({ instance: { federation: 'none' } }));
vi.mock('@/os.js', () => ({ confirm: ask, alert: vi.fn() }));
vi.mock('@/stream.js', () => ({ useStream: () => ({ useChannel: () => ({ on: vi.fn(), dispose: vi.fn() }) }) }));

afterEach(() => {
	cleanup();
	prefer.s.alwaysConfirmFollow = false;
	instance.federation = 'none';
	vi.restoreAllMocks();
	vi.resetAllMocks();
});

const user = { ...userDetailed('one', 'user', null), isFollowing: false, hasPendingFollowRequestFromYou: false };
const global = { stubs: { MkLoading: true } };

test('fresh preferences avoid confirmation for public follows and preserve the saved preference', () => {
	const preferences = (saved?: boolean) => new PreferencesManager({
		load: () => saved === undefined ? null : {
			id: 'id', type: 'main', name: 'test', version: '1', modifiedAt: 1,
			preferences: { alwaysConfirmFollow: [[{}, saved, {}]] },
		},
		save: vi.fn(), cloudGet: vi.fn(), cloudSet: vi.fn(), cloudGetBulk: vi.fn(),
	}, null);
	expect(preferences().s.alwaysConfirmFollow).toBe(false);
	expect(preferences(true).s.alwaysConfirmFollow).toBe(true);
	expect(preferences(false).s.alwaysConfirmFollow).toBe(false);
});

test('a public follow resolves once even if its HTTP response is lost, and undo needs confirmation', async () => {
	const events = vi.spyOn(globalEvents, 'emit');
	login.mockResolvedValue(true);
	api.mockRejectedValueOnce(new Error('connection dropped')).mockResolvedValueOnce([{ id: user.id, isFollowing: true }]);
	const view = render(MkFollowButton, { props: { user, full: true, relation: true }, global });
	const button = view.getByRole('button');
	button.click();
	button.click();
	await view.findByText(i18n.ts._communityRelations.followed);
	expect(api.mock.calls.map(call => call[0])).toEqual(['following/create', 'users/relation']);
	expect(events).toHaveBeenCalledWith('followConfirmed', user.id);
	expect(ask).not.toHaveBeenCalled();
	ask.mockResolvedValueOnce({ canceled: true });
	button.click();
	await waitFor(() => expect(ask).toHaveBeenCalledOnce());
	await view.findByText(i18n.ts._communityRelations.followed);
	expect(ask).toHaveBeenCalledWith(expect.objectContaining({ okText: i18n.ts.unfollow }));
	expect(api).toHaveBeenCalledTimes(2);
	ask.mockResolvedValueOnce({ canceled: false });
	api.mockResolvedValueOnce({}).mockResolvedValueOnce([{ id: user.id, isFollowing: false }]);
	button.click();
	await view.findByText(i18n.ts.follow);
	expect(events).toHaveBeenCalledWith('unfollowConfirmed', user.id);
});

test.each(['locked', 'remote', 'preference'])('%s still asks before sending any follow request', async scenario => {
	instance.federation = 'all';
	prefer.s.alwaysConfirmFollow = scenario === 'preference';
	login.mockResolvedValue(true);
	ask.mockResolvedValueOnce({ canceled: true });
	const target = { ...user, isLocked: scenario === 'locked', host: scenario === 'remote' ? 'photo.example.invalid' : null };
	const view = render(MkFollowButton, { props: { user: target, full: true }, global });
	view.getByRole('button').click();
	await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.objectContaining({ okText: scenario === 'preference' ? i18n.ts.follow : i18n.ts.followRequest })));
	expect(api).not.toHaveBeenCalled();
});

test('a new-account approval rule produces a pending request only, including after a failed relationship read', async () => {
	const events = vi.spyOn(globalEvents, 'emit');
	login.mockResolvedValue(true);
	api.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'))
		.mockResolvedValueOnce([{ id: user.id, isFollowing: false, hasPendingFollowRequestFromYou: true }]);
	const view = render(MkFollowButton, { props: { user, full: true }, global });
	view.getByRole('button').click();
	(await view.findByRole('button', { name: i18n.ts.retry })).click();
	await view.findByText(i18n.ts.followRequestPending);
	expect(api.mock.calls.map(call => call[0])).toEqual(['following/create', 'users/relation', 'users/relation']);
	expect(events).toHaveBeenCalledWith('followRequested', user.id);
	expect(events).not.toHaveBeenCalledWith('followConfirmed', user.id);
	expect(claim).not.toHaveBeenCalled();
	ask.mockResolvedValueOnce({ canceled: false });
	api.mockResolvedValueOnce({}).mockResolvedValueOnce([{ id: user.id, isFollowing: false, hasPendingFollowRequestFromYou: false }]);
	view.getByRole('button').click();
	await view.findByText(i18n.ts.follow);
	expect(ask).toHaveBeenCalledOnce();
	expect(api.mock.calls.at(-2)?.[0]).toBe('following/requests/cancel');
	expect(events).not.toHaveBeenCalledWith('unfollowConfirmed', user.id);
});

test.each(['write', 'read', 'pending', 'offline', 'replace'])('leaving setup during a follow still reconciles the original target (%s)', async scenario => {
	const events = vi.spyOn(globalEvents, 'emit');
	const write = Promise.withResolvers<void>();
	const read = Promise.withResolvers<unknown>();
	login.mockResolvedValue(true);
	api.mockReturnValueOnce(write.promise).mockReturnValueOnce(read.promise);
	const view = render(MkFollowButton, { props: { user, full: true }, global });
	view.getByRole('button').click();
	await waitFor(() => expect(api).toHaveBeenCalledOnce());
	if (scenario === 'read') {
		write.resolve();
		await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
	}
	if (scenario === 'replace') await view.rerender({ user: { ...user, id: 'two' } });
	else view.unmount();
	write.resolve();
	await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
	expect(api.mock.calls[1].slice(0, 2)).toEqual(['users/relation', { userId: user.id }]);
	if (scenario === 'offline') {
		read.reject(new Error('offline'));
		await waitFor(() => expect(refreshCurrentAccount).toHaveBeenCalledWith(true));
		expect(events).not.toHaveBeenCalledWith('followConfirmed', user.id);
		return;
	}
	read.resolve({ id: user.id, isFollowing: scenario !== 'pending', hasPendingFollowRequestFromYou: scenario === 'pending' });
	await waitFor(() => expect(events).toHaveBeenCalledWith(scenario === 'pending' ? 'followRequested' : 'followConfirmed', user.id));
	if (scenario === 'pending') expect(events).not.toHaveBeenCalledWith('followConfirmed', user.id);
	if (scenario === 'replace') expect(view.getByText(i18n.ts.follow)).toBeTruthy();
});

test('rapid clicks start one follow action and a replaced target cancels the pending action', async () => {
	const deferred = Promise.withResolvers<boolean>();
	login.mockReturnValue(deferred.promise);
	const view = render(MkFollowButton, { props: { user }, global });
	const button = view.getByRole('button');
	button.click();
	button.click();
	expect(login).toHaveBeenCalledOnce();
	await view.rerender({ user: { ...user, id: 'two' } });
	deferred.resolve(true);
	await nextTick();
	expect(api).not.toHaveBeenCalled();
});

test('an unknown relationship only retries the read, never a follow', async () => {
	api.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ isFollowing: true });
	const view = render(MkFollowButton, { props: { user: { ...user, isFollowing: undefined }, full: true }, global });
	await view.findByRole('button', { name: i18n.ts.retry });
	window.dispatchEvent(new Event('online'));
	await waitFor(() => expect(view.getByText(i18n.ts.youFollowing)).toBeTruthy());
	expect(api.mock.calls.map(call => call[0])).toEqual(['users/relation', 'users/relation']);
});

test('an unlocked account awaiting approval shows a pending state without a permanent spinner', () => {
	const view = render(MkFollowButton, { props: { user: { ...user, isLocked: false, hasPendingFollowRequestFromYou: true }, full: true }, global });
	expect(view.getByText(i18n.ts.followRequestPending)).toBeTruthy();
	expect(view.queryByText(i18n.ts.processing)).toBeNull();
});

test('limited federation permits managing existing contacts only and blocks hide follow actions', async () => {
	const remote = { ...user, host: 'photo.example.invalid' };
	const view = render(MkFollowButton, { props: { user: remote, full: true, relation: true }, global });
	expect(view.queryByRole('button')).toBeNull();
	await view.rerender({ user: { ...remote, isFollowing: true, isFollowed: true } });
	expect(view.getByText(i18n.ts._communityRelations.mutual)).toBeTruthy();
	await view.rerender({ user: { ...user, isBlocking: true } });
	expect(view.queryByRole('button')).toBeNull();
	await view.rerender({ user: { ...user, isBlocked: true } });
	expect(view.queryByRole('button')).toBeNull();
});

test('an icon-only action has a name and disappears when the relation resolves as blocked', async () => {
	const deferred = Promise.withResolvers<{ isFollowing: boolean; isBlocked: boolean }>();
	api.mockReturnValueOnce(deferred.promise);
	const view = render(MkFollowButton, { props: { user: { ...user, isFollowing: undefined } }, global });
	expect(view.getByRole('button', { name: i18n.ts.loading })).toBeTruthy();
	deferred.resolve({ isFollowing: false, isBlocked: true });
	await waitFor(() => expect(view.queryByRole('button')).toBeNull());
});
