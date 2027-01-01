/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import Groups from '@/pages/chat/home.groups.vue';
import Members from '@/pages/chat/room.members.vue';
import { globalEvents } from '@/events.js';
import type { entities } from 'misskey-js';
import { i18n } from '@/i18n.js';

const mocks = vi.hoisted(() => ({
	user: { policies: { chatAvailability: 'available' } },
	api: vi.fn(), submit: vi.fn(), toast: vi.fn(), confirm: vi.fn(), inputText: vi.fn(), alert: vi.fn(),
}));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/i.js', () => ({ $i: mocks.user, ensureSignin: () => mocks.user }));
vi.mock('@/os.js', () => ({ apiWithDialog: mocks.submit, toast: mocks.toast, confirm: mocks.confirm, inputText: mocks.inputText, alert: mocks.alert }));
vi.mock('@/router.js', () => ({ useRouter: () => ({}) }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkFolder.vue', () => ({ default: { template: '<section><slot name="label"/><slot/><slot name="footer"/></section>' } }));
vi.mock('@/components/MkUserCardMini.vue', () => ({ default: { props: ['user'], template: '<span>{{ user.username }}</span>' } }));
vi.mock('@/components/MkInput.vue', () => ({ default: {} }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<aside><slot/></aside>' } }));
vi.mock('@/pages/chat/XRoom.vue', () => ({ default: { props: ['room'], template: '<span>{{ room.name }}</span>' } }));

function directory() {
	return render(Groups, {
		props: { focusTarget: null, tasks: [], summaryFailed: false },
		global: { stubs: { MkLoading: true, MkResult: { props: ['text'], template: '<div>{{ text }}<slot/></div>' } } },
	});
}

function queue(count = 0) {
	return render(Groups, {
		props: { focusTarget: 'approvals', tasks: count ? [{ target: 'approvals', label: '待审批', count }] : [], summaryFailed: false },
		global: { stubs: { MkA: { template: '<div><slot/></div>' }, MkLoading: true, MkResult: { props: ['text'], template: '<p>{{ text }}</p>' } } },
	});
}

const room = { id: 'r', name: '画社', memberCount: 3, maxMembers: 20, owner: { username: 'owner' }, canManageJoinRequests: true, pendingRequestCount: 31 };
const request = (id: number) => ({ id: String(id), roomId: 'r', createdAt: '2026-01-01T12:00:00Z', user: { username: 'artist' + id }, userId: 'user' + id });
afterEach(() => {
	cleanup();
	vi.resetAllMocks();
	mocks.user.policies.chatAvailability = 'available';
});

test('avoids displaying redundant room filters when all rooms are managed', async () => {
	mocks.api.mockResolvedValueOnce([{ ...room, myRole: 'owner' }])
		.mockResolvedValueOnce([{ room: { ...room, id: 'other', name: '观影会', myRole: 'admin' } }]);
	const view = directory();
	await view.findByText('观影会');
	expect(view.getByText('画社')).toBeTruthy();
	expect(view.queryByRole('group', { name: i18n.ts.filter })).toBeNull();
});

test('keeps small mixed directories free of redundant filter rows', async () => {
	mocks.api.mockResolvedValueOnce([{ ...room, myRole: 'owner' }])
		.mockResolvedValueOnce([{ room: { ...room, id: 'joined', name: '动画社', myRole: 'member' } }]);
	const view = directory();
	await view.findByText('动画社');
	expect(view.getByText('画社')).toBeTruthy();
	expect(view.queryByRole('group', { name: i18n.ts.filter })).toBeNull();
});

test('filters by membership and management, deduplicating rooms returned by both endpoints', async () => {
	const owned = { ...room, myRole: 'owner' };
	mocks.api.mockResolvedValueOnce([owned]).mockResolvedValueOnce([
		{ room: owned },
		...Array.from({ length: 4 }, (_, i) => ({ room: { ...room, id: String(i), name: 'Group ' + i, myRole: 'member' } })),
		{ room: { ...room, id: 'joined', name: '动画社', myRole: 'member' } },
	]);
	const view = directory();
	await view.findByText('动画社');
	expect(view.getAllByText('画社')).toHaveLength(1);
	await fireEvent.click(view.getByText(i18n.ts._groupChat.member));
	expect(view.queryByText('画社')).toBeNull();
	expect(view.getByText('动画社')).toBeTruthy();
	await fireEvent.click(view.getByText(i18n.ts._groupChat.managed));
	expect(view.queryByText('动画社')).toBeNull();
	expect(view.getByText('画社')).toBeTruthy();
});

test('does not declare an empty collection before the last page and clears an obsolete filter', async () => {
	mocks.api.mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => ({ ...room, id: String(i), myRole: 'owner' })))
		.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
	const view = directory();
	await fireEvent.click(await view.findByText(i18n.ts._groupChat.member));
	expect(view.queryByText(i18n.ts._groupChat.noGroups)).toBeNull();
	await fireEvent.click(view.getByText(i18n.ts.loadMore));
	await vi.waitFor(() => expect(view.getAllByText('画社')).toHaveLength(100));
	expect(view.queryByRole('group', { name: i18n.ts.filter })).toBeNull();
});

test('does not open the approval API for a room without approval permission', async () => {
	mocks.api.mockResolvedValueOnce([{ ...room, canManageJoinRequests: false }]).mockResolvedValueOnce([]);
	const view = queue();
	await view.findByText(i18n.ts._messageCenter.noTasks);
	expect(mocks.api.mock.calls.map(call => call[0])).toEqual(['chat/rooms/owned', 'chat/rooms/joining']);
});

test('opens the first authorized queue, paginates by request ID and suppresses writes for read-only accounts', async () => {
	mocks.user.policies.chatAvailability = 'readonly';
	mocks.api.mockResolvedValueOnce([room]).mockResolvedValueOnce([])
		.mockResolvedValueOnce(Array.from({ length: 30 }, (_, i) => request(31 - i))).mockResolvedValueOnce([request(1)]);
	const view = queue();
	await view.findByText('artist31');
	await fireEvent.click(view.getByText(i18n.ts.loadMore));
	await view.findByText('artist1');
	expect(mocks.api).toHaveBeenLastCalledWith('chat/rooms/requests/list', { roomId: 'r', limit: 30, untilId: '2' }, undefined, expect.anything());
	expect(view.queryByText(i18n.ts._messageCenter.accept)).toBeNull();
	expect(view.queryByText(i18n.ts._messageCenter.decline)).toBeNull();
	expect(view.queryByText(i18n.ts.loadMore)).toBeNull();
});

test('retries a failed queue and locks both decisions during a pending approval', async () => {
	mocks.api.mockResolvedValueOnce([room]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([request(1)]);
	mocks.api.mockReturnValue(new Promise(() => {}));
	const view = queue();
	await fireEvent.click(await view.findByText(i18n.ts.retry));
	const accept = await view.findByText(i18n.ts._messageCenter.accept);
	accept.click();
	view.getByText(i18n.ts._messageCenter.decline).click();
	expect(mocks.submit).not.toHaveBeenCalled();
	expect(mocks.confirm).not.toHaveBeenCalled();
	expect(mocks.api.mock.calls.filter(([name]) => name.endsWith('/accept'))).toHaveLength(1);
	expect(mocks.api.mock.calls.at(-1)?.slice(0, 2)).toEqual(['chat/rooms/requests/accept', { roomId: 'r', userId: 'user1', requestId: '1' }]);
});

test('clears the open queue when another moderator resolves the last request', async () => {
	mocks.api.mockResolvedValueOnce([{ ...room, pendingRequestCount: 1 }]).mockResolvedValueOnce([])
		.mockResolvedValueOnce([request(1)]).mockResolvedValueOnce([{ ...room, pendingRequestCount: 0 }]).mockResolvedValueOnce([]);
	const view = queue(1);
	await view.findByText('artist1');
	await view.rerender({ tasks: [] });
	await view.findByText(i18n.ts._messageCenter.noTasks);
	expect(view.queryByText('artist1')).toBeNull();
});

function invalidate(roomId = room.id) {
	globalEvents.emit('chatRoomCollectionsInvalidated', { roomId, scopes: ['requests', 'counts', 'joiningRooms', 'ownedRooms'] });
}

const membership = (id: number) => ({ id: 'member' + id, roomId: room.id, userId: request(id).userId, user: request(id).user });

test('keeps the next card and room order stable while another approval is syncing', async () => {
	const other = { ...room, id: 'z', name: '剧场', pendingRequestCount: 1, memberCount: 8 };
	const read = Promise.withResolvers<unknown[]>();
	mocks.api.mockResolvedValueOnce([{ ...room, pendingRequestCount: 2 }, other]).mockResolvedValueOnce([])
		.mockResolvedValueOnce([request(2), request(1)]).mockResolvedValueOnce(membership(2))
		.mockResolvedValueOnce([other, { ...room, pendingRequestCount: 1 }]).mockResolvedValueOnce([])
		.mockReturnValueOnce(read.promise);
	const view = queue(3);
	const row = await view.findByText('artist1');
	await fireEvent.click(view.getAllByText(i18n.ts._messageCenter.accept)[0]);
	await vi.waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(7));
	expect(view.queryByText('artist2')).toBeNull();
	expect(view.getByText('artist1')).toBe(row);
	expect(view.container.textContent!.indexOf('画社')).toBeLessThan(view.container.textContent!.indexOf('剧场'));
	await view.rerender({ tasks: [{ target: 'approvals', label: '', count: 2 }] });
	read.resolve([request(1)]);
	await vi.waitFor(() => expect(view.getByText('artist1')).toBe(row));
	expect(mocks.api).toHaveBeenCalledTimes(7);
	expect(mocks.submit).not.toHaveBeenCalled();
});

test('retries the failed next page with the same cursor without dropping or locking the first page', async () => {
	mocks.api.mockResolvedValueOnce([room]).mockResolvedValueOnce([])
		.mockResolvedValueOnce(Array.from({ length: 30 }, (_, i) => request(31 - i)))
		.mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce([request(1)]);
	const view = queue();
	const row = await view.findByText('artist31');
	await fireEvent.click(view.getByText(i18n.ts.loadMore));
	await fireEvent.click(await view.findByText(i18n.ts.retry));
	await view.findByText('artist1');
	expect(view.getByText('artist31')).toBe(row);
	expect(mocks.api.mock.calls.slice(-2).map(call => call[1].untilId)).toEqual(['2', '2']);
});

test('keeps the other request actionable after a network error and ignores a stale reconciliation', async () => {
	const delayed = Promise.withResolvers<unknown[]>();
	mocks.api.mockResolvedValueOnce([{ ...room, pendingRequestCount: 2 }]).mockResolvedValueOnce([])
		.mockResolvedValueOnce([request(2), request(1)]).mockRejectedValueOnce(new TypeError())
		.mockResolvedValueOnce([room]).mockResolvedValueOnce([]).mockReturnValueOnce(delayed.promise)
		.mockResolvedValueOnce(membership(1)).mockResolvedValueOnce([{ ...room, pendingRequestCount: 1 }])
		.mockResolvedValueOnce([]).mockResolvedValueOnce([request(2)]);
	const view = queue(2);
	const row = await view.findByText('artist2');
	await fireEvent.click(view.getAllByText(i18n.ts._messageCenter.accept)[0]);
	await vi.waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(7));
	expect(mocks.toast).toHaveBeenCalledOnce();
	await fireEvent.click(view.getAllByText(i18n.ts._messageCenter.accept)[1]);
	await vi.waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(11));
	delayed.resolve([request(2), request(1)]);
	await new Promise(resolve => setTimeout(resolve, 0));
	expect(view.queryByText('artist1')).toBeNull();
	expect(view.getByText('artist2')).toBe(row);
});

test('does not reject after permission was withdrawn during a confirmation', async () => {
	const decision = Promise.withResolvers<{ canceled: boolean }>();
	mocks.confirm.mockReturnValueOnce(decision.promise);
	mocks.api.mockResolvedValueOnce([room]).mockResolvedValueOnce([])
		.mockResolvedValueOnce([request(1)]).mockResolvedValueOnce([{ ...room, canManageJoinRequests: false }]).mockResolvedValueOnce([]);
	const view = queue(1);
	await fireEvent.click(await view.findByText(i18n.ts._messageCenter.decline));
	invalidate();
	invalidate();
	await view.findByText(i18n.ts._messageCenter.noTasks);
	decision.resolve({ canceled: false });
	await new Promise(resolve => setTimeout(resolve, 0));
	expect(mocks.api).toHaveBeenCalledTimes(5);
	expect(view.queryByText('artist1')).toBeNull();
});

test('hides the old private list on an explicit queue permission error', async () => {
	mocks.api.mockResolvedValueOnce([room]).mockResolvedValueOnce([]).mockResolvedValueOnce([request(1)])
		.mockResolvedValueOnce([room]).mockResolvedValueOnce([]).mockRejectedValueOnce({ code: 'FORBIDDEN' });
	const view = queue(1);
	await view.findByText('artist1');
	invalidate();
	await view.findByText(i18n.ts._messageCenter.noTasks);
	expect(view.queryByText('artist1')).toBeNull();
});

function members(overrides: Partial<entities.ChatRoom> = {}) {
	return render(Members, {
		props: { room: { ...room, ...overrides } as entities.ChatRoom },
		global: { stubs: { MkA: { template: '<div><slot/></div>' }, MkError: true } },
	});
}

test('cancels a pending kick when another manager promotes its target', async () => {
	const confirm = Promise.withResolvers<{ canceled: boolean }>();
	mocks.confirm.mockReturnValueOnce(confirm.promise);
	mocks.api.mockResolvedValueOnce([membership(1)]).mockResolvedValueOnce([{ ...membership(1), role: 'admin' }]);
	const view = members({ canManageJoinRequests: false, canKickMembers: true });
	await fireEvent.click(await view.findByText(i18n.ts.manage));
	await fireEvent.click(view.getByText(i18n.ts._messageCenter.kickMember));
	await view.rerender({ revision: 1 });
	await view.findByText(i18n.ts._groupChat.admin);
	expect(view.queryByText(i18n.ts.manage)).toBeNull();
	confirm.resolve({ canceled: false });
	await new Promise(resolve => setTimeout(resolve, 0));
	expect(mocks.submit).not.toHaveBeenCalled();
});

test('retains loaded members on a refresh and discards a late snapshot after another change', async () => {
	const delayed = Promise.withResolvers<unknown[]>();
	const page = Array.from({ length: 50 }, (_, i) => membership(i + 1));
	mocks.api.mockResolvedValueOnce(page).mockResolvedValueOnce([membership(51)])
		.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(page.slice(1).concat(membership(51)));
	const view = members({ canManageJoinRequests: false });
	await fireEvent.click(await view.findByText(i18n.ts._groupChat.moreMembers));
	const row = await view.findByText('artist51');
	await view.rerender({ revision: 1 });
	await vi.waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(3));
	expect(view.getByText('artist51')).toBe(row);
	await view.rerender({ revision: 2 });
	await vi.waitFor(() => expect(view.queryByText('artist1')).toBeNull());
	delayed.resolve(page);
	await new Promise(resolve => setTimeout(resolve, 0));
	expect(view.queryByText('artist1')).toBeNull();
	expect(view.getByText('artist51')).toBe(row);
	expect(mocks.api.mock.calls.at(-1)?.[1].limit).toBe(51);
});

test.each(['0x10', '1e3', '2days'])('rejects non-decimal mute duration %s without changing the member', async hours => {
	mocks.api.mockResolvedValueOnce([membership(1)]);
	mocks.inputText.mockResolvedValueOnce({ canceled: false, result: '' }).mockResolvedValueOnce({ canceled: false, result: hours });
	const view = members({ canManageJoinRequests: false, canMuteMembers: true });
	await fireEvent.click(await view.findByText(i18n.ts.manage));
	await fireEvent.click(view.getByText(i18n.ts._groupChat.mute));
	await vi.waitFor(() => expect(mocks.alert).toHaveBeenCalledWith({ type: 'warning', text: i18n.ts._groupChat.invalidHours }));
	expect(mocks.submit).not.toHaveBeenCalled();
});

test('a group owner can lift a group mute but cannot lift or bypass a site restriction', async () => {
	const target = { ...membership(1), isSpeakMuted: true, speakMutedById: null };
	mocks.api.mockResolvedValueOnce([target]).mockResolvedValueOnce([{ ...target, speakMutedById: 'actor' }]);
	const view = members({ canManageJoinRequests: false, canManageAdmins: true, canMuteMembers: true });
	await fireEvent.click(await view.findByText(i18n.ts.manage));
	expect(view.queryByText(i18n.ts._groupChat.unmute)).toBeNull();
	expect(view.queryByText(i18n.ts._messageCenter.transferOwner)).toBeNull();
	await view.rerender({ revision: 1 });
	await view.findByText(i18n.ts._groupChat.unmute);
	expect(view.getByText(i18n.ts._messageCenter.transferOwner)).toBeTruthy();
});

test('updates a group member queue only for its room and clears the final request', async () => {
	mocks.api.mockResolvedValueOnce([]).mockResolvedValueOnce([request(1)])
		.mockResolvedValueOnce({ ...room, pendingRequestCount: 0 }).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
	const view = members();
	await view.findByText('artist1');
	invalidate('other');
	await new Promise(resolve => setTimeout(resolve, 0));
	expect(mocks.api).toHaveBeenCalledTimes(2);
	invalidate();
	invalidate();
	await vi.waitFor(() => expect(view.queryByText('artist1')).toBeNull());
	expect(mocks.api).toHaveBeenCalledTimes(5);
});

test('member review applies a decision once, without a blocking wait dialog', async () => {
	mocks.api.mockResolvedValueOnce([]).mockResolvedValueOnce([request(2), request(1)])
		.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ...room, pendingRequestCount: 1 })
		.mockResolvedValueOnce([request(1)]).mockResolvedValueOnce([]);
	mocks.confirm.mockResolvedValueOnce({ canceled: false });
	const view = members();
	const row = await view.findByText('artist1');
	const action = view.getAllByText(i18n.ts._groupChat.reject)[0];
	action.click();
	action.click();
	await vi.waitFor(() => expect(view.queryByText('artist2')).toBeNull());
	await vi.waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(6));
	expect(mocks.submit).not.toHaveBeenCalled();
	expect(mocks.confirm).toHaveBeenCalledOnce();
	expect(view.getByText('artist1')).toBe(row);
});

test('a review signal waits for current permissions before requesting private lists', async () => {
	const show = Promise.withResolvers<object>();
	mocks.api.mockResolvedValueOnce([]).mockResolvedValueOnce([request(1)])
		.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockReturnValueOnce(show.promise);
	const view = members({ canInvite: true, canBanMembers: true });
	await view.findByText('artist1');
	invalidate();
	await vi.waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(5));
	expect(mocks.api.mock.calls.at(-1)?.[0]).toBe('chat/rooms/show');
	show.resolve({ ...room, canManageJoinRequests: false });
	await vi.waitFor(() => expect(view.queryByText('artist1')).toBeNull());
	expect(mocks.api).toHaveBeenCalledTimes(5);
});

test('a revoked member permission wins over a late queue response', async () => {
	const delayed = Promise.withResolvers<unknown[]>();
	mocks.api.mockResolvedValueOnce([]).mockResolvedValueOnce([request(1)])
		.mockResolvedValueOnce([]).mockReturnValueOnce(delayed.promise).mockResolvedValueOnce({ ...room, canManageJoinRequests: false });
	const view = members();
	await view.findByText('artist1');
	await view.rerender({ revision: 1 });
	await vi.waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(4));
	invalidate();
	await vi.waitFor(() => expect(view.queryByText('artist1')).toBeNull());
	delayed.resolve([request(1)]);
	await new Promise(resolve => setTimeout(resolve, 0));
	expect(view.queryByText('artist1')).toBeNull();
});

test('coalesces stream and HTTP approvals and removes a request handled elsewhere without an error dialog', async () => {
	const decision = Promise.withResolvers<void>();
	mocks.api.mockResolvedValueOnce([{ ...room, pendingRequestCount: 1 }]).mockResolvedValueOnce([])
		.mockResolvedValueOnce([request(1)]).mockReturnValueOnce(decision.promise)
		.mockResolvedValueOnce([{ ...room, pendingRequestCount: 0 }]).mockResolvedValueOnce([]);
	const view = queue(1);
	await fireEvent.click(await view.findByText(i18n.ts._messageCenter.accept));
	invalidate();
	decision.reject({ code: 'NO_SUCH_REQUEST' });
	await view.findByText(i18n.ts._messageCenter.noTasks);
	await vi.waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(6));
	expect(mocks.toast).not.toHaveBeenCalled();
	expect(mocks.submit).not.toHaveBeenCalled();
});

test.each(['available', 'readonly'])('an empty group directory shows each permitted action just once (%s)', async availability => {
	mocks.user.policies.chatAvailability = availability;
	mocks.api.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
	const view = directory();
	await view.findByText(i18n.ts._groupChat.noGroups);
	for (const name of [i18n.ts._community.newGroup, i18n.ts._community.joinLink, i18n.ts._community.publicRooms]) {
		expect(view.queryAllByRole('button', { name })).toHaveLength(availability === 'available' ? 1 : 0);
	}
	expect(view.queryByRole('button', { name: i18n.ts._messageCenter.groupHub }) != null).toBe(availability === 'available');
});

test('repeated join taps open one prompt and cancellation releases the trigger', async () => {
	mocks.api.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
	mocks.inputText.mockResolvedValue({ canceled: true });
	const view = directory();
	const join = await view.findByRole('button', { name: i18n.ts._community.joinLink });
	join.click();
	join.click();
	expect(mocks.inputText).toHaveBeenCalledTimes(1);
	expect(mocks.inputText).toHaveBeenCalledWith(expect.objectContaining({ minLength: 1 }));
	await new Promise(resolve => window.setTimeout(resolve, 0));
	join.click();
	expect(mocks.inputText).toHaveBeenCalledTimes(2);
});
