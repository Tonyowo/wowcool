<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<component :is="prefer.s.enablePullToRefresh && pullToRefresh ? MkPullToRefresh : 'div'" :refresher="reloadPage" @contextmenu="onContextmenu">
	<div>
		<MkPaginationControl v-if="props.withControl" :paginator="paginator" style="margin-bottom: 10px"/>

		<MkLoading v-if="paginator.fetching.value && !paginator.items.value.length"/>

		<MkError v-else-if="paginator.error.value" @retry="reloadPage()"/>

		<div v-else-if="paginator.items.value.length === 0" key="_empty_">
			<slot name="empty"><MkResult type="empty"/></slot>
		</div>

		<div v-else key="_root_" :class="{ _contentReady: prefer.s.animation }" class="_gaps">
			<div v-if="direction === 'up' || direction === 'both'" v-show="upButtonVisible">
				<MkButton v-if="!upButtonLoading" v-appear="shouldEnableInfiniteScroll && !upButtonFailed ? onUpButtonAppear : null" :class="$style.more" primary rounded @click="upButtonClick">
					{{ upButtonFailed ? i18n.ts._viewFeedback.retryPage : i18n.ts.loadMore }}
				</MkButton>
				<div v-else :class="$style.moreLoading"><MkLoading inline :delayed="shouldEnableInfiniteScroll"/></div>
			</div>
			<slot :items="getValue(paginator.items)" :fetching="paginator.fetching.value || paginator.fetchingOlder.value"></slot>
			<div v-if="direction === 'down' || direction === 'both'" v-show="downButtonVisible">
				<MkButton v-if="!downButtonLoading" v-appear="shouldEnableInfiniteScroll && !downButtonFailed ? onDownButtonAppear : null" :class="$style.more" primary rounded @click="downButtonClick">
					{{ downButtonFailed ? i18n.ts._viewFeedback.retryPage : i18n.ts.loadMore }}
				</MkButton>
				<div v-else :class="$style.moreLoading"><MkLoading inline :delayed="shouldEnableInfiniteScroll"/></div>
			</div>
		</div>
	</div>
</component>
</template>

<script lang="ts">
export type MkPaginationOptions = {
	autoLoad?: boolean;
	/**
	 * ページネーションを進める方向
	 * - up: 上方向
	 * - down: 下方向 (default)
	 * - both: 双方向
	 *
	 * NOTE: この方向はページネーションの方向であって、アイテムの並び順ではない
	 */
	direction?: 'up' | 'down' | 'both';
	pullToRefresh?: boolean;
	refreshPage?: () => Promise<void>;
	withControl?: boolean;
	forceDisableInfiniteScroll?: boolean;
};
</script>

<script lang="ts" setup generic="T extends IPaginator">
import { isLink } from '@@/js/is-link.js';
import { onMounted, onActivated, onDeactivated, computed, watch, unref } from 'vue';
import { onAppResume } from '@/utility/app-resume.js';
import type { UnwrapRef } from 'vue';
import type { IPaginator } from '@/utility/paginator.js';
import MkButton from '@/components/MkButton.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import MkPullToRefresh from '@/components/MkPullToRefresh.vue';
import MkPaginationControl from '@/components/MkPaginationControl.vue';
import * as os from '@/os.js';

const props = withDefaults(defineProps<MkPaginationOptions & {
	paginator: T;
}>(), {
	autoLoad: true,
	direction: 'down',
	pullToRefresh: true,
	withControl: false,
	forceDisableInfiniteScroll: false,
});

const shouldEnableInfiniteScroll = computed(() => {
	return prefer.r.enableInfiniteScroll.value && !props.forceDisableInfiniteScroll;
});

function reloadPage() {
	return props.refreshPage ? props.refreshPage() : props.paginator.reload();
}

function onContextmenu(ev: PointerEvent) {
	if (ev.defaultPrevented || ev.pointerType === 'touch' || ev.pointerType === 'pen') return;
	if (ev.target instanceof HTMLElement && (isLink(ev.target) || ev.target.closest('a, input, textarea, button, img, video, [contenteditable]'))) return;
	if (window.getSelection()?.toString() !== '') return;

	ev.preventDefault();
	ev.stopPropagation();
	os.contextMenu([{
		icon: 'ti ti-refresh',
		text: i18n.ts.reload,
		action: () => {
			void reloadPage();
		},
	}], ev);
}

function getValue(v: IPaginator['items']) {
	return unref(v) as UnwrapRef<T['items']>;
}

if (props.autoLoad) {
	// Only retry a failed initial read. Keep loaded pages and manual pagination intact.
	let active = true;

	function retryInitialLoad() {
		const list = props.paginator;
		if (active && navigator.onLine !== false && list.error.value && !list.fetching.value && !list.items.value.length) void list.init();
	}

	onActivated(() => {
		if (active) return;
		active = true;
		retryInitialLoad();
	});
	onDeactivated(() => { active = false; });
	watch(() => props.paginator.error.value, (failed, _, cleanup) => {
		if (!failed) return;
		cleanup(onAppResume(retryInitialLoad));
	}, { immediate: true });

	onMounted(() => {
		props.paginator.init();
	});
}

if (props.paginator.computedParams) {
	watch(props.paginator.computedParams, () => {
		props.paginator.reload();
	}, { immediate: false, deep: true });
}

const upButtonVisible = computed(() => {
	return props.paginator.order.value === 'oldest' ? props.paginator.canFetchOlder.value : props.paginator.canFetchNewer.value;
});
const upButtonLoading = computed(() => {
	return props.paginator.order.value === 'oldest' ? props.paginator.fetchingOlder.value : props.paginator.fetchingNewer.value;
});
const upButtonFailed = computed(() => props.paginator.order.value === 'oldest' ? props.paginator.fetchOlderFailed.value : props.paginator.fetchNewerFailed.value);

function onUpButtonAppear() {
	if (upButtonFailed.value) return;
	upButtonClick();
}

function upButtonClick() {
	if (props.paginator.order.value === 'oldest') {
		props.paginator.fetchOlder();
	} else {
		props.paginator.fetchNewer();
	}
}

const downButtonVisible = computed(() => {
	return props.paginator.order.value === 'oldest' ? props.paginator.canFetchNewer.value : props.paginator.canFetchOlder.value;
});
const downButtonLoading = computed(() => {
	return props.paginator.order.value === 'oldest' ? props.paginator.fetchingNewer.value : props.paginator.fetchingOlder.value;
});
const downButtonFailed = computed(() => props.paginator.order.value !== 'oldest' ? props.paginator.fetchOlderFailed.value : props.paginator.fetchNewerFailed.value);

function onDownButtonAppear() {
	if (downButtonFailed.value) return;
	downButtonClick();
}

function downButtonClick() {
	if (props.paginator.order.value === 'oldest') {
		props.paginator.fetchNewer();
	} else {
		props.paginator.fetchOlder();
	}
}

defineSlots<{
	empty: () => void;
	default: (props: { items: UnwrapRef<T['items']>, fetching: boolean }) => void;
}>();
</script>

<style lang="scss" module>
.moreLoading {
	display: grid;
	place-items: center;
}

.more, .moreLoading {
	min-height: var(--MI-touchTarget);
	margin-left: auto;
	margin-right: auto;
}
</style>
