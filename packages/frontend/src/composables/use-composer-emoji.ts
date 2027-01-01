/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, defineAsyncComponent, nextTick, onDeactivated, ref, watch } from 'vue';
import type { Ref } from 'vue';
import type MkPostFormTextEditor from '@/components/MkPostFormTextEditor.vue';
import { customEmojisMap } from '@/custom-emojis.js';
import { EMOJI_JOINER, isFollowedByAsciiAlphanumeric, tokenizePostFormCustomEmojis } from '@/utility/post-form-custom-emojis.js';
import { prefer } from '@/preferences.js';

export const ComposerEmojiPicker = defineAsyncComponent(() => import('@/components/MkEmojiPicker.vue'));

export function useComposerEmoji(editor: Readonly<Ref<InstanceType<typeof MkPostFormTextEditor> | null>>, text: Ref<string>) {
	const emojiOpen = ref(false);
	const pinnedEmojis = computed(() => {
		const id = prefer.r.emojiPaletteForMain.value;
		const palettes = prefer.r.emojiPalettes.value;
		return (id == null ? palettes[0] : palettes.find(palette => palette.id === id))?.emojis ?? [];
	});
	let start = 0;
	let end = 0;

	function dismissEmoji() {
		if (!emojiOpen.value) return false;
		emojiOpen.value = false;
		editor.value?.focus();
		editor.value?.setSelectionRange(start, end);
		return true;
	}

	function toggleEmoji() {
		if (dismissEmoji() || !editor.value) return;
		// Blur may commit a pending IME candidate and adjust the caret.
		editor.value.blur();
		({ start, end } = editor.value.getSelectionRange());
		emojiOpen.value = true;
		nextTick(() => editor.value?.getRootEl()?.scrollIntoView({ block: 'nearest' }));
	}

	// Keep the keyboard closed while inserting, including after replacing a selection.
	function chooseEmoji(emoji: string) {
		if (!emojiOpen.value) return;
		let before = text.value.slice(0, start);
		const after = text.value.slice(end);
		const joiner = emoji.startsWith(':') && isFollowedByAsciiAlphanumeric(after, 0) ? EMOJI_JOINER : '';
		// Keycap emojis start with an ASCII digit. Protect the previous
		// custom emoji as well, even when inserting into existing text.
		if (before.endsWith(':' + EMOJI_JOINER)) before = before.slice(0, -1);
		if (isFollowedByAsciiAlphanumeric(emoji, 0) && before.endsWith(':') &&
			tokenizePostFormCustomEmojis(before, name => customEmojisMap.has(name)).at(-1)?.type === 'customEmoji') {
			before += EMOJI_JOINER;
		}
		const prefix = before + emoji + joiner;
		text.value = prefix + after;
		start = end = prefix.length;
	}

	watch(text, value => {
		if (emojiOpen.value) {
			start = end = value.length;
		}
	}, { flush: 'sync' });
	onDeactivated(() => {
		emojiOpen.value = false;
	});

	return { emojiOpen, pinnedEmojis, toggleEmoji, chooseEmoji, dismissEmoji };
}
