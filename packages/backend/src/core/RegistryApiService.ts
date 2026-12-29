/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { mergeCalendarRead } from '@/misc/public-work-subtitle.js';
import { Inject, Injectable } from '@nestjs/common';
import { DI } from '@/di-symbols.js';
import { MiRegistryItem, type RegistryItemsRepository } from '@/models/_.js';
import type { MiUser } from '@/models/User.js';
import { IdService } from '@/core/IdService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { bindThis } from '@/decorators.js';

function isBackup(domain: string | null, scope: string[]) {
	return !domain && scope.length === 3 && scope[0] === 'client' && scope[1] === 'preferences' && scope[2] === 'backups';
}

@Injectable()
export class RegistryApiService {
	constructor(
		@Inject(DI.registryItemsRepository)
		private registryItemsRepository: RegistryItemsRepository,

		private idService: IdService,
		private globalEventService: GlobalEventService,
	) {
	}

	public backupVersion(item: MiRegistryItem): string | undefined {
		// Include the row ID so a delete followed by a same-name create invalidates pending requests.
		return isBackup(item.domain, item.scope) ? item.id + ':' + item.updatedAt.toISOString() : undefined;
	}

	private async changeBackup(userId: string, scope: string[], key: string, expected: string | null | undefined, change: { value: any } | null) {
		if (expected === undefined) return false;
		return this.registryItemsRepository.manager.transaction(async manager => {
			// The registry has no unique constraint and an absent row cannot be locked FOR UPDATE.
			await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`preferences-backup:${userId}:${key}`]);
			const repo = manager.getRepository(MiRegistryItem);
			const items = await repo.createQueryBuilder('item')
				.where('item.domain IS NULL')
				.andWhere('item.userId = :userId AND item.key = :key AND item.scope = :scope', { userId, key, scope })
				.orderBy('item.updatedAt', 'DESC').addOrderBy('item.id', 'DESC')
				.getMany();
			const current = items[0];
			if (expected !== (current ? this.backupVersion(current) : null)) return false;

			if (!change) {
				if (!current) return false;
				await repo.delete(items.map(item => item.id));
			} else if (current) {
				const updatedAt = new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1));
				await repo.update(current.id, { value: change.value, updatedAt });
			} else {
				await repo.insert({ id: this.idService.gen(), updatedAt: new Date(), userId, domain: null, scope, key, value: change.value });
			}
			return true;
		});
	}

	@bindThis
	public async set(userId: MiUser['id'], domain: string | null, scope: string[], key: string, value: any, expectedBackupVersion?: string | null) {
		if (isBackup(domain, scope)) {
			if (domain === '' || !await this.changeBackup(userId, scope, key, expectedBackupVersion, { value })) return false;
		} else if (domain == null && scope.join('/') === 'client/community/work_calendar' &&
			((key.startsWith('seen:') && typeof value === 'string') || (key === '*' && value && typeof value === 'object' && !Array.isArray(value)))) {
			// Serialize first writes too. Different tabs may acknowledge different releases.
			value = await this.registryItemsRepository.manager.transaction(async manager => {
				await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`calendar:${userId}:${key}`]);
				const repo = manager.getRepository(MiRegistryItem);
				const item = await repo.createQueryBuilder('item').where('item.domain IS NULL')
					.andWhere('item.userId = :userId AND item.key = :key AND item.scope = :scope', { userId, key, scope })
					.orderBy('item.updatedAt', 'DESC').addOrderBy('item.id', 'DESC').getOne();
				const merged: MiRegistryItem['value'] = key === '*' ? Object.fromEntries(Object.entries(value).map(([id, receipt]) => [
					id, typeof receipt === 'string' ? mergeCalendarRead(item?.value?.[id], receipt) : receipt,
				])) : mergeCalendarRead(item?.value, value);
				const updatedAt = new Date();
				if (item) await repo.update(item.id, { value: merged, updatedAt });
				else await repo.insert({ id: this.idService.gen(), userId, scope, key, value: merged, updatedAt, domain: null });
				return merged;
			});
		} else {
			await this.setItem(userId, domain, scope, key, value);
		}

		if (domain == null) {
			// TODO: サードパーティアプリが傍受出来てしまうのでどうにかする
			this.globalEventService.publishMainStream(userId, 'registryUpdated', { scope, key, value });
		}
		return true;
	}

	private async setItem(userId: MiUser['id'], domain: string | null, scope: string[], key: string, value: any) {
		// TODO: 作成できるキーの数を制限する
		const query = this.registryItemsRepository.createQueryBuilder('item');
		if (domain) {
			query.where('item.domain = :domain', { domain: domain });
		} else {
			query.where('item.domain IS NULL');
		}
		query.andWhere('item.userId = :userId', { userId: userId });
		query.andWhere('item.key = :key', { key: key });
		query.andWhere('item.scope = :scope', { scope: scope });

		const existingItem = await query.limit(1).getOne();

		if (existingItem) {
			await this.registryItemsRepository.update(existingItem.id, {
				updatedAt: new Date(),
				value: value,
			});
		} else {
			await this.registryItemsRepository.insert({
				id: this.idService.gen(),
				updatedAt: new Date(),
				userId: userId,
				domain: domain,
				scope: scope,
				key: key,
				value: value,
			});
		}
	}

	@bindThis
	public async getItem(userId: MiUser['id'], domain: string | null, scope: string[], key: string): Promise<MiRegistryItem | null> {
		const query = this.registryItemsRepository.createQueryBuilder('item')
			.where(domain == null ? 'item.domain IS NULL' : 'item.domain = :domain', { domain: domain })
			.andWhere('item.userId = :userId', { userId: userId })
			.andWhere('item.key = :key', { key: key })
			.andWhere('item.scope = :scope', { scope: scope });

		if (isBackup(domain, scope)) query.orderBy('item.updatedAt', 'DESC').addOrderBy('item.id', 'DESC');
		const item = await query.limit(1).getOne();

		return item;
	}

	@bindThis
	public async getAllItemsOfScope(userId: MiUser['id'], domain: string | null, scope: string[]): Promise<MiRegistryItem[]> {
		const query = this.registryItemsRepository.createQueryBuilder('item');
		query.where(domain == null ? 'item.domain IS NULL' : 'item.domain = :domain', { domain: domain });
		query.andWhere('item.userId = :userId', { userId: userId });
		query.andWhere('item.scope = :scope', { scope: scope });

		if (isBackup(domain, scope)) {
			query.distinctOn(['item.key']).orderBy('item.key').addOrderBy('item.updatedAt', 'DESC').addOrderBy('item.id', 'DESC');
		}
		const items = await query.getMany();

		return items;
	}

	@bindThis
	public async getAllKeysOfScope(userId: MiUser['id'], domain: string | null, scope: string[]): Promise<string[]> {
		const query = this.registryItemsRepository.createQueryBuilder('item');
		query.select('item.key');
		query.where(domain == null ? 'item.domain IS NULL' : 'item.domain = :domain', { domain: domain });
		query.andWhere('item.userId = :userId', { userId: userId });
		query.andWhere('item.scope = :scope', { scope: scope });

		if (isBackup(domain, scope)) {
			query.distinctOn(['item.key']).orderBy('item.key').addOrderBy('item.updatedAt', 'DESC').addOrderBy('item.id', 'DESC');
		}
		const items = await query.getMany();

		return items.map(x => x.key);
	}

	@bindThis
	public async getAllScopeAndDomains(userId: MiUser['id']): Promise<{ domain: string | null; scopes: string[][] }[]> {
		const query = this.registryItemsRepository.createQueryBuilder('item')
			.select(['item.scope', 'item.domain'])
			.where('item.userId = :userId', { userId: userId });

		const items = await query.getMany();

		const res = [] as { domain: string | null; scopes: string[][] }[];

		for (const item of items) {
			const target = res.find(x => x.domain === item.domain);
			if (target) {
				if (target.scopes.some(scope => scope.join('.') === item.scope.join('.'))) continue;
				target.scopes.push(item.scope);
			} else {
				res.push({
					domain: item.domain,
					scopes: [item.scope],
				});
			}
		}

		return res;
	}

	@bindThis
	public async remove(userId: MiUser['id'], domain: string | null, scope: string[], key: string, expectedBackupVersion?: string) {
		if (isBackup(domain, scope)) return domain !== '' && this.changeBackup(userId, scope, key, expectedBackupVersion, null);
		const query = this.registryItemsRepository.createQueryBuilder().delete();
		if (domain) {
			query.where('domain = :domain', { domain: domain });
		} else {
			query.where('domain IS NULL');
		}
		query.andWhere('userId = :userId', { userId: userId });
		query.andWhere('key = :key', { key: key });
		query.andWhere('scope = :scope', { scope: scope });

		await query.execute();
		return true;
	}
}
