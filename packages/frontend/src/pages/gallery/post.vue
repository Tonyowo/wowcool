<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions" :tabs="headerTabs">
	<div class="_spacer" style="--MI_SPACER-w: 780px; --MI_SPACER-min: 16px; --MI_SPACER-max: 32px;">
		<div class="_root">
			<div v-if="post" class="rkxwuolj" :class="{ _contentReady: prefer.s.animation }">
				<header :class="$style.creator">
					<MkA :to="userPage(post.user, 'gallery')" :class="$style.author">
						<MkAvatar :user="post.user" :class="$style.avatar"/>
						<div>
							<strong class="_nowrap"><MkUserName :user="post.user"/></strong>
							<small class="_nowrap"><MkAcct :user="post.user"/></small>
						</div>
					</MkA>
					<button v-if="$i" class="_button" :class="$style.save" :aria-pressed="saved" :disabled="saving" @click="toggleSaved">
						<i class="ti" :class="saved ? 'ti-bookmark-filled' : 'ti-bookmark'" aria-hidden="true"></i>
						{{ saveError ? i18n.ts.retry : saved ? labels.savedOne : labels.saveOne }}
					</button>
				</header>
				<button v-if="hidden" class="_button _panel" :class="$style.reveal" @click="revealed = true">
					<i class="ti ti-eye-off" aria-hidden="true"></i>
					{{ post.creation?.spoiler ? labels.spoiler : i18n.ts.sensitive }} · {{ labels.reveal }}
				</button>
				<div v-else class="files">
					<div v-for="file in post.files" :key="file.id" class="file">
						<video v-if="file.type.startsWith('video/')" controls playsinline preload="metadata" :src="file.url"></video>
						<button v-else-if="isPreviewable(file.type)" class="_button" :class="$style.zoom" @click="openImage(file.id)">
							<img loading="lazy" :src="file.url" :alt="file.comment || post.title"/>
						</button>
						<span v-else>{{ file.name }}</span>
					</div>
				</div>
				<div class="body">
					<div class="title">{{ post.title }}</div>
					<div v-if="post.creation" :class="$style.meta">
						<span>{{ post.creation.kind === 'art' ? labels.illustration : labels[post.creation.kind] }}</span>
						<span>{{ labels[post.creation.rights] }}</span>
						<MkA v-if="post.creation.work" :to="topicPath(post.creation.work)">#{{ post.creation.work }}</MkA>
						<MkA v-if="post.creation.character" :to="topicPath(post.creation.character)">#{{ post.creation.character }}</MkA>
						<div v-if="post.creation.credit">{{ labels.source }} · {{ post.creation.credit }}</div>
					</div>
					<div v-if="!hidden" class="description"><Mfm v-if="post.description != null" :text="post.description"/></div>
					<div class="info">
						<i class="ti ti-clock"></i> <MkTime :time="post.createdAt" mode="detail"/>
					</div>
					<div class="actions">
						<div class="like">
							<MkButton v-if="post.isLiked" v-tooltip="i18n.ts._gallery.unlike" :aria-label="i18n.ts._gallery.unlike" class="button" asLike primary :disabled="liking" @click="toggleLike"><i class="ti ti-heart-filled" aria-hidden="true"></i><span v-if="post.likedCount > 0" class="count">{{ post.likedCount }}</span></MkButton>
							<MkButton v-else v-tooltip="i18n.ts._gallery.like" :aria-label="i18n.ts._gallery.like" class="button" asLike :disabled="liking" @click="toggleLike"><i class="ti ti-heart" aria-hidden="true"></i><span v-if="post.likedCount > 0" class="count">{{ post.likedCount }}</span></MkButton>
						</div>
						<div class="other">
							<button v-if="$i && $i.id === post.user.id" v-tooltip="i18n.ts.edit" v-click-anime class="_button" :aria-label="i18n.ts.edit" @click="edit"><i class="ti ti-edit ti-fw"></i></button>
							<button v-tooltip="i18n.ts.shareWithNote" v-click-anime class="_button" :aria-label="i18n.ts.shareWithNote" @click="shareWithNote"><i class="ti ti-repeat ti-fw"></i></button>
							<button v-tooltip="i18n.ts.copyLink" v-click-anime class="_button" :aria-label="i18n.ts.copyLink" @click="copyLink"><i class="ti ti-link ti-fw"></i></button>
							<button v-if="isSupportShare()" v-tooltip="i18n.ts.share" v-click-anime class="_button" :aria-label="i18n.ts.share" @click="share"><i class="ti ti-share ti-fw"></i></button>
							<button v-if="$i && $i.id !== post.user.id" v-click-anime class="_button" :aria-label="i18n.ts.more" @click="showMenu"><i class="ti ti-dots ti-fw"></i></button>
						</div>
					</div>

				</div>
				<XSeries v-if="post.creation?.series" :key="post.id + post.creation.series" :userId="post.userId" :name="post.creation.series" :current="post.id"/>
				<MkPagination :key="post.id" :paginator="otherPostsPaginator" :pullToRefresh="false">
					<template #empty><span></span></template>
					<template #default="{items}">
						<h3><MkA :to="userPage(post.user, 'gallery')">{{ labels.moreFrom }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA></h3>
						<div class="sdrarzaf">
							<MkGalleryPostPreview v-for="item in items" :key="item.id" :post="item" compact hideAuthor/>
						</div>
					</template>
				</MkPagination>
			</div>
			<MkError v-else-if="error" @retry="fetchPost()"/>
			<MkLoading v-else/>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, onActivated, onBeforeUnmount, onDeactivated, watch, ref, defineAsyncComponent, markRaw } from 'vue';
import * as Misskey from 'misskey-js';
import { url } from '@@/js/config.js';
import type { MenuItem } from '@/types/menu.js';
import MkButton from '@/components/MkButton.vue';
import * as os from '@/os.js';
import { onAppResume } from '@/utility/app-resume.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { userPage } from '@@/js/user.js';
import { getType, isPreviewable } from '@/utility/lightbox.js';
import { bookmarkScope } from './portfolio.js';
import MkPagination from '@/components/MkPagination.vue';
import MkGalleryPostPreview from '@/components/MkGalleryPostPreview.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { prefer } from '@/preferences.js';
import { $i } from '@/i.js';
import { settingsSession } from '@/pages/settings/session.js';
import { isSupportShare } from '@/utility/navigator.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import { useRouter } from '@/router.js';
import { Paginator } from '@/utility/paginator.js';

import { globalEvents, useGlobalEvent } from '@/events.js';
import { topicPath } from '@/utility/community-topics.js';
import XSeries from './series.vue';

const labels = i18n.ts._portfolio;
const revealed = ref(false);
const protectedContent = computed(() => post.value?.creation?.spoiler || post.value?.isSensitive || post.value?.files?.some(file => file.isSensitive));
const hidden = computed(() => !revealed.value && protectedContent.value);
const router = useRouter();
const checkSession = $i && settingsSession($i);

const props = defineProps<{
	postId: string;
}>();

const post = ref<Misskey.entities.GalleryPost | null>(null);
const error = ref<any>(null);
const otherPostsPaginator = markRaw(new Paginator('users/gallery/posts', {
	limit: 6,
	computedParams: computed(() => ({
		userId: post.value?.userId ?? '',
		excludeId: props.postId,
	})),
}));

let detailRequest: AbortController | undefined;
useGlobalEvent('galleryUpdated', updated => {
	if (props.postId !== updated.id) return;
	detailRequest?.abort();
	revealed.value = false;
	post.value = updated;
});

useGlobalEvent('galleryDeleted', (_, id) => {
	if (props.postId !== id) return;
	detailRequest?.abort();
	post.value = null;
	error.value = true;
	if (router.currentRoute.value.path === '/gallery/:postId' && router.current.props.get('postId') === id) router.replace('/gallery');
});

async function fetchPost(background = false) {
	const id = props.postId;
	detailRequest?.abort();
	const current = detailRequest = new AbortController();
	if (!background || !saving.value) void checkSaved(id, background);
	if (!background) {
		revealed.value = false;
		error.value = null;
		post.value = null;
	}
	try {
		const result = await misskeyApi('gallery/posts/show', { postId: id }, undefined, current.signal);
		if (current.signal.aborted || props.postId !== id || (background && liking.value)) return;
		if (post.value?.updatedAt !== result.updatedAt) revealed.value = false;
		error.value = null;
		post.value = result;
	} catch (err) {
		if (current.signal.aborted || props.postId !== id) return;
		if (background && post.value && (err as { code?: string }).code !== 'NO_SUCH_POST') return;
		post.value = null;
		error.value = err;
	}
}

function copyLink() {
	if (!post.value) return;
	copyToClipboard(`${url}/gallery/${post.value.id}`);
}

function share() {
	if (!post.value) return;
	navigator.share({
		title: post.value.title,
		text: protectedContent.value ? undefined : post.value.description ?? undefined,
		url: `${url}/gallery/${post.value.id}`,
	});
}

function shareWithNote() {
	if (!post.value) return;
	os.post({
		initialText: `${post.value.title} ${url}/gallery/${post.value.id}`,
		instant: true,
	});
}

const saved = ref(false);
const saving = ref(false);
const saveError = ref(false);
let revision = 0;

async function checkSaved(id: string, background = false) {
	if (!$i) return;
	const request = ++revision;
	saving.value = true;
	if (!background) saved.value = false;
	saveError.value = false;
	try {
		await misskeyApi('i/registry/get', { scope: bookmarkScope, key: id });
		if (request === revision) saved.value = true;
	} catch (err) {
		if (request !== revision) return;
		if ((err as { code?: string }).code === 'NO_SUCH_KEY') saved.value = false;
		else saveError.value = true;
	} finally {
		if (request === revision) saving.value = false;
	}
}

async function toggleSaved() {
	if (!post.value || !$i || saving.value) return;
	const key = post.value.id;
	if (saveError.value) return checkSaved(key);
	const next = !saved.value;
	const request = ++revision;
	saving.value = true;
	try {
		if (next) await misskeyApi('i/registry/set', { scope: bookmarkScope, key, value: true });
		else await misskeyApi('i/registry/remove', { scope: bookmarkScope, key });
		if (request === revision) saved.value = next;
		globalEvents.emit('galleryBookmarkChanged', key, next);
	} catch {
		if (request === revision) saveError.value = true;
	} finally {
		if (request === revision) saving.value = false;
	}
}

async function openImage(id: string) {
	if (!post.value || hidden.value) return;
	const contents = (post.value.files ?? []).filter(file => isPreviewable(file.type)).map(file => ({
		id: file.id, type: getType(file.type), url: file.url, thumbnailUrl: file.thumbnailUrl,
		width: file.properties.width, height: file.properties.height, filename: file.name, file,
	}));
	const defaultIndex = contents.findIndex(item => item.id === id);
	if (defaultIndex < 0) return;
	const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkLightbox.vue').then(x => x.default), {
		contents, defaultIndex, user: post.value.user, initiallyRevealedContentIds: revealed.value ? contents.map(item => item.id) : [id],
	}, { closed: () => dispose() });
}

const liking = ref(false);

async function toggleLike() {
	const item = post.value;
	if (!item || liking.value) return;
	detailRequest?.abort();
	liking.value = true;
	try {
		if (item.isLiked && (await os.confirm({ type: 'warning', text: i18n.ts.unlikeConfirm })).canceled) return;
		if (!checkSession?.() || post.value !== item) return;
		await os.apiWithDialog(item.isLiked ? 'gallery/posts/unlike' : 'gallery/posts/like', { postId: item.id });
		item.isLiked = !item.isLiked;
		item.likedCount = Math.max(0, item.likedCount + (item.isLiked ? 1 : -1));
	} catch {
		// Keep the confirmed state when apiWithDialog reports a failure.
	} finally {
		liking.value = false;
	}
}

function edit() {
	router.push('/gallery/:postId/edit', {
		params: {
			postId: props.postId,
		},
	});
}

async function reportAbuse() {
	if (!post.value) return;

	const pageUrl = `${url}/gallery/${post.value.id}`;

	const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkAbuseReportWindow.vue').then(x => x.default), {
		user: post.value.user,
		evidence: { kind: 'content', url: pageUrl },
	}, {
		closed: () => dispose(),
	});
}

function showMenu(ev: PointerEvent) {
	if (!post.value) return;

	const item = post.value;
	const menuItems: MenuItem[] = [];

	if ($i && $i.id !== post.value.userId) {
		menuItems.push({
			icon: 'ti ti-exclamation-circle',
			text: i18n.ts.reportAbuse,
			action: reportAbuse,
		});

		if ($i.isModerator || $i.isAdmin) {
			menuItems.push({
				type: 'divider',
			}, {
				icon: 'ti ti-trash',
				text: i18n.ts.delete,
				danger: true,
				action: () => os.confirm({
					type: 'warning',
					danger: true,
					okText: i18n.ts.delete,
					text: i18n.ts.deleteConfirm,
				}).then(async ({ canceled }) => {
					// Resuming replaces the object even for an unchanged post. Keep
					// the original revision so an intervening edit still blocks deletion.
					if (canceled || !active || post.value?.id !== item.id || !checkSession?.()) return;
					try {
						await os.apiWithDialog('gallery/posts/delete', { postId: item.id, expectedUpdatedAt: item.updatedAt });
					} catch {
						return; // apiWithDialog reports the error.
					}
					globalEvents.emit('galleryDeleted', item.userId, item.id);
				}),
			});
		}
	}

	os.popupMenu(menuItems, ev.currentTarget ?? ev.target);
}

watch(() => props.postId, () => fetchPost(), { immediate: true });
let active = true;
const stopResume = onAppResume(() => {
	if (active && !liking.value) void fetchPost(true);
});
onDeactivated(() => {
	active = false;
	detailRequest?.abort();
});
onActivated(() => {
	if (active) return;
	active = true;
	if (!liking.value) void fetchPost(true);
});
onBeforeUnmount(() => {
	active = false;
	stopResume();
	detailRequest?.abort();
});

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: post.value ? post.value.title : i18n.ts._communityTools.gallery,
	...post.value ? {
		avatar: post.value.user,
	} : {},
}));
</script>

<style lang="scss" scoped>
.rkxwuolj {
	> .files {
		> .file {
			> img, > video {
				display: block;
				max-width: 100%;
				height: auto;
				margin: 0 auto;
			}

			& + .file {
				margin-top: 16px;
			}
		}
	}

	> .body {
		padding: clamp(12px, 4vw, 32px);
		overflow-wrap: anywhere;

		> .title {
			font-weight: bold;
			font-size: 1.2em;
			margin-bottom: 16px;
		}

		> .info {
			margin-top: 16px;
			font-size: 90%;
			opacity: 0.7;
		}

		> .actions {
			display: flex;
			align-items: center;
			flex-wrap: wrap;
			margin-top: 16px;
			padding: 16px 0 0 0;
			border-top: solid 0.5px var(--MI_THEME-divider);

			> .like {
				> .button {
					::v-deep(.count) {
						margin-left: 0.5em;
					}
				}
			}

			> .other {
				margin-left: auto;

				> button {
					min-width: var(--MI-touchTarget);
					min-height: var(--MI-touchTarget);

					&:hover {
						color: var(--MI_THEME-fgHighlighted);
					}
				}
			}
		}

	}
}

.sdrarzaf {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 12px;
	@container (min-width: 630px) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>

<style lang="scss" module>
.creator, .author, .save {
	display: flex;
	align-items: center;
	gap: 10px;
}
.creator { justify-content: space-between; padding-bottom: 14px; }
.author {
	min-width: 0;
	div { min-width: 0; }
	strong, small { display: block; }
	small { color: var(--MI_THEME-muted); margin-top: 3px; }
}
.avatar { width: 42px; height: 42px; flex: none; }
.save {
	flex: none;
	border-radius: 24px;
	padding-inline: 14px;
	min-height: 42px;
	color: var(--MI_THEME-accent);
	background: var(--MI_THEME-accentedBg);
	font-weight: 600;
	gap: 6px;
	&[aria-pressed=true] { background: var(--MI_THEME-bg); }
}
.zoom {
	display: block;
	width: 100%;
	cursor: zoom-in;
	img {
		display: block;
		max-width: 100%;
		max-height: 76dvh;
		margin: auto;
		border-radius: var(--MI-radius);
	}
}

.reveal {
	display: block;
	width: 100%;
	padding: 38px 12px;
	background: var(--MI_THEME-bg);
	color: var(--MI_THEME-accent);
}

.meta {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
	line-height: 1.6;
	margin-bottom: 14px;
	a { color: var(--MI_THEME-link); }
	div { width: 100%; }
}
</style>
