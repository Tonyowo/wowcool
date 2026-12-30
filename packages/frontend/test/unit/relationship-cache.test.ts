/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { render } from '@testing-library/vue';
import { invalidateRelationships, profileContentKey, useRelationshipRefresh } from '@/pages/user/relationship-cache.js';

const channel = vi.hoisted(() => ({ id: 'main', on: vi.fn(), dispose: vi.fn() }));
const stream = vi.hoisted(() => ({ on: vi.fn(), off: vi.fn(), useChannel: () => channel }));
vi.mock('@/stream.js', () => ({ useStream: () => stream }));

test('refreshes cached relationships once on changes and preserves other visits', async () => {
	const visible = ref(true);
	const refresh = vi.fn();
	const List = defineComponent({
		setup() {
			useRelationshipRefresh(refresh);
			return () => h('div');
		},
	});
	const view = render(defineComponent({
		setup: () => () => h(KeepAlive, {}, { default: () => visible.value ? h(List) : null }),
	}));
	async function toggle() {
		visible.value = !visible.value;
		await nextTick();
	}
	await toggle();
	await toggle();
	expect(refresh).not.toHaveBeenCalled();
	await toggle();
	invalidateRelationships();
	invalidateRelationships();
	await toggle();
	expect(refresh).toHaveBeenCalledTimes(1);
	await toggle();
	channel.on.mock.calls.find(([event]) => event === 'followed')![1]();
	await toggle();
	expect(refresh).toHaveBeenCalledTimes(2);
	view.unmount();
	expect(channel.dispose).toHaveBeenCalledTimes(1);
});

test('active lists coalesce stream and menu updates, deferring hidden changes', async () => {
	vi.useFakeTimers();
	channel.on.mockClear();
	const refresh = vi.fn();
	const visible = ref(true);
	const List = defineComponent({
		setup() {
			useRelationshipRefresh(refresh, true);
			return () => h('div');
		},
	});
	const view = render(defineComponent({
		setup: () => () => h(KeepAlive, {}, { default: () => visible.value ? h(List) : null }),
	}));
	try {
		invalidateRelationships();
		channel.on.mock.calls.find(([event]) => event === 'unfollow')![1]();
		vi.advanceTimersByTime(300);
		expect(refresh).toHaveBeenCalledTimes(1);
		invalidateRelationships();
		visible.value = false;
		await nextTick();
		vi.advanceTimersByTime(300);
		expect(refresh).toHaveBeenCalledTimes(1);
		visible.value = true;
		await nextTick();
		expect(refresh).toHaveBeenCalledTimes(2);
	} finally {
		view.unmount();
		vi.useRealTimers();
	}
});

test('content access refreshes on membership changes but skips pending requests', () => {
	vi.useFakeTimers();
	channel.on.mockClear();
	const refresh = vi.fn();
	const view = render(defineComponent({
		setup() {
			useRelationshipRefresh(refresh, true, true);
			return () => h('div');
		},
	}));
	try {
		expect(channel.on.mock.calls.map(([event]) => event)).not.toContain('receiveFollowRequest');
		channel.on.mock.calls.find(([event]) => event === 'relationshipsChanged')![1]();
		vi.advanceTimersByTime(300);
		expect(refresh).toHaveBeenCalledTimes(1);
	} finally {
		view.unmount();
		vi.useRealTimers();
	}
});

test('new incoming requests refresh the open inbox in one batch', () => {
	vi.useFakeTimers();
	channel.on.mockClear();
	const refresh = vi.fn();
	const view = render(defineComponent({
		setup() {
			useRelationshipRefresh(refresh, true);
			return () => h('div');
		},
	}));
	try {
		const receive = channel.on.mock.calls.find(([event]) => event === 'receiveFollowRequest')![1];
		receive();
		receive();
		vi.advanceTimersByTime(200);
		expect(refresh).toHaveBeenCalledOnce();
		receive();
		view.unmount();
		vi.advanceTimersByTime(200);
		expect(refresh).toHaveBeenCalledOnce();
	} finally {
		vi.useRealTimers();
	}
});

test('withdrawals, relationship changes and main-channel recovery coalesce and dispose', () => {
	vi.useFakeTimers();
	channel.on.mockClear();
	stream.on.mockClear();
	const refresh = vi.fn();
	const view = render(defineComponent({
		setup() {
			useRelationshipRefresh(refresh, true);
			return () => h('div');
		},
	}));
	try {
		const dispatch = (event: string) => channel.on.mock.calls.find(([type]) => type === event)![1]();
		const disconnect = stream.on.mock.calls.find(([type]) => type === '_disconnected_')![1];
		const connect = stream.on.mock.calls.find(([type]) => type === 'connected')![1];
		dispatch('followRequestResolved');
		dispatch('relationshipsChanged');
		vi.advanceTimersByTime(200);
		expect(refresh).toHaveBeenCalledOnce();
		disconnect();
		connect({ id: 'different' });
		vi.advanceTimersByTime(200);
		expect(refresh).toHaveBeenCalledOnce();
		connect({ id: 'main' });
		vi.advanceTimersByTime(200);
		expect(refresh).toHaveBeenCalledTimes(2);
		view.unmount();
		expect(stream.off).toHaveBeenCalledWith('connected', connect);
		expect(stream.off).toHaveBeenCalledWith('_disconnected_', disconnect);
	} finally {
		vi.useRealTimers();
	}
});

test('invalidates profile content when mutual access changes without losing follower access', () => {
	const follows = { isFollowing: true };
	const key = profileContentKey(follows);
	expect(profileContentKey({ ...follows, isFollowed: true })).not.toBe(key);
	expect(profileContentKey({ ...follows, isFollowed: false })).toBe(key);
	expect(profileContentKey({ ...follows, isBlocking: true })).not.toBe(key);
	expect(profileContentKey({ ...follows, isBlocked: true })).not.toBe(key);
	expect(profileContentKey({ isFollowed: true })).toBe(profileContentKey({}));
	expect(profileContentKey(null)).not.toBe(key);
});
