/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { onActivated, onDeactivated, shallowReactive, shallowRef, ref, watch } from 'vue';
import type { entities } from 'misskey-js';
import { onAppResume } from '@/utility/app-resume.js';
import { misskeyApi } from '@/utility/misskey-api.js';

type Status = entities.WorksRateRequest['status'];
type Counts = Pick<entities.WorksLibraryResponse, 'want' | 'doing' | 'done' | 'rated'>;

// Only remember status for the current signed-in session, never private journal text.
export const workStatuses = shallowReactive(new Map<string, Status>());
export const savingWorks = shallowReactive(new Set<string>());
export const recentShelf = shallowRef<{ id: string; title: string; category: string; parent?: string; hasSubtitles: boolean }[]>([]);
export const libraryCounts = shallowRef<Counts>();
let pending: Promise<void> | undefined;
let expires = 0;
let revision = 0;

export function rememberWorkStatus(id: string, status: Status) {
	revision++;
	expires = 0;
	if (status !== 'want' && status !== 'doing' && recentShelf.value.some(item => item.id === id)) recentShelf.value = recentShelf.value.filter(item => item.id !== id);
	if (status === 'none') workStatuses.delete(id);
	else workStatuses.set(id, status);
}

let viewers = 0;
const visibleCards = new Map<string, number>();
let stopResume: (() => void) | undefined;

// A shelf can render dozens of work cards. Keep one listener for the active views.
export function useRecentInterests(enabled: () => boolean, workId?: () => string) {
	const active = ref(true);
	onActivated(() => { active.value = true; });
	onDeactivated(() => { active.value = false; });
	watch(() => active.value && enabled() ? workId?.() ?? true : false, (visible, _, onCleanup) => {
		if (!visible) return;
		if (typeof visible === 'string') visibleCards.set(visible, (visibleCards.get(visible) ?? 0) + 1);
		if (++viewers === 1) {
			stopResume = onAppResume(() => {
				expires = 0;
				void loadRecentInterests();
			});
		}
		void loadRecentInterests();
		onCleanup(() => {
			if (typeof visible === 'string') {
				const count = visibleCards.get(visible) ?? 0;
				if (count > 1) visibleCards.set(visible, count - 1);
				else visibleCards.delete(visible);
			}
			if (--viewers === 0) stopResume?.();
		});
	}, { immediate: true });
}

// Share the recent page between cards. Older entries are checked on demand.
export function loadRecentInterests(): Promise<void> {
	if (pending) return pending;
	if (Date.now() < expires) return Promise.resolve();
	const start = revision;
	pending = misskeyApi('works/library', {}, undefined, AbortSignal.timeout(12000)).then(async page => {
		if (start !== revision) return;
		const { want, doing, done, rated } = page;
		libraryCounts.value = { want, doing, done, rated };
		recentShelf.value = page.items.filter(item => item.status === 'want' || item.status === 'doing')
			.slice(0, 3).map(({ work, hasSubtitles }) => ({ id: work.id, title: work.title, category: work.category, parent: work.parent, hasSubtitles }));
		if (!page.more) workStatuses.clear();
		for (const item of page.items) {
			if (item.status !== 'none') workStatuses.set(item.work.id, item.status);
			else workStatuses.delete(item.work.id);
		}
		// A missing card on a partial page may have moved further down or been
		// removed elsewhere. Recheck only previously marked cards still on screen.
		if (page.more) {
			const recent = new Set(page.items.map(item => item.work.id));
			for (const id of Array.from(visibleCards.keys())) {
				if (start !== revision) return;
				if (recent.has(id) || !visibleCards.has(id) || !workStatuses.has(id) || savingWorks.has(id)) continue;
				const entry = await readEntry(id);
				if (start !== revision) return;
				if (entry && entry.status !== 'none') workStatuses.set(id, entry.status);
				else workStatuses.delete(id);
			}
		}
		expires = Date.now() + 60000;
	}).catch(() => {
		// A missing preview never authorizes a write.
		expires = Date.now() + 5000;
	}).finally(() => {
		pending = undefined;
	});
	return pending;
}

async function readEntry(workId: string) {
	const page = await misskeyApi('works/library', { workId }, undefined, AbortSignal.timeout(12000));
	const entry = page.items[0];
	if (page.items.length > 1 || (entry && (entry.work.id !== workId || !entry.version))) throw new Error('Unexpected work entry');
	return entry;
}

export async function addToInterests(workId: string, status: 'want' | 'doing' | 'done' = 'want', expected?: Status) {
	if (savingWorks.has(workId)) return;
	savingWorks.add(workId);
	try {
		const current = await readEntry(workId);
		if (expected && current?.status !== expected) {
			rememberWorkStatus(workId, current?.status ?? 'none');
			return 'changed';
		}
		if (current && (current.status === status || (!expected && current.status !== 'none'))) {
			rememberWorkStatus(workId, current.status);
			return 'existing';
		}
		try {
			if (current) {
				// Change only the status of an existing score, review or journal.
				await misskeyApi('works/update-library', { items: [{ workId, version: current.version, status }] }, undefined, AbortSignal.timeout(15000));
			} else {
				const saved = await misskeyApi('works/rate', { workId, version: null, status, score: 0, review: '', spoiler: false }, undefined, AbortSignal.timeout(15000));
				if (!saved.version) throw new Error('Missing work version');
			}
		} catch (error) {
			// A response may have been lost, or another device may have won. Never retry the write.
			const actual = await readEntry(workId);
			if (!actual || actual.status === 'none') throw error;
			rememberWorkStatus(workId, actual.status);
			return 'existing';
		}
		rememberWorkStatus(workId, status);
		if (libraryCounts.value) {
			const counts = { ...libraryCounts.value };
			const old = current?.status;
			if (old === 'want' || old === 'doing' || old === 'done') counts[old] = Math.max(0, counts[old] - 1);
			counts[status]++;
			libraryCounts.value = counts;
		}
		if (viewers) void loadRecentInterests();
		return 'added';
	} finally {
		savingWorks.delete(workId);
	}
}
