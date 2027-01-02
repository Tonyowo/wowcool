<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions">
	<div ref="listRoot" class="_spacer" style="--MI_SPACER-w: 900px;">
		<div class="_gaps">
			<div :class="$style.toolbar">
				<MkInput v-model="searchUsername" type="search" :ariaLabel="i18n.ts.username" :placeholder="i18n.ts._communityPanel.usernameHint" autocapitalize="off" :spellcheck="false">
					<template #prefix><i class="ti ti-search" aria-hidden="true"></i></template>
				</MkInput>
				<button type="button" class="_button" :class="$style.toggle" :aria-label="filterLabel" :title="filterLabel" :aria-expanded="expanded" @click="expanded = !expanded">
					<i class="ti ti-filter" aria-hidden="true"></i><span>{{ filterLabel }}</span>
				</button>
			</div>
			<div v-if="expanded" class="_panel _gaps_s" :class="$style.options">
				<div :class="$style.filters">
					<MkSelect v-model="sort" :items="sortDef">
						<template #label>{{ i18n.ts.sort }}</template>
					</MkSelect>
					<MkSelect v-model="state" :items="stateDef">
						<template #label>{{ i18n.ts.state }}</template>
					</MkSelect>
					<MkSelect v-if="!parsedAccount" v-model="origin" :items="originDef">
						<template #label>{{ i18n.ts._communityPanel.memberSource }}</template>
					</MkSelect>
				</div>
				<MkInput v-if="!parsedAccount && origin !== 'local'" v-model="searchHost" type="search" :ariaLabel="i18n.ts.host" autocapitalize="off" :spellcheck="false">
					<template #prefix>@</template>
					<template #label>{{ i18n.ts.host }}</template>
				</MkInput>
				<small :class="$style.scope">{{ iAmAdmin ? i18n.ts._communityPanel.adminAccess : i18n.ts._communityPanel.staffAccess }}</small>
			</div>
			<div v-if="!expanded || filters.length || searchUsername.trim()" :class="$style.current">
				<small v-if="!expanded || parsedAccount">{{ [activeOrigin === 'local' ? i18n.ts._communityPanel.localOrigin : '', ...filters].filter(Boolean).join(' · ') }}</small>
				<button v-if="filters.length || searchUsername.trim()" type="button" class="_textButton" @click="resetQuery">{{ i18n.ts.reset }}</button>
			</div>

			<MkPagination :paginator="paginator">
				<template #empty><MkResult type="empty" :text="i18n.ts.noUsers"/></template>
				<template #default="{items}">
					<div :class="$style.users">
						<MkA v-for="(user, index) in items" :key="user.id" :data-scroll-anchor="index" :class="$style.user" :to="`/admin/user/${user.id}`">
							<MkUserCardMini :user="user" :withChart="false"/>
						</MkA>
					</div>
				</template>
			</MkPagination>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, markRaw, ref, useTemplateRef, watch, watchEffect } from 'vue';
import { defaultMemoryStorage } from '@/memory-storage';
import { host } from '@@/js/config.js';
import MkInput from '@/components/MkInput.vue';
import MkSelect from '@/components/MkSelect.vue';
import MkPagination from '@/components/MkPagination.vue';
import * as os from '@/os.js';
import { parseUserFilter } from './user-filter.js';
import { iAmAdmin } from '@/i.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { useReadingPosition } from '@/composables/use-reading-position.js';
import { useMkSelect } from '@/composables/use-mkselect.js';
import MkUserCardMini from '@/components/MkUserCardMini.vue';
import { Paginator } from '@/utility/paginator.js';

type SearchQuery = {
	sort?: '-createdAt' | '+createdAt' | '-updatedAt' | '+updatedAt';
	state?: 'all' | 'available' | 'admin' | 'moderator' | 'suspended' | 'verified';
	origin?: 'combined' | 'local' | 'remote';
	username?: string;
	hostname?: string;
};

const storedQuery = JSON.parse(defaultMemoryStorage.getItem('admin-users-query') ?? '{}') as SearchQuery;

const {
	model: sort,
	def: sortDef,
} = useMkSelect({
	items: [
		{ label: i18n.ts._communityPanel.oldestUsers, value: '-createdAt' },
		{ label: i18n.ts._communityPanel.newestUsers, value: '+createdAt' },
		{ label: i18n.ts._communityPanel.oldestUpdates, value: '-updatedAt' },
		{ label: i18n.ts._communityPanel.newestUpdates, value: '+updatedAt' },
	],
	initialValue: storedQuery.sort ?? '+createdAt',
});
const {
	model: state,
	def: stateDef,
} = useMkSelect({
	items: [
		{ label: i18n.ts.all, value: 'all' },
		{ label: i18n.ts._accountVerification.list, value: 'verified' },
		{ label: i18n.ts.normal, value: 'available' },
		{ label: i18n.ts.administrator, value: 'admin' },
		{ label: i18n.ts._communityPanel.staff, value: 'moderator' },
		{ label: i18n.ts._communityPanel.suspended, value: 'suspended' },
	],
	initialValue: storedQuery.state ?? 'all',
});
const {
	model: origin,
	def: originDef,
} = useMkSelect({
	items: [
		{ label: i18n.ts.all, value: 'combined' },
		{ label: i18n.ts._communityPanel.localOrigin, value: 'local' },
		{ label: i18n.ts._communityPanel.remoteOrigin, value: 'remote' },
	],
	initialValue: storedQuery.origin ?? 'local',
});
const searchUsername = ref(storedQuery.username ?? '');
const searchHost = ref(storedQuery.hostname ?? '');
const expanded = ref(false);
const filterLabel = computed(() => expanded.value ? i18n.ts._communityPanel.collapseFilters : i18n.ts.filter);
const parsedAccount = computed(() => parseUserFilter(searchUsername.value, host));
const activeOrigin = computed(() => parsedAccount.value?.origin ?? origin.value);
const activeHost = computed(() => parsedAccount.value?.hostname ?? (origin.value === 'local' ? '' : searchHost.value.trim().replace(/^@/, '')));
const filters = computed(() => [
	sort.value !== '+createdAt' && sortDef.find(item => item.value === sort.value)?.label,
	state.value !== 'all' && stateDef.find(item => item.value === state.value)?.label,
	activeOrigin.value !== 'local' && originDef.find(item => item.value === activeOrigin.value)?.label,
	!parsedAccount.value && activeHost.value,
].filter(Boolean));

// Debounce only the request. Closing the filters can unmount the host input.
const query = computed(() => ({
	sort: sort.value,
	state: state.value,
	origin: activeOrigin.value,
	username: parsedAccount.value?.username ?? searchUsername.value.trim().replace(/^@/, ''),
	hostname: activeHost.value,
}));
const appliedQuery = ref(query.value);
watch(query, (next, previous, onCleanup) => {
	if ((!next.username && !next.hostname) || next.sort !== previous.sort || next.state !== previous.state || next.origin !== previous.origin) {
		appliedQuery.value = next;
		return;
	}
	const timer = window.setTimeout(() => {
		appliedQuery.value = next;
	}, 250);
	onCleanup(() => window.clearTimeout(timer));
});

const paginator = markRaw(new Paginator('admin/show-users', {
	limit: 10,
	computedParams: computed(() => appliedQuery.value),
	offsetMode: true,
}));

// Do not put account names, hosts or user IDs into browser history.
const listRoot = useTemplateRef('listRoot');
useReadingPosition(listRoot, () => {
	const { sort, state, origin, username, hostname } = appliedQuery.value;
	if (username || hostname || expanded.value) return undefined;
	return JSON.stringify(['admin-users', sort, state, origin]);
}, () => {
	if (paginator.canFetchOlder.value && !paginator.fetching.value && !paginator.fetchingOlder.value && !paginator.fetchOlderFailed.value) return paginator.fetchOlder();
	return undefined;
});

let adding = false;

async function addUser() {
	if (adding || !iAmAdmin) return;
	adding = true;
	try {
		await promptForUser();
	} finally {
		adding = false;
	}
}

async function promptForUser() {
	const { canceled: canceled1, result: username } = await os.inputText({
		title: i18n.ts.username,
		minLength: 1,
	});
	if (canceled1 || !username.trim()) return;

	const { canceled: canceled2, result: password } = await os.inputText({
		title: i18n.ts.password,
		type: 'password',
		minLength: 1,
	});
	if (canceled2 || !password) return;

	await os.apiWithDialog('admin/accounts/create', { username: username.trim(), password });
	paginator.reload();
}

function resetQuery() {
	sort.value = '+createdAt';
	state.value = 'all';
	origin.value = 'local';
	searchUsername.value = '';
	searchHost.value = '';
}

const headerActions = computed(() => iAmAdmin ? [{
	asFullButton: true,
	icon: 'ti ti-user-square-rounded',
	text: i18n.ts.addUser,
	handler: addUser,
}] : []);

watchEffect(() => {
	defaultMemoryStorage.setItem('admin-users-query', JSON.stringify({
		sort: sort.value,
		state: state.value,
		origin: origin.value,
		username: searchUsername.value.trim().replace(/^@/, ''),
		hostname: origin.value === 'local' ? '' : searchHost.value.trim().replace(/^@/, ''),
	}));
});

definePage(() => ({
	title: i18n.ts._communityPanel.peopleAdmin,
	icon: 'ti ti-user-cog',
}));
</script>

<style lang="scss" module>
@use "./filter-toggle.module.scss" as *;

.toolbar > .toggle { min-height: var(--MI-formHeight); }

.toolbar, .current {
	display: flex;
	align-items: center;
	gap: 8px;
}

.toolbar > :first-child, .current small {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}

.options {
	padding: 14px;
}

.current button {
	min-height: 44px;
	padding-inline: 8px;
}

.scope, .current small {
	font-size: var(--MI-captionSize);
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	line-height: 1.6;
}

.filters {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 10px;
}

@container adminForm (max-width: 32rem) {
	.filters {
		grid-template-columns: repeat(2, minmax(0, 1fr));

		> :first-child { grid-column: 1 / -1; }
	}
}

@container adminForm (width < 26rem) {
	.toolbar > .toggle {
		min-width: var(--MI-formHeight);
		justify-content: center;
		padding-inline: 0;
		font-size: 18px;
		> span { display: none; }
	}
}

@container adminForm (width < 22rem) {
	.toolbar { flex-wrap: wrap; }
	.toolbar > :first-child { flex-basis: 100%; }
	.filters { grid-template-columns: minmax(0, 1fr); }
}

.users {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(270px, 100%), 1fr));
	grid-gap: 12px;

	> .user:hover {
		text-decoration: none;
	}
}
</style>
