/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Both queries use s for the edition and u for its local publisher.
export function publicWorkSubtitle(viewer: ':viewer' | '$1') {
	return [
		"s.state = 'public' AND u.verification->>'kind' IS NOT NULL AND u.verification->>'canPublishSubtitles' = 'true'",
		'NOT EXISTS (SELECT 1 FROM muting WHERE "muterId" = :viewer AND "muteeId" = s."userId")',
		'NOT EXISTS (SELECT 1 FROM blocking WHERE ("blockerId" = :viewer AND "blockeeId" = s."userId") OR ("blockeeId" = :viewer AND "blockerId" = s."userId"))',
	].join(' AND ').replaceAll(':viewer', viewer);
}

// Only advance subtitle receipts. Other calendar events keep their exact-match semantics.
export function subtitleSeen(receipt: unknown, time: number) {
	return typeof receipt === 'string' && receipt.split('|').some(event =>
		/^subtitle:\d{4}-\d{2}-\d{2}:\d{13}$/.test(event) && Number(event.split(':')[2]) >= time);
}

export function mergeCalendarRead(previous: unknown, next: string) {
	if (typeof previous !== 'string') return next;
	const latest = previous.split('|').find(event => subtitleSeen(event, 0));
	if (!latest || subtitleSeen(next, Number(latest.split(':')[2]))) return next;
	return [...next.split('|').filter(event => event && !event.startsWith('subtitle:')), latest].join('|');
}
