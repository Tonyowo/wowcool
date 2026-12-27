<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<span v-if="link || (user.host == null && (user.isStaff || user.verification))" :class="[$style.verified, { [$style.nowrap]: nowrap, [$style.linked]: link }]">
	<MkA v-if="link" v-user-preview="user.id" :to="userPage(user)" :class="$style.link">
		<Mfm :text="user.name ?? user.username" :author="user" :plain="true" :nowrap="nowrap" :emojiUrls="user.emojis"/>
	</MkA>
	<Mfm v-else :text="user.name ?? user.username" :author="user" :plain="true" :nowrap="nowrap" :emojiUrls="user.emojis"/>
	<MkVerification v-if="user.host == null && user.isStaff" :interactive="interactiveBadge" kind="staff" :description="i18n.ts._team.title"/>
	<MkVerification v-else-if="user.host == null && user.verification" :interactive="interactiveBadge" :kind="user.verification.kind" :description="user.verification.description"/>
</span>
<Mfm v-else :text="user.name ?? user.username" :author="user" :plain="true" :nowrap="nowrap" :emojiUrls="user.emojis"/>
</template>

<script lang="ts" setup>
import { userPage } from '@@/js/user.js';
import { i18n } from '@/i18n.js';
import MkVerification from '@/components/MkVerification.vue';
import * as Misskey from 'misskey-js';

const props = withDefaults(defineProps<{
	user: Misskey.entities.User;
	nowrap?: boolean;
	interactiveBadge?: boolean;
	link?: boolean;
}>(), {
	nowrap: true,
	interactiveBadge: true,
	link: false,
});
</script>

<style lang="scss" module>
.verified {
	display: inline-flex;
	align-items: center;
	max-width: 100%;
	gap: .18em;
	vertical-align: bottom;
	&.nowrap > :first-child {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
}

.linked {
	> .link, &.nowrap > .link {
		min-width: 24px;
		overflow-wrap: anywhere;
		line-height: max(24px, 1.35em);

		&:hover {
			text-decoration: underline;
		}
	}

	> [role="button"] {
		box-sizing: content-box;
		padding: max(0px, (24px - 1.18em) / 2);
		cursor: pointer;
	}

	> :focus-visible {
		outline-offset: -2px;
	}
}
</style>
