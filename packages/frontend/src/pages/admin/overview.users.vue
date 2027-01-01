<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div>
	<small v-if="interrupted && newUsers" role="alert">{{ i18n.ts._viewFeedback.staleSnapshot }}</small>
	<Transition :name="prefer.s.animation ? '_transition_zoom' : ''" mode="out-in">
		<MkLoading v-if="newUsers === undefined || (fetching && !newUsers)"/>
		<MkError v-else-if="!newUsers" @retry="fetch"/>
		<div v-else-if="!newUsers.length">{{ i18n.ts.noUsers }}</div>
		<div v-else :class="$style.users">
			<MkA v-for="user in newUsers" :key="user.id" :to="`/admin/user/${user.id}`" :title="`@${user.username}`" :class="$style.user">
				<MkUserCardMini :user="user" :withChart="false" :class="$style.card"/>
			</MkA>
		</div>
	</Transition>
</div>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import { isInterruptedRead, useRetryRead } from './retry-read.js';
import * as Misskey from 'misskey-js';
import { useInterval } from '@@/js/use-interval.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import MkUserCardMini from '@/components/MkUserCardMini.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const newUsers = ref<Misskey.entities.UserDetailed[] | null>();
const fetching = ref(false);
const interrupted = ref(false);

const fetch = async () => {
	if (fetching.value) return;
	fetching.value = true;
	interrupted.value = false;
	try {
		// Allow for the three reserved system accounts in the newest registrations.
		const users = await misskeyApi('admin/show-users', {
			limit: 9,
			sort: '+createdAt',
			origin: 'local',
		}, undefined, AbortSignal.timeout?.(30000));
		newUsers.value = users.filter(user => !['system.actor', 'system.relay', 'system.proxy'].includes(user.username)).slice(0, 6);
	} catch (error) {
		interrupted.value = isInterruptedRead(error);
		if (!interrupted.value || newUsers.value === undefined) newUsers.value = null;
	} finally {
		fetching.value = false;
	}
};

useRetryRead(() => interrupted.value, fetch);
useInterval(fetch, 1000 * 60, {
	immediate: true,
	afterMounted: true,
});
</script>

<style lang="scss" module>
.users {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 10px;
	@container adminForm (min-width: 350px) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	@container adminForm (min-width: 660px) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

.user {
	border-radius: 10px;
	&:hover { text-decoration: none; }
	&:hover, &:focus-visible { outline: 1px solid var(--MI_THEME-accent); }
}

.user .card {
	border-radius: inherit;
	padding: 12px;
	@container adminForm (max-width: 480px) { padding: 10px 6px 10px 10px; }
}
</style>
