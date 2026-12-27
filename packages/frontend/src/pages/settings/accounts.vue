<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/accounts" :label="i18n.ts._communityAccount.accounts" :keywords="['accounts', i18n.ts.accounts, i18n.ts._communityAccount.add, i18n.ts._communityLayout.newAccount]" icon="ti ti-user-share">
	<AccountPanel :title="labels.accounts">
		<div :class="[ui.row, $style.account, $style.currentRow]">
			<MkAvatar :user="$i" :link="false" :preview="false" :class="$style.avatar"/>
			<span>
				<strong class="_nowrap"><MkUserName :user="$i"/></strong>
				<small class="_nowrap _monospace">@{{ $i.username }}</small>
			</span>
			<small :class="$style.current">{{ labels.current }}</small>
		</div>
		<button v-for="x in otherAccounts" :key="x.host + '/' + x.id" type="button" class="_button" :class="[ui.row, $style.account]" aria-haspopup="menu" @click="showMenu(x, $event)">
			<MkAvatar v-if="x.user" :user="x.user" :link="false" :preview="false" :class="$style.avatar"/>
			<i v-else class="ti ti-user" :class="$style.avatar" aria-hidden="true"></i>
			<span>
				<strong class="_nowrap"><MkUserName v-if="x.user" :user="x.user"/><template v-else>{{ x.username }}</template></strong>
				<small class="_nowrap _monospace">{{ handle(x) }}</small>
			</span>
			<i class="ti ti-chevron-right" aria-hidden="true"></i>
		</button>
		<button type="button" class="_button" :class="ui.row" @click="addExistingAccount">
			<i class="ti ti-login-2" aria-hidden="true"></i>{{ labels.add }}
		</button>
		<button type="button" class="_button" :class="ui.row" @click="createAccount">
			<i class="ti ti-user-plus" aria-hidden="true"></i>{{ i18n.ts._communityLayout.newAccount }}
		</button>
		<p v-if="instance.disableRegistration" :class="ui.hint">{{ i18n.ts.invitationRequiredToRegister }}</p>
	</AccountPanel>
</SearchMarker>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import AccountPanel from './account-panel.vue';
import ui from './account.module.scss';
import { ensureSignin } from '@/i.js';
import { host } from '@@/js/config.js';
import { instance } from '@/instance.js';
import * as os from '@/os.js';
import { switchAccount, removeAccount, login, getAccountWithSigninDialog, getAccountWithSignupDialog, accountList } from '@/accounts.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';

const labels = i18n.ts._communityAccount;
const $i = ensureSignin();
type Account = ReturnType<typeof accountList>[number];
const otherAccounts = computed(() => accountList().filter(x => x.host !== host || x.id !== $i.id));

function handle(account: Account) {
	return '@' + account.username + (account.host === host ? '' : '@' + account.host);
}

function showMenu(account: Account, ev: MouseEvent) {
	os.popupMenu([{
		text: labels.accounts,
		icon: 'ti ti-switch-horizontal',
		action: () => switchAccount(account.host, account.id),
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
			if (canceled) return;
			try {
				const removed = await removeAccount(account.host, account.id, account.token ?? undefined);
				if (!removed) await os.alert({ type: 'error', text: labels.stale });
			} catch {
				await os.alert({ type: 'error', text: i18n.ts.accountSaveFailed });
			}
		},
	}], ev.currentTarget ?? ev.target);
}

function addExistingAccount() {
	getAccountWithSigninDialog().then((res) => {
		if (res != null) {
			os.success();
		}
	});
}

function createAccount() {
	getAccountWithSignupDialog().then((res) => {
		if (res != null) {
			login(res.token);
		}
	});
}

definePage(() => ({ title: labels.accounts, icon: 'ti ti-user-share' }));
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
		padding: 5px 9px;
		border-radius: 16px;
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
	}
}
</style>
