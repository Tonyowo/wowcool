/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable, Scope } from '@nestjs/common';
import { RoleService } from '@/core/RoleService.js';
import { bindThis } from '@/decorators.js';
import type { JsonObject } from '@/misc/json-value.js';
import type { EventTypesToEventPayload, AdminEventTypes } from '@/core/GlobalEventService.js';
import Channel, { type ChannelRequest } from '../channel.js';
import { REQUEST } from '@nestjs/core';

@Injectable({ scope: Scope.TRANSIENT })
export class AdminChannel extends Channel {
	private disposed = false;
	public readonly chName = 'admin';
	public static shouldShare = true;
	public static requireCredential = true as const;
	public static kind = 'read:admin:stream';

	constructor(
		@Inject(REQUEST)
		request: ChannelRequest,
		private roles: RoleService,
	) {
		super(request);
	}

	@bindThis
	public async init(params: JsonObject) {
		if (!this.user || !await this.roles.isModerator(this.user).catch(() => false) || this.disposed) return false;
		this.subscriber.on(`adminStream:${this.user.id}`, this.onData);
		return true;
	}

	@bindThis
	private async onData(data: EventTypesToEventPayload<AdminEventTypes>) {
		// A staff assignment may have expired while the connection stayed open.
		if (!this.user || !await this.roles.isModerator(this.user).catch(() => false)) {
			if (!this.disposed) this.connection.disconnectChannel(this.id);
			return;
		}
		if (this.disposed) return;
		this.send(data);
	}

	@bindThis
	public dispose() {
		this.disposed = true;
		this.subscriber.off(`adminStream:${this.user?.id}`, this.onData);
	}
}
