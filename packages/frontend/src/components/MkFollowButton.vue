<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<button
	v-if="!blocked && user.id !== $i?.id && (user.host == null || instance.federation !== 'none' || isFollowing || hasPendingFollowRequestFromYou)"
	type="button"
	class="_button"
	:class="[$style.root, { [$style.wait]: wait, [$style.active]: isFollowing || hasPendingFollowRequestFromYou, [$style.full]: full, [$style.large]: large, [$style.suggested]: suggested, [$style.relation]: relation }]"
	:aria-label="retryRelation || failed ? i18n.ts.retry : wait ? i18n.ts.processing : checking ? i18n.ts.loading : suggestionLabel"
	:aria-busy="wait || checking"
	:disabled="wait || checking"
	@click="onClick"
>
	<template v-if="retryRelation || failed">
		<span v-if="full" :class="$style.text">{{ i18n.ts.retry }}</span><i class="ti ti-refresh" aria-hidden="true"></i>
	</template>
	<template v-else-if="!wait && !checking">
		<template v-if="hasPendingFollowRequestFromYou">
			<span v-if="full" :class="$style.text">{{ i18n.ts.followRequestPending }}</span><i class="ti ti-hourglass-empty" aria-hidden="true"></i>
		</template>
		<template v-else-if="isFollowing">
			<span v-if="full" :class="$style.text">{{ isFollowed ? i18n.ts._communityRelations.mutual : relation ? i18n.ts._communityRelations.followed : i18n.ts.youFollowing }}</span><i v-if="!relation" class="ti ti-minus"></i><i v-else-if="isFollowed" class="ti ti-arrows-exchange" aria-hidden="true"></i>
		</template>
		<template v-else-if="needsRequest">
			<span v-if="full" :class="$style.text">{{ i18n.ts.followRequest }}</span><i class="ti ti-user-plus" aria-hidden="true"></i>
		</template>
		<template v-else>
			<span v-if="full" :class="$style.text">{{ followLabel }}</span><i class="ti ti-user-plus" aria-hidden="true"></i>
		</template>
	</template>
	<template v-else>
		<span v-if="full" :class="$style.text">{{ i18n.ts.processing }}</span><MkLoading :em="true" :colored="false"/>
	</template>
</button>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import { acct } from '@@/js/user.js';
import { host } from '@@/js/config.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { useStream } from '@/stream.js';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import { pleaseLogin } from '@/utility/please-login.js';
import { $i } from '@/i.js';
import { refreshCurrentAccount } from '@/accounts.js';
import { prefer } from '@/preferences.js';
import { globalEvents } from '@/events.js';
import { haptic } from '@/utility/haptic.js';
import { invalidateRelationships } from '@/pages/user/relationship-cache.js';

const props = withDefaults(defineProps<{
	user: Misskey.entities.UserDetailed,
	full?: boolean,
	suggested?: boolean,
	relation?: boolean,
	large?: boolean,
}>(), {
	full: false,
	large: false,
});

const emit = defineEmits<{
	(_: 'changed'): void
	(_: 'update:user', value: Misskey.entities.UserDetailed): void
}>();

const blocked = ref(props.user.isBlocking || props.user.isBlocked);
watch(() => [props.user, props.user.isBlocking, props.user.isBlocked], () => {
	blocked.value = props.user.isBlocking || props.user.isBlocked;
});
const isFollowed = ref(props.user.isFollowed);
watch(() => props.user.isFollowed, value => { isFollowed.value = value; });
const isFollowing = ref(props.user.isFollowing);
const hasPendingFollowRequestFromYou = ref(props.user.hasPendingFollowRequestFromYou);
const wait = ref(false);
const checking = ref(false);
const retryRelation = ref(false);
const failed = ref(false);
const needsRequest = computed(() => props.user.isLocked || props.user.host != null);
const followLabel = computed(() => isFollowed.value ? i18n.ts._socialHub.back : i18n.ts.follow);
const suggestionLabel = computed(() => {
	const action = isFollowing.value ? i18n.ts.unfollow
		: hasPendingFollowRequestFromYou.value ? i18n.ts._communityRelations.withdrawRequest + ' · ' + i18n.ts.followRequestPending
		: needsRequest.value ? i18n.ts.followRequest : followLabel.value;
	return action + ' @' + acct(props.user);
});
const connection = useStream().useChannel('main');

type FollowAction = 'follow' | 'unfollow' | 'withdraw';
let disposed = false;
let revision = 0;
let awaitingResult: FollowAction | null = null;
watch(() => props.user, (user, previous) => {
	if (user.id !== previous.id) {
		awaitingResult = null;
		failed.value = false;
	}
	isFollowed.value = user.isFollowed;
	if (user.isFollowing == null) {
		if (user.id !== previous.id) {
			revision++;
			isFollowing.value = undefined;
			hasPendingFollowRequestFromYou.value = undefined;
			if ($i) void refreshRelation();
		}
		return;
	}
	revision++;
	checking.value = retryRelation.value = false;
	isFollowing.value = user.isFollowing;
	hasPendingFollowRequestFromYou.value = user.hasPendingFollowRequestFromYou;
});
if (props.user.isFollowing == null && $i) void refreshRelation();

async function refreshRelation(userId = props.user.id, action = awaitingResult) {
	const current = () => !disposed && userId === props.user.id;
	const owner = $i?.id;
	const request = current() ? ++revision : null;
	if (request != null) {
		checking.value = true;
		retryRelation.value = false;
	}
	const result = await misskeyApi('users/relation', { userId }, undefined, AbortSignal.timeout?.(15000)).catch(() => null);
	if (owner !== $i?.id) return;
	const relation = Array.isArray(result) ? result[0] : result;
	const valid = typeof relation?.isFollowing === 'boolean' && (relation.id == null || relation.id === userId);
	// The user may have entered the home timeline before the write or read finished.
	// Notify the account and feed without touching an unmounted or recycled row.
	if (!current()) {
		if (!action) return;
		if (valid) notifyResult(userId, action, relation);
		else void refreshCurrentAccount(true);
		return;
	}
	if (request !== revision) return;
	checking.value = false;
	if (!valid) {
		retryRelation.value = true;
		return;
	}
	onFollowChange({ ...props.user, ...relation });
}

function notifyResult(userId: string, action: FollowAction, user: Pick<Misskey.entities.UserDetailed, 'isBlocking' | 'isBlocked' | 'isFollowing' | 'hasPendingFollowRequestFromYou'>) {
	if (user.isBlocking || user.isBlocked) return false;
	const followed = user.isFollowing || user.hasPendingFollowRequestFromYou;
	if (action === 'follow' ? !followed : followed) return false;
	invalidateRelationships();
	if (user.isFollowing) globalEvents.emit('followConfirmed', userId);
	else if (user.hasPendingFollowRequestFromYou) globalEvents.emit('followRequested', userId);
	else if (action === 'unfollow') globalEvents.emit('unfollowConfirmed', userId);
	return true;
}

function onFollowChange(user: Misskey.entities.UserDetailed) {
	if (user.id === props.user.id && user.isFollowing != null) {
		revision++;
		checking.value = retryRelation.value = failed.value = false;
		isFollowing.value = user.isFollowing;
		blocked.value = (user.isBlocking ?? props.user.isBlocking) || (user.isBlocked ?? props.user.isBlocked);
		isFollowed.value = user.isFollowed ?? isFollowed.value;
		emit('update:user', {
			...props.user,
			isBlocking: user.isBlocking ?? props.user.isBlocking,
			isBlocked: user.isBlocked ?? props.user.isBlocked,
			isFollowing: user.isFollowing,
			isFollowed: isFollowed.value,
			notify: user.notify,
			withReplies: user.withReplies,
			hasPendingFollowRequestFromYou: user.hasPendingFollowRequestFromYou,
		});
		hasPendingFollowRequestFromYou.value = user.hasPendingFollowRequestFromYou;
		if (awaitingResult && !blocked.value) {
			const action = awaitingResult;
			awaitingResult = null;
			if (notifyResult(user.id, action, user)) emit('changed');
			else failed.value = true;
		}
	}
}

async function onClick() {
	if (blocked.value || wait.value || checking.value) return;
	if (retryRelation.value) {
		await refreshRelation();
		return;
	}
	const userId = props.user.id;
	const owner = $i?.id;
	let submitted: FollowAction | null = null;
	const startRevision = revision;
	const stale = () => disposed || blocked.value || props.user.id !== userId || owner !== $i?.id;
	failed.value = false;
	wait.value = true;
	try {
		const isLoggedIn = await pleaseLogin({
			openOnRemote: {
				type: 'web',
				path: `/@${props.user.username}@${props.user.host ?? host}`,
			},
		});
		if (!isLoggedIn || stale()) return;
		haptic();

		if (isFollowing.value) {
			const { canceled } = await os.confirm({
				type: 'warning',
				title: '@' + acct(props.user),
				text: i18n.tsx.unfollowConfirm({ name: props.user.name || props.user.username })
					+ (props.user.host && instance.federation === 'none' ? '\n' + i18n.ts._communityRelations.limitedWarning : ''),
				okText: i18n.ts.unfollow,
			});

			if (canceled) return;

			if (stale() || !isFollowing.value) return;
			submitted = awaitingResult = 'unfollow';
			await misskeyApi('following/delete', {
				userId,
			}, undefined, AbortSignal.timeout?.(30000));
		} else if (hasPendingFollowRequestFromYou.value) {
			const { canceled } = await os.confirm({
				type: 'question',
				text: i18n.tsx.cancelFollowRequestConfirm({ name: props.user.host ? `@${acct(props.user)}` : props.user.name || props.user.username }),
				okText: i18n.ts._communityRelations.withdrawRequest,
				cancelText: i18n.ts.cancel,
			});

			if (canceled) return;

			if (stale() || !hasPendingFollowRequestFromYou.value) return;
			submitted = awaitingResult = 'withdraw';
			await misskeyApi('following/requests/cancel', {
				userId,
			}, undefined, AbortSignal.timeout?.(30000));
		} else {
			if (needsRequest.value || prefer.s.alwaysConfirmFollow) {
				const { canceled } = await os.confirm({
					type: 'question',
					text: i18n.tsx.followConfirm({ name: props.user.host ? `@${acct(props.user)}` : props.user.name || props.user.username }),
					okText: needsRequest.value ? i18n.ts.followRequest : i18n.ts.follow,
				});

				if (canceled) return;
			}

			if (stale() || isFollowing.value || hasPendingFollowRequestFromYou.value) return;
			submitted = awaitingResult = 'follow';
			await misskeyApi('following/create', {
				userId,
				withReplies: prefer.s.defaultFollowWithReplies,
			}, undefined, AbortSignal.timeout?.(30000));
		}
	} catch {
		// A lost response does not mean the server rolled back the write.
		if (!awaitingResult && !stale() && revision === startRevision) failed.value = true;
	} finally {
		if (submitted && owner === $i?.id && (awaitingResult || props.user.id !== userId)) await refreshRelation(userId, submitted);
		wait.value = false;
	}
}

function recoverRelation() {
	if (retryRelation.value && !wait.value) void refreshRelation();
}

onMounted(() => {
	window.addEventListener('online', recoverRelation);
	connection.on('follow', onFollowChange);
	connection.on('unfollow', onFollowChange);
	connection.on('followed', user => {
		if (user.id !== props.user.id || blocked.value) return;
		isFollowed.value = true;
		emit('update:user', { ...props.user, isFollowed: true });
	});
});

onBeforeUnmount(() => {
	window.removeEventListener('online', recoverRelation);
	disposed = true;
	revision++;
	connection.dispose();
});
</script>

<style lang="scss" module>
.root {
	position: relative;
	display: inline-block;
	font-weight: bold;
	color: var(--MI_THEME-fgOnWhite);
	border: solid 1px var(--MI_THEME-accent);
	padding: 0;
	height: 31px;
	font-size: 16px;
	border-radius: 32px;
	background: #fff;

	&.full {
		padding: 0 8px 0 12px;
		font-size: 14px;
	}

	&.large {
		font-size: 16px;
		height: 38px;
		padding: 0 12px 0 16px;
	}

	&:not(.full) {
		width: 31px;
	}

	&:focus-visible {
		outline-offset: 2px;
	}

	&:hover {
		//background: mix($primary, #fff, 20);
	}

	&:active {
		//background: mix($primary, #fff, 40);
	}

	&.active {
		color: var(--MI_THEME-primaryButtonFg, var(--MI_THEME-fgOnAccent));
		background: var(--MI_THEME-primaryButton, var(--MI_THEME-accent));
		border-color: transparent;

		&:is(:hover, :active) {
			background: var(--MI_THEME-primaryButtonHover, var(--MI_THEME-accent));
		}
	}

	&.wait {
		cursor: wait !important;
		opacity: 0.7;
	}
}

.text {
	margin-right: 6px;
}

.root.suggested:not(.full) {
	width: 34px;
	height: 34px;
	border: none;

	&:not(.active) {
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);

		&:hover {
			background: var(--MI_THEME-buttonHoverBg);
		}
	}
}

.root.suggested.full {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	border: none;
	font-weight: 500;
	min-width: 84px;
	height: 36px;
	padding: 0 13px;

	&:not(.active) {
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
	}

	.text {
		order: 1;
		margin: 0;
	}
}

.root.suggested.full.relation {
	flex-shrink: 0;
	min-height: 44px;
	height: auto;
	max-width: 48%;
	padding: 6px 14px;
	box-sizing: border-box;
	white-space: normal;
	overflow-wrap: anywhere;

	&.active {
		min-width: 78px;
		background: var(--MI_THEME-bg);
		color: var(--MI_THEME-fg);
	}
}
</style>
