/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { onUnmounted, reactive } from 'vue';
import * as Misskey from 'misskey-js';
import { EventEmitter } from 'eventemitter3';
import { createVisibilityAwareInterval } from '@@/js/interval.js';
import type { Reactive } from 'vue';
import type { NoteUpdatedEvent } from 'misskey-js/streaming.types.js';
import { useStream } from '@/stream.js';
import { $i } from '@/i.js';
import { store } from '@/store.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { prefer } from '@/preferences.js';
import { globalEvents } from '@/events.js';

type NoteUpdatedEventWithEdit = NoteUpdatedEvent | {
	id: Misskey.entities.Note['id'];
	type: 'updated';
	body: Misskey.entities.Note;
};

export const noteEvents = new EventEmitter<{
	[ev: `reacted:${string}`]: (ctx: { userId: Misskey.entities.User['id']; reaction: string; emoji?: { name: string; url: string; } | null; }) => void;
	[ev: `unreacted:${string}`]: (ctx: { userId: Misskey.entities.User['id']; reaction: string; emoji?: { name: string; url: string; } | null; }) => void;
	[ev: `pollVoted:${string}`]: (ctx: { userId: Misskey.entities.User['id']; choice: number; }) => void;
}>();

const fetchEvent = new EventEmitter<{
	[id: string]: Pick<Misskey.entities.Note, 'reactions' | 'reactionEmojis'>;
}>();

const pollingQueue = new Map<string, {
	referenceCount: number;
	lastAddedAt: number;
	pendingPoll?: symbol;
}>();

// Match the server's local emoji names and preserve variation selectors inside joined emoji.
export function normalizeReaction(name: string): string {
	if (name.startsWith(':')) return name.replace(/^:([\w+-]+):$/, ':$1@.:');
	return name.includes('\u200d') ? name : name.replace(/[\ufe0e\ufe0f]/g, '');
}

function normalizeReactions(reactions: Misskey.entities.Note['reactions']) {
	return Object.entries(reactions).reduce((acc, [name, count]) => {
		const normalizedName = normalizeReaction(name);
		if (acc[normalizedName] == null) {
			acc[normalizedName] = count;
		} else {
			acc[normalizedName] += count;
		}
		return acc;
	}, {} as Misskey.entities.Note['reactions']);
}

function pollingEnqueue(note: Pick<Misskey.entities.Note, 'id' | 'createdAt'>) {
	if (pollingQueue.has(note.id)) {
		const data = pollingQueue.get(note.id)!;
		pollingQueue.set(note.id, {
			...data,
			referenceCount: data.referenceCount + 1,
			lastAddedAt: Date.now(),
		});
	} else {
		pollingQueue.set(note.id, {
			referenceCount: 1,
			lastAddedAt: Date.now(),
		});
	}
}

function pollingDequeue(note: Pick<Misskey.entities.Note, 'id' | 'createdAt'>) {
	const data = pollingQueue.get(note.id);
	if (data == null) return;

	if (data.referenceCount === 1) {
		pollingQueue.delete(note.id);
	} else {
		pollingQueue.set(note.id, {
			...data,
			referenceCount: data.referenceCount - 1,
		});
	}
}

const CAPTURE_MAX = 30;
const MIN_POLLING_INTERVAL = 1000 * 10;
const POLLING_INTERVAL =
	prefer.s.pollingInterval === 1 ? MIN_POLLING_INTERVAL * 1.5 * 1.5 :
	prefer.s.pollingInterval === 2 ? MIN_POLLING_INTERVAL * 1.5 :
	prefer.s.pollingInterval === 3 ? MIN_POLLING_INTERVAL :
	MIN_POLLING_INTERVAL;

// documentが非表示の間はポーリングを停止する
createVisibilityAwareInterval(() => {
	if (!$i || window.navigator.onLine === false) return;
	const ids = [...pollingQueue.entries()]
		.filter(([k, v]) => Date.now() - v.lastAddedAt < 1000 * 60 * 5) // 追加されてから一定時間経過したものは省く
		.map(([k, v]) => k)
		.sort((a, b) => (a > b ? -1 : 1)) // 新しいものを優先するためにIDで降順ソート
		.slice(0, CAPTURE_MAX);

	if (ids.length === 0) return;

	const ticket = Symbol();
	for (const id of ids) pollingQueue.get(id)!.pendingPoll = ticket;

	// まとめてリクエストするのではなく、個別にHTTPリクエスト投げてCDNにキャッシュさせた方がサーバーの負荷低減には良いかもしれない？
	misskeyApi('notes/show-partial-bulk', {
		noteIds: ids,
	}).then((items) => {
		for (const item of items) {
			// Ignore snapshots which predate a confirmed interaction or newer poll.
			if (pollingQueue.get(item.id)?.pendingPoll !== ticket) continue;
			fetchEvent.emit(item.id, {
				reactions: item.reactions,
				reactionEmojis: item.reactionEmojis,
			});
		}
	}, () => {
		// Keep the last confirmed reactions and let the next interval refresh them.
	});
}, POLLING_INTERVAL);

function pollingSubscribe(props: {
	note: Pick<Misskey.entities.Note, 'id' | 'createdAt'>;
	$note: ReactiveNoteData;
}) {
	const { note, $note } = props;

	function onFetched(data: Pick<Misskey.entities.Note, 'reactions' | 'reactionEmojis'>): void {
		$note.reactions = normalizeReactions(data.reactions);
		$note.reactionCount = Object.values(data.reactions).reduce((a, b) => a + b, 0);
		$note.reactionEmojis = data.reactionEmojis;
	}

	pollingEnqueue(note);
	fetchEvent.on(note.id, onFetched);

	return () => {
		pollingDequeue(note);
		fetchEvent.off(note.id, onFetched);
	};
}

function realtimeSubscribe(props: {
	note: Misskey.entities.Note;
	$note: ReactiveNoteData;
}) {
	const { note, $note } = props;
	const connection = useStream();

	function onStreamNoteUpdated(noteData: NoteUpdatedEventWithEdit): void {
		const { type, id, body } = noteData;

		if (id !== note.id) return;

		switch (type) {
			case 'reacted': {
				noteEvents.emit(`reacted:${id}`, {
					userId: body.userId,
					reaction: body.reaction,
					emoji: body.emoji,
				});
				break;
			}

			case 'unreacted': {
				noteEvents.emit(`unreacted:${id}`, {
					userId: body.userId,
					reaction: body.reaction,
				});
				break;
			}

			case 'pollVoted': {
				noteEvents.emit(`pollVoted:${id}`, {
					userId: body.userId,
					choice: body.choice,
				});
				break;
			}

			case 'deleted': {
				globalEvents.emit('noteDeleted', id);
				break;
			}

			case 'updated': {
				globalEvents.emit('noteUpdated', body);
				Object.assign(note, body);
				$note.reactions = normalizeReactions(body.reactions);
				$note.reactionCount = body.reactionCount;
				$note.reactionEmojis = body.reactionEmojis;
				if (body.myReaction !== undefined) $note.myReaction = body.myReaction && normalizeReaction(body.myReaction);
				$note.pollChoices = body.poll?.choices ?? [];
				break;
			}
		}
	}

	function capture(withHandler = false): void {
		connection.send('sr', { id: note.id });
		if (withHandler) connection.on('noteUpdated', onStreamNoteUpdated);
	}

	function decapture(withHandler = false): void {
		connection.send('un', { id: note.id });
		if (withHandler) connection.off('noteUpdated', onStreamNoteUpdated);
	}

	function onStreamConnected() {
		capture(false);
	}

	capture(true);
	connection.on('_connected_', onStreamConnected);

	return () => {
		decapture(true);
		connection.off('_connected_', onStreamConnected);
	};
}

export type ReactiveNoteData = {
	reactions: Misskey.entities.Note['reactions'];
	reactionCount: Misskey.entities.Note['reactionCount'];
	reactionEmojis: Misskey.entities.Note['reactionEmojis'];
	myReaction: Misskey.entities.Note['myReaction'];
	pollChoices: NonNullable<Misskey.entities.Note['poll']>['choices'];
};

const noReaction = Symbol();

export function useNoteCapture(props: {
	note: Misskey.entities.Note;
	parentNote: Misskey.entities.Note | null;
	mock?: boolean;
	forceCapture?: boolean;
}): {
	$note: Reactive<ReactiveNoteData>;
	subscribe: () => void;
	prepareRefresh: () => (snapshot: Misskey.entities.Note) => void;
} {
	const { note, parentNote, mock } = props;

	const $note = reactive<ReactiveNoteData>({
		reactions: normalizeReactions(note.reactions),
		reactionCount: note.reactionCount,
		reactionEmojis: note.reactionEmojis,
		myReaction: note.myReaction && normalizeReaction(note.myReaction),
		pollChoices: note.poll?.choices ?? [],
	});

	noteEvents.on(`reacted:${note.id}`, onReacted);
	noteEvents.on(`unreacted:${note.id}`, onUnreacted);
	noteEvents.on(`pollVoted:${note.id}`, onPollVoted);

	// 操作がダブっていないかどうかを簡易的に記録するためのMap
	const reactionUserMap = new Map<Misskey.entities.User['id'], string | typeof noReaction>();
	let latestPollVotedKey: string | null = null;
	let activity = 0;

	// Take the ticket before notes/show. Live changes received while it was
	// in flight take precedence over a delayed snapshot.
	function prepareRefresh() {
		const ticket = ++activity;
		const reactions = $note.reactions;
		return (snapshot: Misskey.entities.Note) => {
			if (disposed || ticket !== activity || reactions !== $note.reactions ||
				snapshot.id !== note.id || snapshot.isHidden || snapshot.deletedAt) return;
			activity++;
			reactionUserMap.clear();
			latestPollVotedKey = null;
			$note.reactions = normalizeReactions(snapshot.reactions);
			$note.reactionCount = snapshot.reactionCount;
			$note.reactionEmojis = snapshot.reactionEmojis;
			$note.myReaction = snapshot.myReaction ? normalizeReaction(snapshot.myReaction) : null;
			$note.pollChoices = snapshot.poll?.choices ?? [];
		};
	}

	function onReacted(ctx: { userId: Misskey.entities.User['id']; reaction: string; emoji?: { name: string; url: string; } | null; }): void {
		const normalizedName = normalizeReaction(ctx.reaction);
		if ($i && ctx.userId === $i.id) {
			if ($note.myReaction === normalizedName) return;
			if ($note.myReaction) onUnreacted({ userId: ctx.userId, reaction: $note.myReaction });
		} else {
			const previous = reactionUserMap.get(ctx.userId);
			if (previous === normalizedName) return;
			// Another reader may switch emoji before removal of the previous one arrives.
			if (typeof previous === 'string') onUnreacted({ userId: ctx.userId, reaction: previous });
		}
		activity++;
		reactionUserMap.set(ctx.userId, normalizedName);
		const polling = pollingQueue.get(note.id);
		if (polling) delete polling.pendingPoll;

		if (ctx.emoji && !(ctx.emoji.name in $note.reactionEmojis)) {
			$note.reactionEmojis[ctx.emoji.name] = ctx.emoji.url;
		}

		const currentCount = $note.reactions[normalizedName] || 0;

		$note.reactions[normalizedName] = currentCount + 1;
		$note.reactionCount += 1;

		if ($i && (ctx.userId === $i.id)) {
			$note.myReaction = normalizedName;
		}
	}

	function onUnreacted(ctx: { userId: Misskey.entities.User['id']; reaction: string; emoji?: { name: string; url: string; } | null; }): void {
		const normalizedName = normalizeReaction(ctx.reaction);

		// 確実に一度リアクションされて取り消されている場合のみ処理をとめる（APIで初回読み込み→Streamでアップデート等の場合、reactionUserMapに情報がないため）
		const current = reactionUserMap.get(ctx.userId);
		// A late stream removal can arrive after the HTTP response installed a replacement.
		if ($i && ctx.userId === $i.id) {
			if ($note.myReaction !== normalizedName) return;
		} else if (current !== undefined && current !== normalizedName) {
			return;
		}
		activity++;
		reactionUserMap.set(ctx.userId, noReaction);
		const polling = pollingQueue.get(note.id);
		if (polling) delete polling.pendingPoll;

		const currentCount = $note.reactions[normalizedName] || 0;

		$note.reactions[normalizedName] = Math.max(0, currentCount - 1);
		if (currentCount > 0) $note.reactionCount = Math.max(0, $note.reactionCount - 1);
		if ($note.reactions[normalizedName] === 0) delete $note.reactions[normalizedName];

		if ($i && (ctx.userId === $i.id)) {
			$note.myReaction = null;
		}
	}

	function onPollVoted(ctx: { userId: Misskey.entities.User['id']; choice: number; }): void {
		const newPollVotedKey = `${ctx.userId}:${ctx.choice}`;
		if (newPollVotedKey === latestPollVotedKey) return;
		activity++;
		latestPollVotedKey = newPollVotedKey;

		const choices = [...$note.pollChoices];
		choices[ctx.choice] = {
			...choices[ctx.choice],
			votes: choices[ctx.choice].votes + 1,
			...($i && (ctx.userId === $i.id) ? {
				isVoted: true,
			} : {}),
		};

		$note.pollChoices = choices;
	}

	let unsubscribe: (() => void) | undefined;
	let disposed = false;

	function subscribe() {
		if (disposed || unsubscribe || mock || !$i) return;

		unsubscribe = store.s.realtimeMode || props.forceCapture || note.hasReplyVisibleContent
			? realtimeSubscribe({ note, $note })
			: pollingSubscribe({ note, $note });
	}

	// Older posts subscribe from a click, outside setup. Register their lifetime here.
	onUnmounted(() => {
		disposed = true;
		unsubscribe?.();
		noteEvents.off(`reacted:${note.id}`, onReacted);
		noteEvents.off(`unreacted:${note.id}`, onUnreacted);
		noteEvents.off(`pollVoted:${note.id}`, onPollVoted);
	});

	// Older cards wait for an explicit subscription. subscribe() is idempotent.
	if (Date.now() - new Date((parentNote ?? note).createdAt).getTime() <= 5 * 60 * 1000) subscribe();

	return { $note, subscribe, prepareRefresh };
}
