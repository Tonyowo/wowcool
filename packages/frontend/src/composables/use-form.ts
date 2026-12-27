/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, reactive, ref, watch } from 'vue';
import type { Reactive } from 'vue';
import { deepEqual } from '@/utility/deep-equal';

function copy<T>(v: T): T {
	return JSON.parse(JSON.stringify(v));
}

function unwrapReactive<T>(v: Reactive<T>): T {
	return JSON.parse(JSON.stringify(v));
}

export function useForm<T extends Record<string, any>>(initialState: T, save: (newState: T, changes: Partial<T>) => Promise<void>) {
	const currentState = reactive<T>(copy(initialState));
	const previousState = reactive<T>(copy(initialState));

	const modifiedStates = reactive<Record<keyof T, boolean>>((() => {
		const obj: Record<keyof T, boolean> = {} as Record<keyof T, boolean>;
		for (const key in initialState) {
			obj[key] = false;
		}
		return obj;
	})());
	const modified = computed(() => Object.values(modifiedStates).some(v => v));
	const modifiedCount = computed(() => Object.values(modifiedStates).filter(v => v).length);

	watch([currentState, previousState], () => {
		for (const key in modifiedStates) {
			(modifiedStates as any)[key] = !deepEqual(currentState[key], previousState[key]);
		}
	}, { deep: true });

	const saving = ref(false);

	async function _save() {
		if (saving.value) return;
		const snapshot = unwrapReactive<T>(currentState);
		const changes: Partial<T> = {};
		for (const key in snapshot) {
			if (!deepEqual(snapshot[key], previousState[key])) changes[key] = snapshot[key];
		}
		if (!Object.keys(changes).length) return;
		saving.value = true;
		try {
			await save(snapshot, changes);
			// Edits made during the request still need to be saved.
			Object.assign(previousState, snapshot);
		} finally {
			saving.value = false;
		}
	}

	function discard() {
		if (saving.value) return;
		for (const key in currentState) {
			currentState[key] = copy(previousState[key]);
		}
	}

	return {
		state: currentState,
		savedState: previousState,
		modifiedStates,
		modified,
		modifiedCount,
		saving,
		save: _save,
		discard,
	};
}
