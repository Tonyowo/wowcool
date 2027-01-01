/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { InjectionKey, Ref, ComputedRef } from 'vue';
import type { entities } from 'misskey-js';
import type { PageMetadata } from '@/page.js';
import type { Router } from '@/router.js';

export type ReplyPin = {
	postId: string;
	authorId: string;
	current: Readonly<Ref<entities.Note | null>>;
	toggle: (reply: entities.Note, pinned: boolean) => Promise<void>;
};

export const DI = {
	replyPin: Symbol() as InjectionKey<ReplyPin | null>,
	routerCurrentDepth: Symbol() as InjectionKey<number>,
	router: Symbol() as InjectionKey<Router>,
	mock: Symbol() as InjectionKey<boolean>,
	pageMetadata: Symbol() as InjectionKey<Ref<PageMetadata | null>>,
	viewId: Symbol() as InjectionKey<string>,
	currentStickyTop: Symbol() as InjectionKey<Ref<number>>,
	currentStickyBottom: Symbol() as InjectionKey<Ref<number>>,
	mfmEmojiReactCallback: Symbol() as InjectionKey<(emoji: string) => void>,
	commentsActive: Symbol() as InjectionKey<ComputedRef<boolean>>,
	disableUrlPreview: Symbol() as InjectionKey<boolean>,
	inModal: Symbol() as InjectionKey<boolean>,
	inAppSearchMarkerId: Symbol() as InjectionKey<Ref<string | null>>,
	relatedRoomIds: Symbol() as InjectionKey<Ref<readonly string[]>>,
	inChannel: Symbol() as InjectionKey<ComputedRef<string | null> | null>, // 現在開いているチャンネルのID
	mkLightboxItemMediaEl: Symbol() as InjectionKey<Ref<HTMLVideoElement | HTMLAudioElement | null>>,
};
