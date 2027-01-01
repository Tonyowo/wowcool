/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { SystemAccountService } from '@/core/SystemAccountService.js';

vi.mock('@/misc/gen-key-pair.js', () => ({ genRsaKeyPair: async () => ({}) }));

test('a concurrent first page waits for the local signup lock before rechecking the system account', async () => {
	const existing = { id: 'proxy' };
	const manager = {
		query: vi.fn().mockResolvedValue([]),
		findOneBy: vi.fn().mockResolvedValue(existing),
		insert: vi.fn(),
	};
	const service = new SystemAccountService(...[
		{ on: vi.fn() },
		{ transaction: (run: (tx: typeof manager) => Promise<void>) => run(manager) },
		{ name: 'wowcool' },
		{ findOne: vi.fn().mockResolvedValue(null) },
		{}, {}, {},
	] as unknown as ConstructorParameters<typeof SystemAccountService>);
	expect(await service.fetch('proxy')).toBe(existing);
	expect(manager.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', ['signup:username:system.proxy']);
	expect(manager.query).toHaveBeenCalledBefore(manager.findOneBy);
	expect(manager.insert).not.toHaveBeenCalled();
});
