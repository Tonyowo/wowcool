<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XRoot v-if="!postId" :post="null"/>
<XRoot v-else-if="post && post.id === postId && post.userId === $i?.id" :key="post.id" :post="post"/>
<MkError v-else-if="failed" @retry="load"/>
<MkLoading v-else/>
</template>

<script lang="ts" setup>
import { onActivated, onBeforeUnmount, onDeactivated, shallowRef, ref, watch } from 'vue';
import type { entities } from 'misskey-js';
import XRoot from './edit.root.vue';
import { misskeyApi } from '@/utility/misskey-api.js';
import { useGlobalEvent } from '@/events.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { useRouter } from '@/router.js';

const props = defineProps<{ postId?: string }>();
const router = useRouter();
const post = shallowRef<entities.GalleryPost>();
const failed = ref(false);
let request: AbortController | undefined;
let active = true;

async function load() {
	request?.abort();
	post.value = undefined;
	failed.value = false;
	const postId = props.postId;
	if (!active || !postId) return;
	const current = request = new AbortController();
	try {
		const item = await misskeyApi('gallery/posts/show', { postId }, undefined, current.signal);
		if (current.signal.aborted || postId !== props.postId) return;
		if (item.userId !== $i?.id) {
			router.replace('/gallery/:postId', { params: { postId } });
			return;
		}
		post.value = item;
	} catch {
		if (!current.signal.aborted) failed.value = true;
	}
}

useGlobalEvent('galleryDeleted', (_, id) => {
	if (props.postId !== id) return;
	request?.abort();
	post.value = undefined;
	failed.value = true;
});
watch(() => props.postId, load, { immediate: true });
onBeforeUnmount(() => request?.abort());
onDeactivated(() => {
	active = false;
	request?.abort();
});
onActivated(() => {
	if (active) return;
	active = true;
	if (!post.value) void load();
});

definePage(() => ({
	title: props.postId ? i18n.ts._creator.work : i18n.ts._creator.publish,
	icon: 'ti ti-edit',
}));
</script>
