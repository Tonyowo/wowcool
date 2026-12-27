/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import Xev from 'xev';
import { Inject, Injectable, Scope } from '@nestjs/common';
import { RoleService } from '@/core/RoleService.js';
import { bindThis } from '@/decorators.js';
import { isJsonObject } from '@/misc/json-value.js';
import type { JsonObject, JsonValue } from '@/misc/json-value.js';
import Channel, { type ChannelRequest } from '../channel.js';
import { REQUEST } from '@nestjs/core';

const ev = new Xev();

@Injectable({ scope: Scope.TRANSIENT })
export class ServerStatsChannel extends Channel {
	private disposed = false;
	public readonly chName = 'serverStats';
	public static shouldShare = true;
	public static requireCredential = true as const;
	public static kind = 'read:admin:server-info';

	constructor(
		@Inject(REQUEST)
		request: ChannelRequest,
		private roles: RoleService,
	) {
		super(request);
	}

	// Match admin/server-info and queueStats: only the site owner can read metrics.
	private canRead(): Promise<boolean> {
		return this.roles.isAdministrator(this.user ?? null).catch(() => false);
	}

	@bindThis
	public async init(params: JsonObject) {
		if (!await this.canRead() || this.disposed) return false;
		ev.addListener('serverStats', this.onStats);
		return true;
	}

	@bindThis
	private async onStats(stats: JsonObject) {
		if (!await this.canRead()) {
			if (!this.disposed) this.connection.disconnectChannel(this.id);
			return;
		}
		if (this.disposed) return;
		this.send('stats', stats);
	}

	@bindThis
	public async onMessage(type: string, body: JsonValue) {
		if (type !== 'requestLog' || !isJsonObject(body)) return;
		if (typeof body.id !== 'string' && typeof body.id !== 'number') return;
		if (typeof body.length !== 'number' || !await this.canRead() || this.disposed) return;
		ev.once(`serverStatsLog:${body.id}`, async statsLog => {
			if (await this.canRead() && !this.disposed) this.send('statsLog', statsLog);
		});
		ev.emit('requestServerStatsLog', {
			id: body.id,
			length: body.length,
		});
	}

	@bindThis
	public dispose() {
		this.disposed = true;
		ev.removeListener('serverStats', this.onStats);
	}
}
