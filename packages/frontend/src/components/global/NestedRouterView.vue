<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<slot v-if="failed" name="fallback" :failed="true" :retry="retry">
	<MkError @retry="retry"/>
</slot>
<Suspense v-else :timeout="0">
	<component :is="currentPageComponent" :key="key" v-bind="Object.fromEntries(currentPageProps)"/>

	<template #fallback>
		<slot name="fallback" :failed="false" :retry="retry"><MkLoading/></slot>
	</template>
</Suspense>
</template>

<script lang="ts" setup>
import { inject, onBeforeUnmount, onErrorCaptured, provide, ref, shallowRef } from 'vue';
import type { Router } from '@/router.js';
import type { PathResolvedResult } from '@/lib/nirax.js';
import MkLoadingPage from '@/pages/_loading_.vue';
import { DI } from '@/di.js';

const props = defineProps<{
	router?: Router;
}>();

const router = props.router ?? inject(DI.router);

if (router == null) {
	throw new Error('no router provided');
}

const currentDepth = inject(DI.routerCurrentDepth, 0);
provide(DI.routerCurrentDepth, currentDepth + 1);

function resolveNested(current: PathResolvedResult, d = 0): PathResolvedResult | null {
	if (d === currentDepth) {
		return current;
	} else {
		if (current.child) {
			return resolveNested(current.child, d + 1);
		} else {
			return null;
		}
	}
}

const current = resolveNested(router.current)!;
const currentPageComponent = shallowRef('component' in current.route ? current.route.component : MkLoadingPage);
const currentPageProps = ref(current.props);
const key = ref(router.getCurrentFullPath());

const failed = ref(false);
let reloadRequired = false;

function retry() {
	if (reloadRequired && window.navigator.onLine !== false) {
		// A cached module failure or retired asset needs a fresh import map.
		window.location.reload();
		return;
	}
	resetFailure();
}

function resetFailure() {
	reloadRequired = false;
	failed.value = false;
	window.removeEventListener('online', resetFailure);
}

// Only replace a panel whose initial setup failed. Never remount a live form
// because a child component, event handler or save request failed.
onErrorCaptured((error, instance, info) => {
	const panel = instance?.$;
	if (!panel || panel.isMounted || panel.isUnmounted || panel.vnode.key !== key.value) return;
	const setup = info === 'setup function' || info.endsWith('#runtime-0');
	const loader = info === 'async component loader' || info.endsWith('#runtime-13');
	if (!setup && !(loader && panel.type === currentPageComponent.value)) return;
	reloadRequired = loader;
	failed.value = true;
	if (error instanceof TypeError || (error instanceof Error && error.name === 'AbortError')) {
		window.addEventListener('online', resetFailure, { once: true });
	}
	return false;
});

onBeforeUnmount(() => window.removeEventListener('online', resetFailure));

router.useListener('change', ({ resolved }) => {
	const current = resolveNested(resolved);
	if (current == null || 'redirect' in current.route) return;
	resetFailure();
	currentPageComponent.value = current.route.component;
	currentPageProps.value = current.props;
	key.value = router.getCurrentFullPath();
});
</script>
