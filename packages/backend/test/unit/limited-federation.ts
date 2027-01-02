/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';
import { ApDeliverManagerService } from '@/core/activitypub/ApDeliverManagerService.js';
import type { QueueService } from '@/core/QueueService.js';
import type { UserEntityService } from '@/core/entities/UserEntityService.js';
import { limitedFederation } from '@/misc/limited-federation.js';
import type { FollowingsRepository, MiFollowing } from '@/models/_.js';
import * as endpoints from '@/server/api/endpoint-list.js';
import type { MiRemoteUser } from '@/models/User.js';

it.each([
	'federation/instances', 'federation/show-instance', 'federation/users', 'federation/stats',
	'federation/following', 'federation/followers', 'federation/update-remote-user',
	'charts/instance', 'charts/ap-request', 'charts/federation',
] as const)('limits %s to authenticated administrators without public caching', name => {
	const { meta } = endpoints[name];
	expect(meta).toMatchObject({
		requireCredential: true,
		requireAdmin: true,
		kind: name === 'federation/update-remote-user' ? 'write:admin:federation' : 'read:federation',
	});
	expect(meta).not.toHaveProperty('allowGet');
	expect(meta).not.toHaveProperty('cacheSec');
});

it.each([
	['none', '1', true],
	['none', '0', false],
	['none', undefined, false],
	['specified', '1', false],
	['all', '1', false],
] as const)('reports limited federation for %s with flag %s', (federation, flag, expected) => {
	vi.stubEnv('WOWCOOL_LIMITED_FEDERATION', flag);
	try {
		expect(limitedFederation({ federation })).toBe(expected);
	} finally {
		vi.unstubAllEnvs();
	}
});

const actor = { id: 'local', host: null };
const sharedInbox = 'https://remote.example/inbox';

function peer(id: string, inbox: string | null = `https://remote.example/users/${id}/inbox`) {
	return mock<MiRemoteUser>({ id, host: 'remote.example', uri: `https://remote.example/users/${id}`, inbox, sharedInbox });
}

function setup() {
	const followings = mock<FollowingsRepository>();
	const queue = mock<QueueService>();
	const service = new ApDeliverManagerService(followings, mock<UserEntityService>(), queue);
	return { followings, queue, service };
}

it('delivers limited notes once per addressed peer, never to the shared inbox or followers', async () => {
	const { service, followings, queue } = setup();
	const first = peer('first');
	const second = peer('second');
	const missing = peer('missing', null);
	const unaddressed = peer('other');
	const activity = {
		type: 'Create', actor: 'https://local.example/users/local', to: [unaddressed.uri],
		object: { type: 'Note', to: [first.uri, missing.uri], cc: [second.uri] },
	};
	const manager = service.createDeliverManager(actor, activity, true);
	manager.addFollowersRecipe();
	for (const user of [first, peer('first'), missing, unaddressed, second]) manager.addDirectRecipe(user);
	await manager.execute();

	expect(followings.find).not.toHaveBeenCalled();
	expect(queue.deliverMany).not.toHaveBeenCalled();
	expect(queue.deliver).toHaveBeenCalledTimes(2);
	for (const user of [first, second]) {
		expect(queue.deliver).toHaveBeenCalledWith({ id: actor.id }, activity, user.inbox, false, user.id);
	}
});

it('does not fall back to broadcasting a public note in direct-only mode', async () => {
	const { service, followings, queue } = setup();
	const manager = service.createDeliverManager(actor, {
		type: 'Create', actor: 'https://local.example/users/local',
		object: { type: 'Note', to: ['https://www.w3.org/ns/activitystreams#Public'] },
	}, true);
	manager.addFollowersRecipe();
	manager.addDirectRecipe(peer('other'));
	await manager.execute();

	expect(followings.find).not.toHaveBeenCalled();
	expect(queue.deliver).not.toHaveBeenCalled();
	expect(queue.deliverMany).not.toHaveBeenCalled();
});

it('skips followers without an inbox while retaining ordinary shared and personal deliveries', async () => {
	const { service, followings, queue } = setup();
	const inbox = 'https://other.example/users/follower/inbox';
	followings.find.mockResolvedValue([
		mock<MiFollowing>({ followerSharedInbox: null, followerInbox: null }),
		mock<MiFollowing>({ followerSharedInbox: sharedInbox, followerInbox: null }),
		mock<MiFollowing>({ followerSharedInbox: sharedInbox, followerInbox: peer('first').inbox }),
		mock<MiFollowing>({ followerSharedInbox: null, followerInbox: inbox }),
	]);
	const activity = { type: 'Create', actor: 'https://local.example/users/local', object: { type: 'Note' } };
	const manager = service.createDeliverManager(actor, activity);
	manager.addFollowersRecipe();
	manager.addDirectRecipe(peer('first'));
	await manager.execute();

	expect(followings.find).toHaveBeenCalledOnce();
	expect(queue.deliver).not.toHaveBeenCalled();
	expect(queue.deliverMany).toHaveBeenCalledExactlyOnceWith({ id: actor.id }, activity, new Map([[sharedInbox, true], [inbox, false]]));
});
