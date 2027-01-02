/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { EventEmitter } from 'node:events';
import { ContextIdFactory } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';
import { WebSocket } from 'ws';
import { ChatService } from '@/core/ChatService.js';
import { RoleService } from '@/core/RoleService.js';
import { DI } from '@/di-symbols.js';
import type { JsonObject } from '@/misc/json-value.js';
import type { MiAccessToken, MiMeta, MiRole, MiUser } from '@/models/_.js';
import Connection, { CREDENTIAL_REVALIDATION_DELAY, type ConnectionRequest } from '@/server/api/stream/Connection.js';
import type { AuthenticateService } from '@/server/api/AuthenticateService.js';
import type { CacheService } from '@/core/CacheService.js';
import type { ChannelFollowingService } from '@/core/ChannelFollowingService.js';
import type { ChannelMutingService } from '@/core/ChannelMutingService.js';
import type { NotificationService } from '@/core/NotificationService.js';
import type { ModuleRef } from '@nestjs/core';
import type { NoteEntityService } from '@/core/entities/NoteEntityService.js';

describe('management stream permissions', () => {
	const connected = { type: 'connected', body: { id: 'a' } };
	let app: TestingModule;

	beforeAll(async () => {
		app = await Test.createTestingModule({
			providers: [
				Connection, RoleService,
				{ provide: DI.meta, useValue: { rootUserId: 'owner', federation: 'none' } },
				{ provide: ChatService, useValue: mock<ChatService>() },
			],
		}).useMocker(() => mock()).compile();
	});

	beforeEach(() => {
		vi.mocked(app.get(ChatService).getChatAvailability).mockResolvedValue({ read: true, write: true });
		vi.spyOn(app.get(RoleService), 'getUserRoles').mockImplementation(async id => [
			mock<MiRole>({
				target: id === 'conditional' ? 'conditional' : 'manual',
				isModerator: ['staff', 'legacyAdmin', 'conditional'].includes(id),
				isAdministrator: id === 'legacyAdmin',
			}),
		]);
	});

	afterAll(async () => {
		await app.close();
	});

	async function session(userId: string | null, permission?: string[]) {
		const context = ContextIdFactory.create();
		app.registerRequestByContextId<ConnectionRequest>({
			user: userId == null ? null : mock<MiUser>({ id: userId }),
			token: permission && mock<MiAccessToken>({ permission }),
		}, context);
		const connection = await app.resolve(Connection, context);
		const ws = mock<WebSocket>({ readyState: WebSocket.OPEN, bufferedAmount: 0 });
		const events = new EventEmitter();
		await connection.listen(events, ws);
		return { connection, ws, events };
	}

	async function connect(channel: string, userId: string | null, permission?: string[], params?: JsonObject) {
		const { connection, ws } = await session(userId, permission);
		try {
			await connection.connectChannel('a', params, channel, true);
			return ws.send.mock.calls.map(([data]) => JSON.parse(data.toString()));
		} finally {
			connection.dispose();
		}
	}

	describe.each([
		{ channel: 'admin', kind: 'read:admin:stream' },
		{ channel: 'queueStats', kind: 'read:admin:queue' },
		{ channel: 'serverStats', kind: 'read:admin:server-info' },
	])('$channel', ({ channel, kind }) => {
		test.each([null, 'member', 'staff', 'conditional', 'legacyAdmin', 'owner'])('user %s', async user => {
			const allowed = user === 'owner' || (user === 'staff' && channel === 'admin');
			const expected = allowed ? [connected] : [];
			expect(await connect(channel, user)).toEqual(expected);
			if (user != null) {
				expect(await connect(channel, user, ['read:account', kind])).toEqual(expected);
				expect(await connect(channel, user, ['read:account'])).toEqual([]);
			}
		});
	});

	test('revoking a staff assignment detaches the report listener without closing the session', async () => {
		const { connection, ws, events } = await session('staff');
		try {
			await connection.connectChannel('a', undefined, 'admin');
			expect(events.listenerCount('adminStream:staff')).toBe(1);
			vi.mocked(app.get(RoleService).getUserRoles).mockResolvedValue([]);
			events.emit('adminStream:staff', { type: 'newAbuseUserReport', body: { id: 'report' } });
			await vi.waitFor(() => expect(events.listenerCount('adminStream:staff')).toBe(0));
			expect(ws.send).not.toHaveBeenCalled();
			expect(ws.close).not.toHaveBeenCalled();
		} finally {
			connection.dispose();
		}
	});

	test('a failed staff lookup does not create a subscription', async () => {
		vi.mocked(app.get(RoleService).getUserRoles).mockRejectedValue(new Error('roles unavailable'));
		expect(await connect('admin', 'staff')).toEqual([]);
	});

	test('a member can still subscribe to their chat with the correct scope', async () => {
		const params = { otherId: 'friend' };
		expect(await connect('chatUser', 'member', ['read:account', 'read:chat'], params)).toEqual([connected]);
		expect(await connect('chatUser', 'member', ['read:account'], params)).toEqual([]);
		vi.mocked(app.get(ChatService).getChatAvailability).mockResolvedValueOnce({ read: false, write: false });
		expect(await connect('chatUser', 'member', ['read:account', 'read:chat'], params)).toEqual([]);
	});

	test.each([
		{ scopes: undefined, expected: true },
		{ scopes: ['read:account'], expected: false },
		{ scopes: ['read:account', 'read:chat'], expected: true },
	])('main stream respects chat scope for private updates ($scopes)', async ({ scopes, expected }) => {
		const { connection, ws, events } = await session('member', scopes);
		try {
			await connection.connectChannel('a', undefined, 'main');
			expect(events.listenerCount('mainStream:member')).toBe(1);
			const updates = ['chatApprovalChanged', 'chatRoomLeft', 'chatRoomMuteChanged', 'chatRead', 'newChatMessage', 'chatHistoryChanged']
				.map(type => ({ type, body: { roomId: 'room' } }));
			for (const event of updates) events.emit('mainStream:member', event);
			expect(ws.send.mock.calls.map(([data]) => JSON.parse(data.toString()))).toEqual(expected
				? updates.map(event => ({ type: 'channel', body: { id: 'a', ...event } }))
				: []);
		} finally {
			connection.dispose();
		}
	});
});

describe('Connection credential revalidation', () => {
	let isCredentialValid: ReturnType<typeof vi.fn>;
	const connections: Connection[] = [];

	beforeEach(() => {
		vi.useFakeTimers();
		isCredentialValid = vi.fn(async () => true);
	});

	afterEach(() => {
		for (const connection of connections.splice(0)) connection.dispose();
		vi.useRealTimers();
	});

	async function prepare(request: ConnectionRequest) {
		const cache = <T>(value: T) => ({ fetch: vi.fn(async () => value) });
		const connection = new Connection(
			mock<ModuleRef>(),
			mock<NoteEntityService>(),
			mock<NotificationService>(),
			{
				userProfileCache: cache({ mutedInstances: [] }),
				userFollowingsCache: cache({}),
				userMutingsCache: cache(new Set()),
				userBlockedCache: cache(new Set()),
				userBlockingCache: cache(new Set()),
				renoteMutingsCache: cache(new Set()),
			} as unknown as CacheService,
			{ userFollowingChannelsCache: cache(new Set()) } as unknown as ChannelFollowingService,
			{ mutingChannelsCache: cache(new Set()) } as unknown as ChannelMutingService,
			{ isCredentialValid } as unknown as AuthenticateService,
			{ rootUserId: 'root' } as MiMeta,
			request,
		);
		connections.push(connection);
		await connection.init();
		return connection;
	}

	async function connect(request: ConnectionRequest) {
		const connection = await prepare(request);
		const ws = mock<WebSocket>({ readyState: WebSocket.OPEN, bufferedAmount: 0 });
		await connection.listen(new EventEmitter(), ws);
		return ws;
	}

	test('an abandoned upgrade leaves no periodic work', async () => {
		const connection = await prepare({ user: mock<MiUser>({ id: 'alice' }), token: null, credential: 'aliceToken' });
		const fetch = vi.spyOn(connection, 'fetch');
		await vi.advanceTimersByTimeAsync(CREDENTIAL_REVALIDATION_DELAY * 2);
		expect(fetch).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	test('slow visibility refreshes never overlap or resume after close', async () => {
		const ws = await connect({ user: mock<MiUser>({ id: 'alice' }), token: null });
		const connection = connections.at(-1)!;
		let finish!: () => void;
		const fetch = vi.spyOn(connection, 'fetch').mockImplementationOnce(() => new Promise<void>(resolve => {
			finish = resolve;
		}));
		await vi.advanceTimersByTimeAsync(35000);
		expect(fetch).toHaveBeenCalledOnce();
		connection.dispose();
		finish();
		await vi.advanceTimersByTimeAsync(20000);
		expect(fetch).toHaveBeenCalledOnce();
		expect(ws.close).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	test('a visibility refresh failure closes the stale stream', async () => {
		const ws = await connect({ user: mock<MiUser>({ id: 'alice' }), token: null });
		vi.spyOn(connections.at(-1)!, 'fetch').mockRejectedValueOnce(new Error('unavailable'));
		await vi.advanceTimersByTimeAsync(10000);
		expect(ws.close).toHaveBeenCalledWith(1011);
	});

	test('closes the connection when the credential is no longer valid', async () => {
		isCredentialValid.mockResolvedValue(false);
		const ws = await connect({ user: mock<MiUser>({ id: 'alice' }), token: null, credential: 'aliceToken' });

		await vi.advanceTimersByTimeAsync(CREDENTIAL_REVALIDATION_DELAY);

		expect(isCredentialValid).toHaveBeenCalledWith('aliceToken', 'alice', null);
		expect(ws.close).toHaveBeenCalledWith(1008);
	});

	test('checks the access token used for authentication', async () => {
		const token = mock<MiAccessToken>({ id: 'aliceApp' });
		const ws = await connect({ user: mock<MiUser>({ id: 'alice' }), token, credential: 'aliceAppToken' });

		await vi.advanceTimersByTimeAsync(CREDENTIAL_REVALIDATION_DELAY);

		expect(isCredentialValid).toHaveBeenCalledWith('aliceAppToken', 'alice', token);
		expect(ws.close).not.toHaveBeenCalled();
	});

	test('does not check before the delay elapses', async () => {
		await connect({ user: mock<MiUser>({ id: 'alice' }), token: null, credential: 'aliceToken' });

		await vi.advanceTimersByTimeAsync(CREDENTIAL_REVALIDATION_DELAY - 1000);

		expect(isCredentialValid).not.toHaveBeenCalled();
	});

	test('checks only once', async () => {
		await connect({ user: mock<MiUser>({ id: 'alice' }), token: null, credential: 'aliceToken' });

		await vi.advanceTimersByTimeAsync(CREDENTIAL_REVALIDATION_DELAY * 3);

		expect(isCredentialValid).toHaveBeenCalledOnce();
	});

	test('retries when the check fails', async () => {
		isCredentialValid
			.mockRejectedValueOnce(new Error('Connection terminated unexpectedly'))
			.mockResolvedValueOnce(false);
		const ws = await connect({ user: mock<MiUser>({ id: 'alice' }), token: null, credential: 'aliceToken' });

		await vi.advanceTimersByTimeAsync(CREDENTIAL_REVALIDATION_DELAY);
		expect(ws.close).not.toHaveBeenCalled();

		// 次回の定期処理で再試行する
		await vi.advanceTimersByTimeAsync(1000 * 10);
		expect(isCredentialValid).toHaveBeenCalledTimes(2);
		expect(ws.close).toHaveBeenCalledWith(1008);
	});
});
