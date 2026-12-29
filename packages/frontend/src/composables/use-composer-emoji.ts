/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, defineAsyncComponent, nextTick, onDeactivated, ref, watch } from 'vue';
import type { Ref } from 'vue';
import type MkPostFormTextEditor from '@/components/MkPostFormTextEditor.vue';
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
	let addedSpace = false;

	function dismissEmoji() {
		if (!emojiOpen.value) return false;
		emojiOpen.value = false;
		editor.value?.focus();
		editor.value?.setSelectionRange(start, end);
		return true;
	}

	function toggleEmoji() {
		if (dismissEmoji() || !editor.value) return;
		({ start, end } = editor.value.getSelectionRange());
		addedSpace = false;
		editor.value.blur();
		emojiOpen.value = true;
		nextTick(() => editor.value?.getRootEl()?.scrollIntoView({ block: 'nearest' }));
	}

	// Keep the keyboard closed while inserting, including after replacing a selection.
	function chooseEmoji(emoji: string) {
		if (!emojiOpen.value) return;
		const caret = start + emoji.length;
		// MFM treats :name:ABC as literal text. Leave the caret before the
		// separator so consecutive picks stay together, including in chat.
		const after = text.value.slice(addedSpace ? end + 1 : end);
		const needsSpace = emoji.startsWith(':') && /^[a-zA-Z0-9]/.test(after);
		text.value = text.value.slice(0, start) + emoji + (needsSpace ? ' ' : '') + after;
		start = end = caret;
		addedSpace = needsSpace;
		if (needsSpace) editor.value?.rememberEmojiSpace(text.value, caret);
	}

	watch(text, value => {
		if (emojiOpen.value) {
			start = end = value.length;
			addedSpace = false;
		}
	}, { flush: 'sync' });
	onDeactivated(() => {
		emojiOpen.value = false;
	});

	return { emojiOpen, pinnedEmojis, toggleEmoji, chooseEmoji, dismissEmoji };
}
