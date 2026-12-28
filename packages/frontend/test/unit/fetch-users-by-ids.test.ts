/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { fetchUsersByIds } from '@/utility/fetch-users-by-ids.js';
import { misskeyApi } from '@/utility/misskey-api.js';

vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));

test('empty lists skip the network and batches retain recipient order across missing users', async () => {
	expect(await fetchUsersByIds([])).toEqual([]);
	expect(misskeyApi).not.toHaveBeenCalled();
	const ids = Array.from({ length: 201 }, (_, i) => String(i));
	for (const start of [0, 100, 200]) {
		vi.mocked(misskeyApi).mockResolvedValueOnce(ids.slice(start, start + 100).filter(id => id !== '99').map(id => ({ id })) as never);
	}
	expect((await fetchUsersByIds(ids)).map(user => user.id)).toEqual(ids.filter(id => id !== '99'));
	expect(vi.mocked(misskeyApi).mock.calls).toEqual([0, 100, 200].map(start => ['users/show', { userIds: ids.slice(start, start + 100) }]));
});
