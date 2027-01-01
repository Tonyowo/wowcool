/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { nextTick, ref, useTemplateRef } from 'vue';

export function useSigninPassword() {
	const password = ref('');
	const incorrect = ref(false);
	const field = useTemplateRef<{ focus(): void }>('passwordField');

	function rejectPassword() {
		password.value = '';
		incorrect.value = true;
		// Wait for the parent form to drop its inert attribute before returning focus.
		void nextTick(() => field.value?.focus());
	}

	return { password, incorrect, rejectPassword };
}
