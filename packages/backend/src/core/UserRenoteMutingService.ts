/*
 * SPDX-FileCopyrightText: syuilo and misskey-project , Type4ny-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import type { RenoteMutingsRepository } from '@/models/_.js';
import type { MiRenoteMuting } from '@/models/RenoteMuting.js';

import { IdService } from '@/core/IdService.js';
import type { MiUser } from '@/models/User.js';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { CacheService } from '@/core/CacheService.js';

@Injectable()
export class UserRenoteMutingService {
	constructor(
		@Inject(DI.renoteMutingsRepository)
		private renoteMutingsRepository: RenoteMutingsRepository,

		private idService: IdService,
		private cacheService: CacheService,
		private globalEventService: GlobalEventService,
	) {
	}

	@bindThis
	private async refresh(muterId: string): Promise<void> {
		await this.cacheService.renoteMutingsCache.refresh(muterId);
		this.globalEventService.publishInternalEvent('mutingChanged', { muterId });
		this.globalEventService.publishMainStream(muterId, 'relationshipsChanged');
	}

	@bindThis
	public async mute(user: MiUser, target: MiUser, expiresAt: Date | null = null): Promise<void> {
		await this.renoteMutingsRepository.insert({
			id: this.idService.gen(),
			muterId: user.id,
			muteeId: target.id,
		});

		await this.refresh(user.id);
	}

	@bindThis
	public async unmute(mutings: MiRenoteMuting[]): Promise<void> {
		if (mutings.length === 0) return;

		await this.renoteMutingsRepository.delete({
			id: In(mutings.map(m => m.id)),
		});

		const muterIds = [...new Set(mutings.map(m => m.muterId))];
		// An expired batch has already been deleted. Invalidate every affected account.
		const failures: unknown[] = [];
		for (let i = 0; i < muterIds.length; i += 16) {
			const results = await Promise.allSettled(muterIds.slice(i, i + 16).map(id => this.refresh(id)));
			for (const result of results) if (result.status === 'rejected') failures.push(result.reason);
		}
		if (failures.length) throw new AggregateError(failures, 'Failed to refresh mute lists');
	}
}
