/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { pulseDay, recordExposure, recordSignal } from '@/utility/community-pulse.js';
import { computed, inject, onActivated, onDeactivated, provide, ref, watch } from 'vue';
import type { entities } from 'misskey-js';
import { discussionPreferences } from '@/utility/discussion-preferences.js';
import { useGlobalEvent } from '@/events.js';
import { canRemember } from '@/utility/community-history.js';
import { visibleModals } from '@/utility/feedback.js';
import type { InjectionKey, ObjectDirective, Ref } from 'vue';

type Surface = 'home' | 'explore' | 'plaza' | 'topics' | 'related';

// Keep recent screen impressions in memory. Never count a prefetched card as viewed.
const recent = new Set<string>();
export function recentDiscovery() {
	ensureDay();
	return new Set(recent);
}

function rememberCard(id: string) {
	ensureDay();
	recent.delete(id);
	recent.add(id);
	if (recent.size > 150) recent.delete(recent.values().next().value!);
}

const surface: InjectionKey<(id: string) => Surface | null> = Symbol('discovery');

// In-memory only. No IDs are sent or saved across reloads/account changes.
const impressions = ref<{ id: string; author: string; hidden: boolean }[]>([]);
const explored = ref(new Set<string>());

let date = '';

function ensureDay() {
	const today = pulseDay();
	if (date === today) return;
	date = today;
	impressions.value = [];
	explored.value.clear();
	recent.clear();
}

export function provideDiscovery(surfaceFor: (id: string) => Surface | null) {
	provide(surface, surfaceFor);
	return computed(() => {
		const list = impressions.value;
		return {
			n: list.length,
			authors: new Set(list.map(item => item.author)).size,
			repeat: list.filter(item => explored.value.has(item.id)).length,
			hidden: Math.round(100 * list.filter(item => item.hidden).length / (list.length || 1)),
		};
	});
}

export function provideRelatedDiscovery() {
	let enabled = discussionPreferences().personalize;
	useGlobalEvent('communityTopicPreferencesChanged', () => { enabled = discussionPreferences().personalize; });
	provideDiscovery(() => enabled ? 'related' : null);
}

// A prefetch, a glimpse while scrolling or time behind a dialog is not a view.
export function observeVisibleCard(el: Element, read: () => void, kind: 'card' | 'detail' = 'card') {
	// A long detail body can exceed the viewport many times over.
	const threshold = kind === 'detail' ? 0 : 0.25;
	const duration = kind === 'detail' ? 1500 : 800;
	let timer: number | undefined;
	let finished = false;

	function reset() {
		window.clearTimeout(timer);
		timer = undefined;
	}

	function resume() {
		reset();
		observer.disconnect();
		if (!finished && !window.document.hidden && !visibleModals.value) observer.observe(el);
	}

	function stop() {
		finished = true;
		reset();
		unwatch();
		observer.disconnect();
		window.document.removeEventListener('visibilitychange', resume);
	}

	const observer = new IntersectionObserver(entries => {
		for (const entry of entries) {
			if (!entry.isIntersecting || entry.intersectionRatio <= 0 || entry.intersectionRatio < threshold || window.document.hidden || visibleModals.value || finished) {
				reset();
				continue;
			}
			timer ??= window.setTimeout(() => {
				timer = undefined;
				if (window.document.hidden || visibleModals.value || !el.isConnected || finished) return;
				// A detail can remain open across days. recordVisit deduplicates per day.
				if (kind === 'card') stop();
				read();
			}, duration);
		}
	}, { threshold });
	const unwatch = watch(visibleModals, resume, { flush: 'sync' });
	window.document.addEventListener('visibilitychange', resume);
	resume();
	return stop;
}

function countCard(note: entities.Note) {
	const original = note.visibility === 'public' && !note.user.host && !note.user.isBot &&
		!note.replyId && !note.renoteId && !note.channelId && !note.privateAudience;
	const source = original ? note.user.verification?.kind === 'official' ? 'official' : 'member' : undefined;
	recordExposure(note.id, note.userId, explored.value.has(note.id), source);
}

// Compact plaza suggestions have no MkNote. Count the visible summary once,
// using the same in-memory ID set as a full card further down the timeline.
const observed = new WeakMap<HTMLElement, () => void>();

function trackSummary(el: HTMLElement, note: entities.Note) {
	observed.get(el)?.();
	if (typeof IntersectionObserver === 'undefined') return;
	observed.set(el, observeVisibleCard(el, () => {
		rememberCard(note.id);
		countCard(note);
	}));
}

export const vExposure: ObjectDirective<HTMLElement, entities.Note> = {
	mounted(el, { value }) {
		trackSummary(el, value);
	},
	updated(el, { value, oldValue }) {
		if (value.id !== oldValue?.id) trackSummary(el, value);
	},
	beforeUnmount(el) {
		observed.get(el)?.();
		observed.delete(el);
	},
};

export function observeDiscovery(element: Readonly<Ref<Element | null>>, note: entities.Note, hidden: Readonly<Ref<unknown>>) {
	const surfaceFor = inject(surface, null);
	if (!surfaceFor?.(note.id) || typeof IntersectionObserver === 'undefined') return;
	const active = ref(true);
	onActivated(() => { active.value = true; });
	onDeactivated(() => { active.value = false; });
	let counted = false;
	watch([element, hidden, active], ([el, blocked, enabled], _, cleanup) => {
		if (!el || blocked || !enabled || counted) return;
		cleanup(observeVisibleCard(el, () => {
			const location = surfaceFor(note.id);
			if (!location || hidden.value) return;
			counted = true;
			// Explicit searches and discussion pages contribute public IDs only.
			if (location === 'related' && !canRemember(note)) return;
			rememberCard(note.id);
			// Cross-tab deduplication only. Keep home/recommendation counters comparable.
			if (location === 'topics' || location === 'related') return;
			if (location === 'explore') {
				recordSignal(note.id, 'overlaps');
				explored.value.add(note.id);
				if (explored.value.size > 100) explored.value.delete([...explored.value][0]);
			} else if (!impressions.value.some(item => item.id === note.id)) {
				countCard(note);
				impressions.value.push({ id: note.id, author: note.userId, hidden: false });
				if (impressions.value.length > 20) impressions.value.shift();
			}
		}));
	}, { immediate: true, flush: 'post' });
	watch(hidden, rule => {
		ensureDay();
		const item = impressions.value.find(entry => entry.id === note.id);
		const location = surfaceFor(note.id);
		if (rule && (location === 'home' || location === 'plaza')) {
			if (item) item.hidden = true;
			recordSignal(note.id, 'hides');
		}
	});
}
