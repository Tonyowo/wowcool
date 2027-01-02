/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import ChatHome from '@/pages/chat/home.vue';
import Messages from '@/pages/messages.vue';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import * as os from '@/os.js';
import { emitChatHomeInvalidated } from '@/pages/chat/state.js';
import { updateCurrentAccount } from '@/accounts.js';
import { useRouter } from '@/router.js';
import { beginApprovalCount } from '@/utility/chat-approvals.js';

vi.mock('@/i.js', async () => {
	const { reactive } = await import('vue');
	return { $i: reactive({ policies: { chatAvailability: 'available' } }) };
});
vi.mock('@/router.js', () => {
	const router = { currentRoute: { value: { path: '/my/messages' } }, replace: vi.fn(), push: vi.fn() };
	return { useRouter: () => router };
});
vi.mock('@/os.js', () => ({ confirm: vi.fn(), apiWithDialog: vi.fn() }));
vi.mock('@/pages/chat/state.js', () => ({ emitChatHomeInvalidated: vi.fn() }));
vi.mock('@/events.js', () => ({ useGlobalEvent: vi.fn(), globalEvents: { emit: vi.fn() } }));
vi.mock('@/accounts.js', () => ({ updateCurrentAccount: vi.fn() }));
vi.mock('@/components/MkStreamingNotificationsTimeline.vue', () => ({
	default: { props: ['excludeTypes'], template: '<div data-testid="activity" :data-excluded="excludeTypes?.join()"><slot name="empty"/></div>' },
}));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn().mockResolvedValue({ invitations: 0, myRequests: 0, pendingRequests: 0 }) }));
vi.mock('@/utility/paginator.js', () => ({ Paginator: class { constructor(public endpoint: string, public options: unknown) {} } }));
vi.mock('@/pages/chat/home.home.vue', () => ({ default: { props: ['query'], computed: { hasChoices(this: { query?: string }) { return !this.query; } }, template: '<div data-testid="conversations"><slot name="tools"/><slot/><button data-testid="discover" @click="$emit(\'discoverGroups\')"/></div>' } }));
vi.mock('@/pages/chat/home.groups.vue', () => ({ default: { template: '<div data-testid="groups"/>' } }));
vi.mock('@/pages/chat/room.vue', () => ({ default: { template: '<div data-testid="room"/>' } }));
vi.mock('@/components/MkNotesTimeline.vue', () => ({ default: { props: ['paginator'], template: '<div data-testid="private-notes" :data-visibility="paginator.options.params.visibility"/>' } }));

const PageHeader = {
	props: ['tab', 'tabs', 'actions'],
	template: '<section class="_pageScrollable"><slot name="header"/><slot/></section>',
};
const options = { global: { stubs: {
	XSeriesUpdates: true, XWorkAlerts: true, PageWithHeader: PageHeader, MkInfo: true, MkA: true,
	MkResult: { props: ['text', 'emptyIcon'], template: '<span :data-icon="emptyIcon">{{ text }}</span>' },
} } };
afterEach(() => { cleanup(); beginApprovalCount()(0); vi.clearAllMocks(); $i!.hasUnreadNotification = false; $i!.policies.chatAvailability = 'available'; });

describe('message destination', () => {
	test('uses a full directory for groups and preserves it beside an opened room', async () => {
		const view = render(Messages, { ...options, props: { tab: 'groups' } });
		const groups = view.getByTestId('groups');
		expect(view.queryByText(i18n.ts._messageCenter.pickChat)).toBeNull();
		await view.rerender({ roomId: 'anime', tab: undefined });
		expect(view.getByTestId('room')).toBeTruthy();
		expect(view.getByTestId('groups')).toBe(groups);
		await view.rerender({ roomId: undefined, tab: 'groups' });
		expect(view.getByTestId('groups')).toBe(groups);
		await view.rerender({ tab: 'conversation' });
		expect(view.queryByTestId('groups')).toBeNull();
		expect(view.getByText(i18n.ts._messageCenter.pickChat)).toBeTruthy();
	});

	test('a search with no selectable conversation hides the prompt and keeps the desktop rail', async () => {
		const view = render(Messages, { ...options, props: { tab: 'conversation' } });
		await view.findByText(i18n.ts._messageCenter.pickChat);
		const frame = view.container.firstElementChild!;
		const original = frame.className;
		await view.rerender({ q: 'no matches' });
		expect(view.queryByText(i18n.ts._messageCenter.pickChat)).toBeNull();
		expect(frame.className).toBe(original);
	});

	test('refreshes the inbox on network recovery and cached page restoration only while mounted', async ({ onTestFinished }) => {
		vi.useFakeTimers();
		onTestFinished(() => { vi.useRealTimers(); });
		const view = render(ChatHome, options);
		const restore = Object.assign(new Event('pageshow'), { persisted: true });
		window.dispatchEvent(new Event('pageshow'));
		await vi.advanceTimersByTimeAsync(180);
		expect(emitChatHomeInvalidated).not.toHaveBeenCalled();
		window.dispatchEvent(new Event('online'));
		window.dispatchEvent(restore);
		await vi.advanceTimersByTimeAsync(180);
		expect(emitChatHomeInvalidated).toHaveBeenCalledTimes(1);
		view.unmount();
		window.dispatchEvent(new Event('online'));
		window.dispatchEvent(restore);
		await vi.advanceTimersByTimeAsync(180);
		expect(emitChatHomeInvalidated).toHaveBeenCalledTimes(1);
	});

	test('only interactions override the default notification empty state', async () => {
		const view = render(ChatHome, { ...options, props: { tab: 'interactions' } });
		expect(view.getByText(i18n.ts._messageCenter.emptyInteractions).getAttribute('data-icon')).toBe('ti-message-heart');
		await fireEvent.click(view.getByRole('button', { name: i18n.ts.notifications }));
		expect(view.queryByText(i18n.ts._messageCenter.emptyInteractions)).toBeNull();
	});

	test('a hidden conversation sidebar defers its unread breakdown until returning to the inbox', async () => {
		vi.useFakeTimers();
		$i!.hasUnreadNotification = true;
		$i!.unreadNotificationsCount = 1;
		try {
			vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([] as unknown as DOMRectList);
			const view = render(Messages, { ...options, props: { roomId: 'anime' } });
			await vi.advanceTimersByTimeAsync(600);
			const requests = () => vi.mocked(misskeyApi).mock.calls.filter(([endpoint]) => endpoint === 'i/notifications');
			expect(requests()).toHaveLength(0);
			vi.mocked(misskeyApi).mockResolvedValueOnce([] as never);
			await view.rerender({ roomId: undefined });
			await vi.advanceTimersByTimeAsync(600);
			expect(requests()).toHaveLength(1);
		} finally {
			vi.restoreAllMocks();
			$i!.unreadNotificationsCount = 0;
			vi.useRealTimers();
		}
	});

	test('reading interactions acknowledges both IDs without clearing security alerts', async () => {
		vi.useFakeTimers();
		$i!.policies.chatAvailability = 'unavailable';
		$i!.hasUnreadNotification = true;
		$i!.unreadNotificationsCount = 3;
		const rows = [
			{ id: '1', isRead: false, type: 'mention', note: { id: 'post' } },
			{ id: '2', isRead: false, type: 'reply', note: { id: 'post' } },
			{ id: '3', isRead: false, type: 'login' },
		];
		try {
			vi.mocked(misskeyApi).mockResolvedValueOnce(rows as never);
			vi.mocked(os.confirm).mockResolvedValueOnce({ canceled: false });
			vi.mocked(os.apiWithDialog).mockResolvedValueOnce({ unreadCount: 1 } as never);
			const view = render(ChatHome, options);
			await vi.advanceTimersByTimeAsync(500);
			await fireEvent.click(view.getByRole('button', { name: i18n.ts._messageCenter.readActivity }));
			await vi.advanceTimersByTimeAsync(5);
			expect(os.apiWithDialog).toHaveBeenCalledExactlyOnceWith('notifications/read', { notificationIds: ['1', '2'] });
		} finally {
			$i!.unreadNotificationsCount = 0;
			vi.useRealTimers();
		}
	});

	test('only a complete unread snapshot splits badges and a reply mentioning the viewer counts once', async () => {
		vi.useFakeTimers();
		$i!.policies.chatAvailability = 'unavailable';
		$i!.hasUnreadNotification = true;
		$i!.unreadNotificationsCount = 3;
		const rows = [
			{ id: '1', isRead: false, type: 'mention', note: { id: 'post' } },
			{ id: '2', isRead: false, type: 'reply', note: { id: 'post' } },
			{ id: '3', isRead: false, type: 'login' },
		];
		try {
			vi.mocked(misskeyApi).mockResolvedValueOnce(rows as never).mockResolvedValueOnce(rows as never);
			const view = render(ChatHome, options);
			await vi.advanceTimersByTimeAsync(500);
			expect(misskeyApi).toHaveBeenCalledWith('i/notifications', { limit: 100, markAsRead: false }, undefined, expect.anything());
			for (const title of [i18n.ts._community.interactions, i18n.ts.notifications]) {
				expect(view.getByText(title).closest('button')?.textContent).toContain('1');
			}
			$i!.unreadNotificationsCount = 4;
			await vi.advanceTimersByTimeAsync(500);
			expect(misskeyApi).toHaveBeenCalledTimes(2);
			expect(view.queryAllByText('1')).toHaveLength(0);
			expect(view.getByRole('button', { name: i18n.ts._communityContent.readAll })).toBeTruthy();
			expect(os.apiWithDialog).not.toHaveBeenCalled();
		} finally {
			$i!.unreadNotificationsCount = 0;
			vi.useRealTimers();
		}
	});

	test('a late chat summary cannot restore the unread badge after a confirmed receipt', async () => {
		const pending = Promise.withResolvers<never>();
		vi.mocked(misskeyApi).mockReturnValueOnce(pending.promise);
		vi.mocked(os.confirm).mockResolvedValueOnce({ canceled: false });
		$i!.hasUnreadChatMessages = true;
		try {
			const view = render(ChatHome, options);
			await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.readChats }));
			await vi.waitFor(() => expect(emitChatHomeInvalidated).toHaveBeenCalledTimes(1));
			pending.resolve({ unreadConversations: 5 } as never);
			await new Promise(resolve => setTimeout(resolve, 0));
			expect(view.queryByText('5')).toBeNull();
			expect(updateCurrentAccount).toHaveBeenCalledExactlyOnceWith({ hasUnreadChatMessages: false });
		} finally {
			$i!.hasUnreadChatMessages = false;
		}
	});

	test('a failed chat receipt preserves its badge and retry action without clearing notifications', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ unreadConversations: 3 } as never);
		vi.mocked(os.confirm).mockResolvedValueOnce({ canceled: false });
		vi.mocked(os.apiWithDialog).mockRejectedValueOnce(new Error('offline'));
		const view = render(ChatHome, options);
		const read = await view.findByRole('button', { name: i18n.ts._community.readChats });
		await fireEvent.click(read);
		await new Promise(resolve => setTimeout(resolve, 0));
		expect(os.apiWithDialog).toHaveBeenCalledExactlyOnceWith('chat/read-all', {});
		expect(view.getByText('3').closest('button')).toBe(view.getByText(i18n.ts._communityContent.chat).closest('button'));
		expect(emitChatHomeInvalidated).not.toHaveBeenCalled();
		expect(updateCurrentAccount).not.toHaveBeenCalledWith({ hasUnreadChatMessages: false });
		expect(view.getByRole('button', { name: i18n.ts._community.readChats })).toBe(read);
	});

	test('keeps one header and panel while restoring each scroll offset on primary tab changes', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ unreadConversations: 123 } as never);
		const view = render(ChatHome, { ...options, props: { filter: 'unread', q: 'example' } });
		const chat = view.getByText(i18n.ts._communityContent.chat);
		const panel = view.container.firstElementChild!;
		const layout = panel.className;
		const page = panel.querySelector('._pageScrollable')!;
		expect(await view.findByText('99+')).toBeTruthy();
		expect(view.queryByText(i18n.ts._messageCenter.pickChat)).toBeNull();
		for (const title of [i18n.ts._community.interactions, i18n.ts.notifications, i18n.ts._communityContent.chat]) {
			page.scrollTop = 320;
			await fireEvent.click(view.getByText(title));
			expect(page.scrollTop).toBe(title === i18n.ts._communityContent.chat ? 320 : 0);
			expect(panel.className).toBe(layout);
			expect(view.getByText(i18n.ts._communityContent.chat)).toBe(chat);
			expect(view.getByText(title).closest('button')?.getAttribute('aria-pressed')).toBe('true');
		}
		expect(useRouter().replace).toHaveBeenCalledWith('/my/messages', { query: { tab: 'notifications', filter: 'unread', q: 'example' } });
		expect(os.apiWithDialog).not.toHaveBeenCalled();
	});

	test('leaves the conversation list mounted when opening activity or groups from a chat detail sidebar', async () => {
		const view = render(ChatHome, { ...options, props: { side: true, filter: 'direct' } });
		const list = view.getByTestId('conversations');
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.interactions }));
		expect(useRouter().push).toHaveBeenCalledWith('/my/messages', { query: { tab: 'interactions', filter: 'direct' } });
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityLayout.chatGroups }));
		expect(useRouter().push).toHaveBeenCalledWith('/my/messages', { query: { tab: 'groups', filter: 'direct' } });
		expect(view.getByTestId('conversations')).toBe(list);
		expect(useRouter().replace).not.toHaveBeenCalled();
	});

	test.each([false, true])('opens the interest group directory directly from an empty chat list (side=%s)', async side => {
		const view = render(ChatHome, { ...options, props: { side } });
		await fireEvent.click(view.getByTestId('discover'));
		const router = useRouter();
		expect(side ? router.push : router.replace).toHaveBeenCalledExactlyOnceWith('/my/messages', { query: { tab: 'groups', focus: 'discover' } });
		expect(view.queryByTestId('conversations') != null).toBe(side);
	});

	test('blocks group discovery on read-only accounts while keeping joined groups accessible', async () => {
		$i!.policies.chatAvailability = 'readonly';
		const view = render(ChatHome, options);
		await fireEvent.click(view.getByTestId('discover'));
		expect(useRouter().replace).not.toHaveBeenCalled();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityLayout.chatGroups }));
		expect(useRouter().replace).toHaveBeenCalledExactlyOnceWith('/my/messages', { query: { tab: 'groups' } });
	});

	test('separates notifications and interactions and retains group and direct post shortcuts', async () => {
		const view = render(ChatHome, options);
		expect(view.getByTestId('conversations')).toBeTruthy();
		expect(view.queryByRole('button', { name: i18n.ts._communityContent.direct })).toBeNull();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityLayout.chatGroups }));
		expect(view.getByTestId('groups')).toBeTruthy();
		expect(useRouter().replace).toHaveBeenCalledWith('/my/messages', { query: { tab: 'groups' } });
		await fireEvent.click(view.getByRole('button', { name: i18n.ts.notifications }));
		expect(view.getByTestId('activity').getAttribute('data-excluded')).toContain('reaction');
		expect(view.getByTestId('activity').getAttribute('data-excluded')).not.toContain('app');
		expect(view.queryByRole('button', { name: i18n.ts._communityContent.direct })).toBeNull();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.interactions }));
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.mentions }));
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityContent.direct }));
		expect(view.getByTestId('private-notes').getAttribute('data-visibility')).toBe('specified');
		expect(view.queryByTestId('activity')).toBeNull();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.interactions }));
		expect(useRouter().replace).toHaveBeenCalledWith('/my/messages', { query: { tab: 'interactions' } });
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.likes }));
		expect(view.getByTestId('activity').getAttribute('data-excluded')).not.toContain('reaction');
		expect(view.getByTestId('activity').getAttribute('data-excluded')).toContain('mention');
		expect(view.queryByTestId('private-notes')).toBeNull();
	});
	test('chat-disabled accounts retain private notes without requesting unavailable chat APIs', async () => {
		$i!.policies.chatAvailability = 'unavailable';
		const view = render(ChatHome, options);
		expect(view.getByTestId('activity')).toBeTruthy();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts.notifications }));
		expect(view.getByTestId('activity').getAttribute('data-excluded')).toContain('reaction');
		expect(view.getByTestId('activity').getAttribute('data-excluded')).not.toContain('app');
		expect(view.queryByRole('button', { name: i18n.ts._communityContent.direct })).toBeNull();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.interactions }));
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._community.mentions }));
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityContent.direct }));
		expect(view.getByTestId('private-notes')).toBeTruthy();
		expect(view.queryByTestId('conversations')).toBeNull();
		expect(view.queryByTestId('groups')).toBeNull();
		expect(misskeyApi).not.toHaveBeenCalled();
	});

	test('keeps approvals separate from mark all as read, including while viewing another tab', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ unreadConversations: 0, pendingRequests: 2, invitations: 0, myRequests: 0 } as never);
		const view = render(ChatHome, options);
		await view.findByText(i18n.ts._community.approvals);
		expect(view.queryByRole('button', { name: i18n.ts._community.readChats })).toBeNull();
		await fireEvent.click(view.getByText(i18n.ts._community.interactions));
		expect(view.getByRole('img', { name: i18n.ts._community.approvals })).toBeTruthy();
		beginApprovalCount()(0);
		await vi.waitFor(() => expect(view.queryByRole('img', { name: i18n.ts._community.approvals })).toBeNull());
	});

	test('links directly to a real pending queue and returns without losing the conversation filter', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ pendingRequests: 2, invitations: 0, myRequests: 0 } as never);
		const view = render(ChatHome, { ...options, props: { filter: 'unread' } });
		await fireEvent.click(await view.findByText(i18n.ts._community.approvals));
		expect(useRouter().replace).toHaveBeenLastCalledWith('/my/messages', { query: { tab: 'groups', focus: 'approvals', filter: 'unread' } });
		await fireEvent.click(view.getByText(i18n.ts._messageCenter.backToChats));
		expect(view.getByTestId('conversations')).toBeTruthy();
	});

	test('keeps the comments category in the activity URL, not in a chat task', async () => {
		const view = render(ChatHome, { ...options, props: { tab: 'interactions', category: 'comments' } });
		expect(view.getByTestId('activity').getAttribute('data-excluded')).not.toContain('reply');
		await fireEvent.click(view.getByText(i18n.ts._community.likes));
		expect(useRouter().replace).toHaveBeenLastCalledWith('/my/messages', { query: { tab: 'interactions', category: 'likes' } });
	});

	test('read-only chat permits a confirmed chat read without starting a conversation or clearing activity', async () => {
		$i!.policies.chatAvailability = 'readonly';
		vi.mocked(misskeyApi).mockResolvedValueOnce({ unreadConversations: 1 } as never);
		vi.mocked(os.confirm).mockResolvedValue({ canceled: false });
		const view = render(ChatHome, options);
		expect(view.queryByRole('button', { name: i18n.ts._communityLayout.newChat })).toBeNull();
		expect(view.queryByText(i18n.ts._community.approvals)).toBeNull();
		const read = await view.findByRole('button', { name: i18n.ts._community.readChats });
		read.click();
		read.click();
		await vi.waitFor(() => expect(emitChatHomeInvalidated).toHaveBeenCalledTimes(1));
		expect(os.confirm).toHaveBeenCalledWith(expect.objectContaining({ text: i18n.ts._messageCenter.chatReadScope }));
		expect(os.apiWithDialog).toHaveBeenCalledExactlyOnceWith('chat/read-all', {});
	});

	test('work reminders use a separate receipt and do not clear chat messages', async () => {
		$i!.policies.chatAvailability = 'unavailable';
		const receipt = 'release:2026-12-16';
		vi.mocked(misskeyApi).mockResolvedValueOnce({ items: [{ title: '星空', id: 'work', unread: receipt, receipt, enabled: true }] } as never)
			.mockResolvedValueOnce(undefined as never).mockResolvedValueOnce({ items: [] } as never);
		vi.mocked(os.confirm).mockResolvedValue({ canceled: false });
		const view = render(ChatHome, {
			global: { stubs: { ...options.global.stubs, XWorkAlerts: false } },
			props: { tab: 'notifications' },
		});
		await fireEvent.click(await view.findByRole('button', { name: i18n.ts._messageCenter.readSystem }));
		await vi.waitFor(() => expect(misskeyApi).toHaveBeenCalledWith('i/registry/set', {
			scope: ['client', 'community', 'work_calendar'], key: '*', value: { work: receipt },
		}, undefined, expect.anything()));
		expect(emitChatHomeInvalidated).not.toHaveBeenCalled();
	});

	test('series-only unread state can be cleared without touching chats', async () => {
		$i!.policies.chatAvailability = 'unavailable';
		vi.mocked(misskeyApi).mockResolvedValueOnce([{ postId: 'p1', userId: 'u1', username: 'artist', series: '夜行' }] as never);
		vi.mocked(os.confirm).mockResolvedValue({ canceled: false });
		const view = render(ChatHome, {
			global: { stubs: { ...options.global.stubs, XSeriesUpdates: false } },
			props: { tab: 'notifications' },
		});
		await fireEvent.click(await view.findByRole('button', { name: i18n.ts._messageCenter.readSystem }));
		await vi.waitFor(() => expect(view.queryByText(i18n.ts._watchlist.read)).toBeNull());
		expect(misskeyApi).toHaveBeenCalledWith('i/registry/set', {
			scope: ['client', 'community', 'gallery_seen'], key: '*', value: { postId: 'p1' },
		}, undefined, expect.anything());
		expect(emitChatHomeInvalidated).not.toHaveBeenCalled();
	});

	test('cancel leaves all scopes unchanged and a confirmed activity read excludes chat', async () => {
		$i!.hasUnreadNotification = true;
		vi.mocked(os.confirm).mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false });
		const view = render(ChatHome, { ...options, props: { tab: 'notifications' } });
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityContent.readAll }));
		expect(os.apiWithDialog).not.toHaveBeenCalled();
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityContent.readAll }));
		expect(os.confirm).toHaveBeenCalledWith(expect.objectContaining({ text: i18n.ts._messageCenter.activityReadScope }));
		expect(os.apiWithDialog).toHaveBeenCalledExactlyOnceWith('notifications/mark-all-as-read', {});
		expect(updateCurrentAccount).toHaveBeenCalledWith({ hasUnreadNotification: false, unreadNotificationsCount: 0 });
		expect(emitChatHomeInvalidated).not.toHaveBeenCalled();
	});
});

test('security and achievements are distinct from interaction activity', async () => {
	const view = render(ChatHome, { ...options, props: { tab: 'notifications' } });
	const excludes = () => view.getByTestId('activity').getAttribute('data-excluded')?.split(',');
	await fireEvent.click(view.getByText(i18n.ts.security));
	expect(useRouter().replace).toHaveBeenLastCalledWith('/my/messages', { query: { tab: 'notifications', category: 'security' } });
	expect(excludes()).not.toContain('login');
	expect(excludes()).not.toContain('createToken');
	expect(excludes()).toContain('achievementEarned');
	await fireEvent.click(view.getByText(i18n.ts.achievements));
	expect(useRouter().replace).toHaveBeenLastCalledWith('/my/messages', { query: { tab: 'notifications', category: 'achievements' } });
	expect(excludes()).not.toContain('achievementEarned');
	expect(excludes()).toContain('login');
	expect(excludes()).toContain('reaction');
});

test('restores notification filters from the URL and discards invalid filters', async () => {
	const view = render(ChatHome, { ...options, props: { tab: 'notifications', category: 'security' } });
	const selected = (title: string) => view.getByRole('button', { name: title }).getAttribute('aria-pressed');
	expect(selected(i18n.ts.security)).toBe('true');
	await view.rerender({ category: 'achievements' });
	expect(selected(i18n.ts.achievements)).toBe('true');
	await fireEvent.click(view.getByText(i18n.ts.all));
	expect(useRouter().replace).toHaveBeenLastCalledWith('/my/messages', { query: { tab: 'notifications' } });
	await view.rerender({ category: 'comments' });
	expect(selected(i18n.ts.all)).toBe('true');
});
