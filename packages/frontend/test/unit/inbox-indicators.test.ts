/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, test, vi } from 'vitest';
import { unref } from 'vue';
import { navbarItemDef } from '@/navbar.js';
import { $i } from '@/i.js';
import { beginApprovalCount, pendingApprovals, refreshApprovals } from '@/utility/chat-approvals.js';
import { misskeyApi } from '@/utility/misskey-api.js';

vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));

vi.mock('@/i.js', async () => {
	const { reactive } = await import('vue');
	return { $i: reactive({ username: 'viewer', hasUnreadNotification: false, hasUnreadChatMessages: false, unreadNotificationsCount: 0, policies: { chatAvailability: 'available' } }) };
});
vi.mock('@/os.js', () => ({}));
vi.mock('@/ui/_common_/common.js', () => ({ openToolsMenu: vi.fn() }));
vi.mock('@/utility/lookup.js', () => ({ lookup: vi.fn() }));
vi.mock('@/utility/clear-cache.js', () => ({ clearCache: vi.fn() }));
vi.mock('@/utility/unison-reload.js', () => ({ unisonReload: vi.fn() }));

beforeEach(() => {
	$i!.hasUnreadNotification = false;
	$i!.hasUnreadChatMessages = false;
	$i!.policies.chatAvailability = 'available';
	beginApprovalCount()(0);
});

describe('inbox navigation indicators', () => {
	test('lights both message links for an actionable queue independently of unread chat and notifications', () => {
		beginApprovalCount()(2);
		expect(unref(navbarItemDef.messages.indicated)).toBe(true);
		expect(unref(navbarItemDef.chat.indicated)).toBe(true);
		expect(unref(navbarItemDef.notifications.indicated)).toBe(false);
		expect($i!.hasUnreadChatMessages).toBe(false);
		$i!.policies.chatAvailability = 'readonly';
		expect(unref(navbarItemDef.messages.indicated)).toBe(false);
		$i!.policies.chatAvailability = 'available';
		$i!.hasUnreadChatMessages = true;
		beginApprovalCount()(0);
		expect(unref(navbarItemDef.messages.indicated)).toBe(true);
		$i!.hasUnreadChatMessages = false;
		expect(unref(navbarItemDef.messages.indicated)).toBe(false);
	});

	test('merges simultaneous approval changes and ignores late responses or invalid counts', async ({ onTestFinished }) => {
		vi.useFakeTimers();
		onTestFinished(() => { vi.useRealTimers(); });
		const previous = beginApprovalCount();
		vi.mocked(misskeyApi).mockResolvedValueOnce({ count: 3 });
		refreshApprovals();
		refreshApprovals();
		await vi.advanceTimersByTimeAsync(310);
		expect(misskeyApi).toHaveBeenCalledTimes(1);
		expect(pendingApprovals.value).toBe(3);
		previous(0);
		beginApprovalCount()(-1);
		expect(pendingApprovals.value).toBe(3);
		vi.mocked(misskeyApi).mockRejectedValueOnce(new Error('offline'));
		refreshApprovals();
		await vi.advanceTimersByTimeAsync(310);
		expect(pendingApprovals.value).toBe(3);
		refreshApprovals();
		beginApprovalCount()(0);
		await vi.advanceTimersByTimeAsync(310);
		expect(pendingApprovals.value).toBe(0);
		expect(misskeyApi).toHaveBeenCalledTimes(2);
	});

	test('a failed fallback does not discard a slow valid summary or revive stale data', async ({ onTestFinished }) => {
		vi.useFakeTimers();
		onTestFinished(() => { vi.useRealTimers(); });
		vi.mocked(misskeyApi).mockRejectedValueOnce(new Error('offline'));
		refreshApprovals();
		const applySummary = beginApprovalCount();
		await vi.advanceTimersByTimeAsync(310);
		applySummary(2);
		expect(pendingApprovals.value).toBe(2);
		const slow = beginApprovalCount();
		beginApprovalCount()(0);
		slow(2);
		expect(pendingApprovals.value).toBe(0);
	});

	test('announcements and inaccessible chat do not light the inbox', () => {
		$i!.hasUnreadAnnouncement = true;
		expect(unref(navbarItemDef.messages.indicated)).toBe(false);
		$i!.policies.chatAvailability = 'unavailable';
		$i!.hasUnreadChatMessages = true;
		expect(unref(navbarItemDef.messages.indicated)).toBe(false);
		$i!.hasUnreadAnnouncement = false;
	});

	test('notifications light the unified inbox and the optional notification shortcut', () => {
		$i!.hasUnreadNotification = true;
		expect(unref(navbarItemDef.notifications.indicated)).toBe(true);
		expect(unref(navbarItemDef.messages.indicated)).toBe(true);
		expect($i!.hasUnreadChatMessages).toBe(false);
	});
	test('reading activity leaves the inbox marked until chats are also read', () => {
		$i!.hasUnreadChatMessages = true;
		$i!.hasUnreadNotification = true;
		$i!.hasUnreadNotification = false;
		expect(unref(navbarItemDef.messages.indicated)).toBe(true);
		$i!.hasUnreadChatMessages = false;
		expect(unref(navbarItemDef.messages.indicated)).toBe(false);
	});
	test('chat messages do not light the notification shortcut', () => {
		$i!.hasUnreadChatMessages = true;
		expect(unref(navbarItemDef.messages.indicated)).toBe(true);
		expect(unref(navbarItemDef.notifications.indicated)).toBe(false);
	});
	test('both conversation shortcuts share a destination while legacy private notes remain available', () => {
		expect(navbarItemDef.messages.to).toBe('/my/messages');
		expect(navbarItemDef.chat.to).toBe(navbarItemDef.messages.to);
		$i!.policies.chatAvailability = 'unavailable';
		expect(unref(navbarItemDef.messages.show)).toBe(true);
		expect(unref(navbarItemDef.chat.show)).toBe(true);
		expect(unref(navbarItemDef.notifications.show)).toBe(true);
	});
});
