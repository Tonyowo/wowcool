/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { EventEmitter } from 'events';
import type { Duplex } from 'node:stream';
import { Inject, Injectable } from '@nestjs/common';
import * as Redis from 'ioredis';
import * as WebSocket from 'ws';
import { DI } from '@/di-symbols.js';
import Logger from '@/logger.js';
import type { MiAccessToken } from '@/models/_.js';
import { bindThis } from '@/decorators.js';
import type { MiLocalUser } from '@/models/User.js';
import { UserService } from '@/core/UserService.js';
import type { GlobalEvents } from '@/core/GlobalEventService.js';
import { AuthenticateService, AuthenticationError } from './AuthenticateService.js';
import MainStreamConnection, { ConnectionRequest } from './stream/Connection.js';
import { StreamingChannelFanout } from './stream/StreamingChannelFanout.js';
import type * as http from 'node:http';
import { ContextIdFactory, ModuleRef } from '@nestjs/core';

@Injectable()
export class StreamingApiServerService {
	readonly #logger = new Logger('streaming');
	#stopListening: (() => void) | null = null;
	#draining: Promise<void> | null = null;
	#wss: WebSocket.WebSocketServer;
	#connections = new Map<WebSocket.WebSocket, number>();
	#cleanConnectionsIntervalId: NodeJS.Timeout | null = null;
	#activeUsers = new Map<MiLocalUser['id'], { connections: number; intervalId: NodeJS.Timeout; }>();
	#userConnections = new Map<MiLocalUser['id'], Map<WebSocket.WebSocket, { stream: MainStreamConnection; user: MiLocalUser; app: MiAccessToken | null; }>>();

	constructor(
		@Inject(DI.redisForSub)
		private redisForSub: Redis.Redis,

		private moduleRef: ModuleRef,
		private authenticateService: AuthenticateService,
		private usersService: UserService,
	) {
	}

	@bindThis
	public attach(server: http.Server): void {
		if (this.#stopListening || this.#draining) throw new Error('Streaming server already attached');
		this.#wss = new WebSocket.WebSocketServer({
			noServer: true,
			maxPayload: 1024 * 1024, // 1MiB
			perMessageDeflate: false,
		});

		let stopping = false;
		const upgrade = async (request: http.IncomingMessage, socket: Duplex, head: Buffer) => {
			if (request.url == null) {
				socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
				socket.destroy();
				return;
			}

			const q = new URL(request.url, `http://${request.headers.host}`).searchParams;

			let user: MiLocalUser | null = null;
			let app: MiAccessToken | null = null;

			// https://datatracker.ietf.org/doc/html/rfc6750.html#section-2.1
			// Note that the standard WHATWG WebSocket API does not support setting any headers,
			// but non-browser apps may still be able to set it.
			const token = request.headers.authorization?.startsWith('Bearer ')
				? request.headers.authorization.slice(7)
				: q.get('i');

			try {
				[user, app] = await this.authenticateService.authenticate(token);

				if (app !== null && !app.permission.some(p => p === 'read:account')) {
					throw new AuthenticationError('Your app does not have necessary permissions to use websocket API.');
				}
			} catch (e) {
				if (e instanceof AuthenticationError) {
					socket.write([
						'HTTP/1.1 401 Unauthorized',
						'WWW-Authenticate: Bearer realm="Misskey", error="invalid_token", error_description="Failed to authenticate"',
					].join('\r\n') + '\r\n\r\n');
				} else {
					socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
				}
				socket.destroy();
				return;
			}

			if (!user || user.isSuspended || user.isDeleted) {
				socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
				socket.destroy();
				return;
			}

			const contextId = ContextIdFactory.create();
			this.moduleRef.registerRequestByContextId<ConnectionRequest>({
				user,
				token: app,
				credential: token,
			}, contextId);
			let stream: MainStreamConnection;
			try {
				stream = await this.moduleRef.create(MainStreamConnection, contextId);
				await stream.init();
			} catch {
				if (!socket.destroyed) socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
				return;
			}
			if (socket.destroyed || stopping) {
				socket.destroy();
				return;
			}

			this.#wss.handleUpgrade(request, socket, head, (ws) => {
				this.#wss.emit('connection', ws, request, {
					stream, user, app,
				});
			});
		};
		server.on('upgrade', upgrade);

		const fanout = new StreamingChannelFanout();
		const dispatch = (_: string, data: string) => {
			const parsed = JSON.parse(data);
			if (parsed.channel === 'internal') {
				this.onInternalEvent(parsed.message);
			}
			fanout.dispatch(parsed.channel, parsed.message);
		};
		this.redisForSub.on('message', dispatch);
		this.#stopListening = () => {
			stopping = true;
			server.off('upgrade', upgrade);
			this.redisForSub.off('message', dispatch);
		};

		this.#wss.on('connection', (connection: WebSocket.WebSocket, request: http.IncomingMessage, ctx: {
			stream: MainStreamConnection,
			user: MiLocalUser | null;
			app: MiAccessToken | null;
		}) => {
			const { stream, user, app } = ctx;

			// A reverse proxy can interrupt a frame during an upstream switch.
			// Keep ws validation intact and let the close handler own all cleanup.
			connection.on('error', (error: NodeJS.ErrnoException) => {
				connection.terminate();
				this.#logger.warn('WebSocket connection terminated', { code: error.code });
			});

			const ev = new EventEmitter();

			// チャンネルの購読 (ev へのリスナー登録) を索引に反映するため、listen より前に登録する
			const detachFromFanout = fanout.attach(ev);

			connection.once('close', () => {
				ev.removeAllListeners();
				stream.dispose();
				detachFromFanout();
				this.#connections.delete(connection);
				if (user) this.onUserDisconnected(user, connection);
			});

			stream.listen(ev, connection);
			this.#connections.set(connection, Date.now());
			if (user) this.onUserConnected(user, connection, app, stream);

			connection.on('pong', () => {
				if (this.#connections.has(connection)) this.#connections.set(connection, Date.now());
			});
		});

		// 一定期間通信が無いコネクションは実際には切断されている可能性があるため定期的にterminateする
		this.#cleanConnectionsIntervalId = setInterval(() => {
			const now = Date.now();
			for (const [connection, lastActive] of this.#connections.entries()) {
				if (now - lastActive > 1000 * 60 * 2) {
					connection.terminate();
					this.#connections.delete(connection);
				} else {
					connection.ping();
				}
			}
		}, 1000 * 60);
	}

	@bindThis
	private onInternalEvent(message: GlobalEvents['internal']['payload']): void {
		switch (message.type) {
			case 'blockingCreated':
			case 'blockingDeleted':
			case 'mutingChanged': {
				const ids = message.type === 'mutingChanged' ? [message.body.muterId] : [message.body.blockerId, message.body.blockeeId];
				for (const id of ids) {
					for (const { stream } of this.#userConnections.get(id)?.values() ?? []) stream.refreshFilters();
				}
				break;
			}
			case 'userChangeSuspendedState': {
				if (message.body.isSuspended) {
					this.closeUserConnections(message.body.id, () => true);
				}
				break;
			}
			case 'userChangeDeletedState': {
				if (message.body.isDeleted) {
					this.closeUserConnections(message.body.id, () => true);
				}
				break;
			}
			case 'userTokenRegenerated': {
				// ネイティブトークンで認証された接続をすべて切断する
				this.closeUserConnections(message.body.id, ({ app }) => app == null);
				break;
			}
			case 'accessTokenRevoked': {
				const { id } = message.body;
				this.closeUserConnections(message.body.userId, ({ app }) => app != null && app.id === id);
				break;
			}
			default:
				break;
		}
	}

	@bindThis
	private closeUserConnections(
		userId: MiLocalUser['id'],
		predicate: (ctx: { user: MiLocalUser; app: MiAccessToken | null; }) => boolean,
	): void {
		const connections = this.#userConnections.get(userId);
		if (!connections) return;

		for (const [connection, ctx] of connections) {
			if (!predicate(ctx)) continue;
			// close 後 (CLOSING) は ws が送信を破棄し、受信は Connection 側の readyState チェックで無視される
			connection.close(1008);
		}
	}

	@bindThis
	private onUserConnected(user: MiLocalUser, connection: WebSocket.WebSocket, app: MiAccessToken | null, stream: MainStreamConnection): void {
		let connections = this.#userConnections.get(user.id);
		if (!connections) {
			connections = new Map();
			this.#userConnections.set(user.id, connections);
		}
		connections.set(connection, { stream, user, app });

		const activeUser = this.#activeUsers.get(user.id);
		if (activeUser) {
			activeUser.connections++;
			return;
		}

		this.usersService.updateLastActiveDate(user);
		this.#activeUsers.set(user.id, {
			connections: 1,
			intervalId: setInterval(() => {
				this.usersService.updateLastActiveDate(user);
			}, 1000 * 60 * 5),
		});
	}

	@bindThis
	private onUserDisconnected(user: MiLocalUser, connection: WebSocket.WebSocket): void {
		const connections = this.#userConnections.get(user.id);
		if (connections) {
			connections.delete(connection);
			if (connections.size === 0) this.#userConnections.delete(user.id);
		}

		const activeUser = this.#activeUsers.get(user.id);
		if (!activeUser) return;

		activeUser.connections--;
		if (activeUser.connections <= 0) {
			clearInterval(activeUser.intervalId);
			this.#activeUsers.delete(user.id);
		}
	}

	@bindThis
	public detach(): Promise<void> {
		if (this.#cleanConnectionsIntervalId) {
			clearInterval(this.#cleanConnectionsIntervalId);
			this.#cleanConnectionsIntervalId = null;
		}
		if (this.#draining) return this.#draining;
		if (!this.#stopListening) return Promise.resolve();
		this.#stopListening();
		this.#stopListening = null;

		// ws.close() alone waits indefinitely for clients of a noServer instance.
		this.#draining = new Promise<void>((resolve) => {
			const deadline = setTimeout(() => {
				for (const client of this.#wss.clients) client.terminate();
			}, 2000);
			this.#wss.close(() => {
				clearTimeout(deadline);
				resolve();
			});
			for (const client of this.#wss.clients) client.close(1001);
		}).finally(() => {
			this.#draining = null;
		});
		return this.#draining;
	}
}
