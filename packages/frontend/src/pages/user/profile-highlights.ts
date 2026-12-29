/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { entities } from 'misskey-js';

// Keep the author's order. Long fields, verified URLs and rich MFM stay in the full view.
export function profileHighlights(user: Pick<entities.UserDetailed, 'host' | 'fields' | 'isBlocking' | 'isBlocked' | 'verifiedLinks'>) {
	if (user.host || user.isBlocking || user.isBlocked) return [];
	const fields = [];
	for (const field of user.fields.slice(0, 3)) {
		if (!/^[\p{L}\p{M}\p{N} ·]{1,8}$/u.test(field.name) ||
			!/^#?[\p{L}\p{M}\p{N} ·、，《》!?！？]{1,14}$/u.test(field.value) ||
			!field.name.trim() || !field.value.trim() || user.verifiedLinks.includes(field.value)) break;
		fields.push(field);
	}
	return fields;
}
