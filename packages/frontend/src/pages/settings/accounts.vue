<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/accounts" :label="i18n.ts._communityPreferences.accountHub" :keywords="['accounts', i18n.ts._communityAccount.accounts, i18n.ts.accounts, i18n.ts._communityAccount.add]" icon="ti ti-user-share">
	<AccountPanel :title="prefs.accountHub" :class="ui.organized">
		<div :class="[ui.row, $style.account, $style.currentRow]">
			<MkAvatar :user="$i" :link="false" :preview="false" :class="$style.avatar"/>
			<span>
				<strong class="_nowrap"><MkUserName :interactiveBadge="false" :user="$i"/></strong>
				<small class="_nowrap _monospace">@{{ $i.username }}</small>
			</span>
			<small :class="$style.current">{{ labels.current }}</small>
		</div>
		<p :class="ui.hint">{{ prefs.accountDevice }}</p>
		<h2 v-if="otherAccounts.length" :class="ui.sectionTitle">{{ labels.accounts }}</h2>
		<button v-for="x in otherAccounts" :key="x.host + '/' + x.id" type="button" class="_button" :class="[ui.row, $style.account]" aria-haspopup="menu" @click="showMenu(x, $event)">
			<MkAvatar v-if="x.user" :user="x.user" :link="false" :preview="false" :class="$style.avatar"/>
			<i v-else class="ti ti-user" :class="$style.avatar" aria-hidden="true"></i>
			<span>
				<strong class="_nowrap"><MkUserName v-if="x.user" :interactiveBadge="false" :user="x.user"/><template v-else>{{ x.username }}</template></strong>
				<small class="_nowrap _monospace">{{ handle(x) }}</small>
			</span>
			<i class="ti ti-dots" aria-hidden="true"></i>
		</button>
		<button type="button" class="_button" :class="ui.row" :aria-disabled="adding" @click="addExistingAccount">
			<i class="ti ti-login-2" aria-hidden="true"></i>{{ labels.add }}
		</button>
		<SearchMarker :keywords="['logout', 'signout']" icon="ti ti-power">
			<button type="button" class="_button" :class="ui.row" @click="logout">
				<i class="ti ti-power" aria-hidden="true"></i><span><SearchLabel>{{ i18n.ts._communityPreferences.exitAccount }}</SearchLabel></span>
			</button>
		</SearchMarker>
		<SearchMarker :label="i18n.ts._simpleSettings.account" icon="ti ti-id">
			<details v-reveal-search :class="ui.details">
				<summary>{{ i18n.ts._simpleSettings.account }}</summary>
				<div class="_gaps_m">
					<div class="_gaps_s">
						<SearchMarker :keywords="['account', 'info', i18n.ts.accountInfo]">
							<div class="_gaps_s">
								<MkKeyValue>
									<template #key>ID</template>
									<template #value><span class="_monospace">{{ $i.id }}</span></template>
								</MkKeyValue>
								<MkKeyValue>
									<template #key><SearchLabel>{{ i18n.ts.registeredDate }}</SearchLabel></template>
									<template #value><MkTime :time="$i.createdAt" mode="detail"/></template>
								</MkKeyValue>
							</div>
						</SearchMarker>
						<SearchMarker v-if="prefer.r.devMode.value" v-slot="slotProps" :keywords="['role', 'policy', 'technical-only']">
							<MkFolder :canPage="!slotProps.isParentOfTarget" :defaultOpen="slotProps.isParentOfTarget">
								<template #icon><i class="ti ti-badges"></i></template>
								<template #label><SearchLabel>{{ i18n.ts._role.policies }}</SearchLabel></template>

								<div class="_gaps_s">
									<div v-for="policy in Object.keys($i.policies)" :key="policy">
										{{ policy }} ... {{ $i.policies[policy as keyof typeof $i.policies] }}
									</div>
								</div>
							</MkFolder>
						</SearchMarker>
						<SearchMarker v-if="prefer.r.devMode.value" v-slot="slotProps" :keywords="['roles', 'technical-only']">
							<MkFolder :canPage="!slotProps.isParentOfTarget" :defaultOpen="slotProps.isParentOfTarget">
								<template #icon><SearchIcon><i class="ti ti-badges"></i></SearchIcon></template>
								<template #label><SearchLabel>{{ i18n.ts.rolesAssignedToMe }}</SearchLabel></template>

								<div class="_gaps_s">
									<MkRolePreview v-for="role in $i.roles" :key="role.id" :role="role" :forModeration="false"/>
								</div>
							</MkFolder>
						</SearchMarker>

						<SearchMarker v-if="instance.federation !== 'none'" v-slot="slotProps" :keywords="['account', 'move', 'migration', 'federation']">
							<MkFolder :canPage="!slotProps.isParentOfTarget" :defaultOpen="slotProps.isParentOfTarget">
								<template #icon><SearchIcon><i class="ti ti-plane"></i></SearchIcon></template>
								<template #label><SearchLabel>{{ i18n.ts.accountMigration }}</SearchLabel></template>

								<XMigration/>
							</MkFolder>
						</SearchMarker>

						<SearchMarker v-slot="slotProps" markerId="closeAccount" data-in-app-search-marker-id="closeAccount" :keywords="['account', 'close', 'delete', i18n.ts.closeAccount]">
							<MkFolder :canPage="!slotProps.isTarget && !slotProps.isParentOfTarget" :defaultOpen="slotProps.isTarget || slotProps.isParentOfTarget">
								<template #icon><SearchIcon><i class="ti ti-alert-triangle"></i></SearchIcon></template>
								<template #label><SearchLabel>{{ i18n.ts._communityPreferences.closePermanently }}</SearchLabel></template>

								<div class="_gaps_m">
									<FormInfo warn>{{ i18n.ts._accountDelete.mayTakeTime }}</FormInfo>
									<FormInfo v-if="instance.enableEmail && $i.emailVerified && $i.email">{{ i18n.ts._accountDelete.sendEmail }}</FormInfo>
									<MkButton v-if="!$i.isDeleted" danger @click="deleteAccount"><SearchText>{{ i18n.ts._accountDelete.requestAccountDelete }}</SearchText></MkButton>
									<MkButton v-else disabled>{{ i18n.ts._accountDelete.inProgress }}</MkButton>
								</div>
							</MkFolder>
						</SearchMarker>

					</div>
				</div>
			</details>
		</SearchMarker>
	</AccountPanel>
</SearchMarker>
</template>

<script lang="ts" setup>
import { useRevealSearch } from './reveal-search.js';
import XMigration from './migration.vue';
import FormInfo from '@/components/MkInfo.vue';
import MkKeyValue from '@/components/MkKeyValue.vue';
import { settingsSession } from './session.js';
import MkRolePreview from '@/components/MkRolePreview.vue';
import { signout } from '@/signout.js';
import MkFolder from '@/components/MkFolder.vue';
import MkButton from '@/components/MkButton.vue';
import { prefer } from '@/preferences.js';
import { computed, ref } from 'vue';
import AccountPanel from './account-panel.vue';
import ui from './account.module.scss';
import { ensureSignin } from '@/i.js';
import { instance } from '@/instance.js';
import { host } from '@@/js/config.js';
import * as os from '@/os.js';
import { switchAccount, removeAccount, getAccountWithSigninDialog, accountList } from '@/accounts.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';

const labels = i18n.ts._communityAccount;
const $i = ensureSignin();
const prefs = i18n.ts._communityPreferences;
const checkSession = settingsSession($i);
const vRevealSearch = useRevealSearch();

async function logout() {
	const { canceled } = await os.confirm({
		type: 'warning',
		title: prefs.exitAccount,
		text: prefs.browserLogout,
		okText: prefs.exitAccount,
	});
	if (!canceled && checkSession()) await signout();
}

async function deleteAccount() {
	{
		const { canceled } = await os.confirm({
			type: 'warning',
			danger: true,
			okText: i18n.ts.continue,
			title: prefs.closePermanently + ' · @' + $i.username,
			text: i18n.ts.deleteAccountConfirm,
		});
		if (canceled || !checkSession()) return;
	}

	const auth = await os.authenticateDialog();
	if (auth.canceled || !checkSession()) return;

	await os.apiWithDialog('i/delete-account', {
		password: auth.result.password,
		token: auth.result.token,
	});

	await os.alert({
		title: i18n.ts._accountDelete.started,
	});

	if (checkSession()) await signout();
}

type Account = ReturnType<typeof accountList>[number];
const otherAccounts = computed(() => accountList().filter(x => x.host !== host || x.id !== $i.id));

function handle(account: Account) {
	return '@' + account.username + (account.host === host ? '' : '@' + account.host);
}

function showMenu(account: Account, ev: MouseEvent) {
	os.popupMenu([{
		text: labels.accounts,
		icon: 'ti ti-switch-horizontal',
		action: () => {
			if (checkSession()) void switchAccount(account.host, account.id);
		},
	}, {
		text: labels.removeDevice,
		icon: 'ti ti-user-minus',
		danger: true,
		action: async () => {
			const { canceled } = await os.confirm({
				type: 'warning',
				title: labels.removeDevice,
				text: i18n.tsx._communityAccount.removeDeviceConfirm({ account: handle(account) }),
				plainText: true,
				okText: labels.removeDevice,
			});
			if (canceled || !checkSession()) return;
			try {
				const removed = await removeAccount(account.host, account.id, account.token ?? undefined);
				if (!removed) await os.alert({ type: 'error', text: labels.stale });
			} catch {
				await os.alert({ type: 'error', text: i18n.ts.accountSaveFailed });
			}
		},
	}], ev.currentTarget ?? ev.target);
}

const adding = ref(false);

async function addExistingAccount() {
	if (adding.value || !checkSession()) return;
	adding.value = true;
	try {
		const account = await getAccountWithSigninDialog();
		if (account && checkSession()) os.success();
	} finally {
		adding.value = false;
	}
}

definePage(() => ({ title: prefs.accountHub, icon: 'ti ti-user-share' }));
</script>

<style lang="scss" module>
div.currentRow {
	cursor: default;
	&:hover { color: inherit; }
}

button.account, div.account {
	min-height: 82px;
	padding-block: 12px;
	font-weight: 400;

	.avatar {
		flex: none;
		width: 53px;
		height: 53px;
		border-radius: 15px;
		overflow: hidden;
		background: var(--MI_THEME-bg);
		text-align: center;
		line-height: 53px;
		> :first-child { border-radius: inherit; }
	}

	strong, small { display: block; }
	span small { margin-top: 6px; color: var(--MI_THEME-muted); font-size: .92rem; line-height: 1.4; }
	.current {
		max-width: 32%;
		font-size: var(--MI-captionSize);
		line-height: 1.45;
		padding: 5px 9px;
		border-radius: 16px;
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
	}
}
</style>
