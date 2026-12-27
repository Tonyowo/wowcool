/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { EventEmitter } from 'node:events';
import { ContextIdFactory } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';
import { WebSocket } from 'ws';
import { ChatService } from '@/core/ChatService.js';
import { RoleService } from '@/core/RoleService.js';
import { DI } from '@/di-symbols.js';
import type { JsonObject } from '@/misc/json-value.js';
import type { MiAccessToken, MiRole, MiUser } from '@/models/_.js';
import Connection, { type ConnectionRequest } from '@/server/api/stream/Connection.js';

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
	});
});
