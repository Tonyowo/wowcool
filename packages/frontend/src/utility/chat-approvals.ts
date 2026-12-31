/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, ref } from 'vue';
import { $i } from '@/i.js';
import { misskeyApi } from '@/utility/misskey-api.js';

// A pending action survives "read all". Keep it out of the account cache and
// accept only counts returned for this session, never deltas from the stream.
const pending = ref(0);
export const pendingApprovals = computed(() => $i?.policies.chatAvailability === 'available' ? pending.value : 0);
let sequence = 0;
let applied = 0;
let timer: number | undefined;

export function beginApprovalCount() {
	// Only a successful response supersedes other reads in this generation.
	const ticket = ++sequence;
	const owner = $i?.id;
	return (count: number) => {
		if (ticket <= applied || owner !== $i?.id || $i?.policies.chatAvailability !== 'available') return;
		if (!Number.isSafeInteger(count) || count < 0) return;
		applied = ticket;
		pending.value = count;
		window.clearTimeout(timer);
	};
}

export function refreshApprovals() {
	// Reads started before a mutation must never bring back its old count.
	applied = ++sequence;
	window.clearTimeout(timer);
	if ($i?.policies.chatAvailability !== 'available') {
		pending.value = 0;
		return;
	}

	// Coalesce bursts across rooms. An active inbox can settle the count with
	// its own summary before this fallback needs to make a separate request.
	timer = window.setTimeout(async () => {
		if (window.document.hidden || navigator.onLine === false) return;
		const apply = beginApprovalCount();
		const result = await misskeyApi('chat/rooms/requests/pending-count', {}, undefined, AbortSignal.timeout?.(15000)).catch(() => null);
		if (result) apply(result.count);
	}, 300);
}
