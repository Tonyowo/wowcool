/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import * as assert from 'assert';
import { describe, beforeAll, beforeEach, test, vi } from 'vitest';
import { UserToken, api, failedApiCall, post, signup } from '../utils.js';
import type * as misskey from 'misskey-js';

const waitForPushToTlOptions = { timeout: 3000, interval: 25 };

describe('API visibility', () => {
	describe('Note visibility', () => {
		//#region vars
		/** ヒロイン */
		let alice: misskey.entities.SignupResponse;
		/** フォロワー */
		let follower: misskey.entities.SignupResponse;
		/** 非フォロワー */
		let other: misskey.entities.SignupResponse;
		/** 非フォロワーでもリプライやメンションをされた人 */
		let target: misskey.entities.SignupResponse;
		/** specified mentionでmentionを飛ばされる人 */
		let target2: misskey.entities.SignupResponse;

		/** public-post */
		let pub: misskey.entities.Note;
		/** home-post */
		let home: misskey.entities.Note;
		/** followers-post */
		let fol: misskey.entities.Note;
		/** specified-post */
		let spe: misskey.entities.Note;

		/** public-reply to target's post */
		let pubR: misskey.entities.Note;
		/** home-reply to target's post */
		let homeR: misskey.entities.Note;
		/** followers-reply to target's post */
		let folR: misskey.entities.Note;
		/** specified-reply to target's post */
		let speR: misskey.entities.Note;

		/** public-mention to target */
		let pubM: misskey.entities.Note;
		/** home-mention to target */
		let homeM: misskey.entities.Note;
		/** followers-mention to target */
		let folM: misskey.entities.Note;
		/** specified-mention to target */
		let speM: misskey.entities.Note;

		/** reply target post */
		let tgt: misskey.entities.Note;
		//#endregion

		const show = async (noteId: misskey.entities.Note['id'], by?: UserToken) => {
			return await api('notes/show', {
				noteId,
			}, by);
		};

		// The guest home feed is public, but opening a note or its reactions requires sign-in.
		const requiresSignIn = (endpoint: 'notes/show' | 'notes/reactions', noteId: string) => failedApiCall({
			endpoint,
			parameters: { noteId },
			user: undefined,
		}, {
			status: 401,
			code: 'CREDENTIAL_REQUIRED',
			id: '1384574d-a912-4b81-8601-c7b1c4085df1',
		});

		beforeAll(async () => {
			//#region prepare
			// signup
			alice = await signup({ username: 'alice' });
			follower = await signup({ username: 'follower' });
			other = await signup({ username: 'other' });
			target = await signup({ username: 'target' });
			target2 = await signup({ username: 'target2' });

			// follow alice <= follower
			await api('following/create', { userId: alice.id }, follower);

			// normal posts
			pub = await post(alice, { text: 'x', visibility: 'public' });
			home = await post(alice, { text: 'x', visibility: 'home' });
			fol = await post(alice, { text: 'x', visibility: 'followers' });
			spe = await post(alice, { text: 'x', visibility: 'specified', visibleUserIds: [target.id] });

			// replies
			tgt = await post(target, { text: 'y', visibility: 'public' });
			pubR = await post(alice, { text: 'x', replyId: tgt.id, visibility: 'public' });
			homeR = await post(alice, { text: 'x', replyId: tgt.id, visibility: 'home' });
			folR = await post(alice, { text: 'x', replyId: tgt.id, visibility: 'followers' });
			speR = await post(alice, { text: 'x', replyId: tgt.id, visibility: 'specified' });

			// mentions
			pubM = await post(alice, { text: '@target x', replyId: tgt.id, visibility: 'public' });
			homeM = await post(alice, { text: '@target x', replyId: tgt.id, visibility: 'home' });
			folM = await post(alice, { text: '@target x', replyId: tgt.id, visibility: 'followers' });
			speM = await post(alice, { text: '@target2 x', replyId: tgt.id, visibility: 'specified' });
			//#endregion
		});

		test('hidden addressed posts omit derived text and the parent conversation', async () => {
			const note = await post(alice, {
				text: '@target #summer',
				visibility: 'specified',
				visibleUserIds: [target.id],
				replyId: tgt.id,
			});
			await api('notes/reactions/create', { noteId: note.id, reaction: '👍' }, target);
			const allowed = await show(note.id, target);
			assert.strictEqual(allowed.body.reactionCount, 1);
			assert.strictEqual(allowed.body.text, '@target #summer');
			assert.ok(allowed.body.tags?.includes('summer'));
			assert.ok(allowed.body.mentions?.includes(target.id));
			assert.strictEqual(allowed.body.reply?.id, tgt.id);
			const { body } = await show(note.id, other);
			assert.strictEqual(body.isHidden, true);
			assert.strictEqual(body.text, null);
			assert.deepStrictEqual(body.reactions, {});
			assert.strictEqual(body.reactionCount, 0);
			for (const key of ['replyId', 'reply', 'renote', 'mentions', 'tags', 'visibleUserIds', 'clippedCount', 'myReaction']) {
				assert.strictEqual(Object.hasOwn(body, key), false, key);
			}
		});

		//#region show post
		// public
		test('[show] public-postを自分が見れる', async () => {
			const res = await show(pub.id, alice);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] public-postをフォロワーが見れる', async () => {
			const res = await show(pub.id, follower);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] public-postを非フォロワーが見れる', async () => {
			const res = await show(pub.id, other);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] public-postはログインが必要', async () => {
			await requiresSignIn('notes/show', pub.id);
		});

		// home
		test('[show] home-postを自分が見れる', async () => {
			const res = await show(home.id, alice);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] home-postをフォロワーが見れる', async () => {
			const res = await show(home.id, follower);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] home-postを非フォロワーが見れる', async () => {
			const res = await show(home.id, other);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] home-postはログインが必要', async () => {
			await requiresSignIn('notes/show', home.id);
		});

		// followers
		test('[show] followers-postを自分が見れる', async () => {
			const res = await show(fol.id, alice);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] followers-postをフォロワーが見れる', async () => {
			const res = await show(fol.id, follower);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] followers-postを非フォロワーが見れない', async () => {
			const res = await show(fol.id, other);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] followers-postはログインが必要', async () => {
			await requiresSignIn('notes/show', fol.id);
		});

		// specified
		test('[show] specified-postを自分が見れる', async () => {
			const res = await show(spe.id, alice);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] specified-postを指定ユーザーが見れる', async () => {
			const res = await show(spe.id, target);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] specified-postをフォロワーが見れない', async () => {
			const res = await show(spe.id, follower);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] specified-postを非フォロワーが見れない', async () => {
			const res = await show(spe.id, other);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] specified-postはログインが必要', async () => {
			await requiresSignIn('notes/show', spe.id);
		});
		//#endregion

		//#region show reply
		// public
		test('[show] public-replyを自分が見れる', async () => {
			const res = await show(pubR.id, alice);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] public-replyをされた人が見れる', async () => {
			const res = await show(pubR.id, target);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] public-replyをフォロワーが見れる', async () => {
			const res = await show(pubR.id, follower);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] public-replyを非フォロワーが見れる', async () => {
			const res = await show(pubR.id, other);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] public-replyはログインが必要', async () => {
			await requiresSignIn('notes/show', pubR.id);
		});

		// home
		test('[show] home-replyを自分が見れる', async () => {
			const res = await show(homeR.id, alice);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] home-replyをされた人が見れる', async () => {
			const res = await show(homeR.id, target);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] home-replyをフォロワーが見れる', async () => {
			const res = await show(homeR.id, follower);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] home-replyを非フォロワーが見れる', async () => {
			const res = await show(homeR.id, other);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] home-replyはログインが必要', async () => {
			await requiresSignIn('notes/show', homeR.id);
		});

		// followers
		test('[show] followers-replyを自分が見れる', async () => {
			const res = await show(folR.id, alice);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] followers-replyを返信先でも非フォロワーには見えない', async () => {
			const res = await show(folR.id, target);
			assert.strictEqual(res.body.isHidden, true);
			assert.strictEqual(res.body.text, null);
		});

		test('[show] followers-replyをフォロワーが見れる', async () => {
			const res = await show(folR.id, follower);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] followers-replyを非フォロワーが見れない', async () => {
			const res = await show(folR.id, other);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] followers-replyはログインが必要', async () => {
			await requiresSignIn('notes/show', folR.id);
		});

		// specified
		test('[show] specified-replyを自分が見れる', async () => {
			const res = await show(speR.id, alice);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] specified-replyを指定ユーザーが見れる', async () => {
			const res = await show(speR.id, target);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] specified-replyをされた人が指定されてなくても見れる', async () => {
			const res = await show(speR.id, target);
			assert.strictEqual(res.body.text, 'x');
		});

		test('[show] specified-replyをフォロワーが見れない', async () => {
			const res = await show(speR.id, follower);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] specified-replyを非フォロワーが見れない', async () => {
			const res = await show(speR.id, other);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] specified-replyはログインが必要', async () => {
			await requiresSignIn('notes/show', speR.id);
		});
		//#endregion

		//#region show mention
		// public
		test('[show] public-mentionを自分が見れる', async () => {
			const res = await show(pubM.id, alice);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] public-mentionをされた人が見れる', async () => {
			const res = await show(pubM.id, target);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] public-mentionをフォロワーが見れる', async () => {
			const res = await show(pubM.id, follower);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] public-mentionを非フォロワーが見れる', async () => {
			const res = await show(pubM.id, other);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] public-mentionはログインが必要', async () => {
			await requiresSignIn('notes/show', pubM.id);
		});

		// home
		test('[show] home-mentionを自分が見れる', async () => {
			const res = await show(homeM.id, alice);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] home-mentionをされた人が見れる', async () => {
			const res = await show(homeM.id, target);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] home-mentionをフォロワーが見れる', async () => {
			const res = await show(homeM.id, follower);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] home-mentionを非フォロワーが見れる', async () => {
			const res = await show(homeM.id, other);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] home-mentionはログインが必要', async () => {
			await requiresSignIn('notes/show', homeM.id);
		});

		// followers
		test('[show] followers-mentionを自分が見れる', async () => {
			const res = await show(folM.id, alice);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] followers-mentionをメンションされても非フォロワーには見えない', async () => {
			const res = await show(folM.id, target);
			assert.strictEqual(res.body.isHidden, true);
			assert.strictEqual(res.body.text, null);
		});

		test('[show] followers-mentionをフォロワーが見れる', async () => {
			const res = await show(folM.id, follower);
			assert.strictEqual(res.body.text, '@target x');
		});

		test('[show] followers-mentionを非フォロワーが見れない', async () => {
			const res = await show(folM.id, other);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] followers-mentionはログインが必要', async () => {
			await requiresSignIn('notes/show', folM.id);
		});

		// specified
		test('[show] specified-mentionを自分が見れる', async () => {
			const res = await show(speM.id, alice);
			assert.strictEqual(res.body.text, '@target2 x');
		});

		test('[show] specified-mentionを指定ユーザーが見れる', async () => {
			const res = await show(speM.id, target);
			assert.strictEqual(res.body.text, '@target2 x');
		});

		test('[show] specified-mentionをされた人が指定されてなかったら見れない', async () => {
			const res = await show(speM.id, target2);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] specified-mentionをフォロワーが見れない', async () => {
			const res = await show(speM.id, follower);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] specified-mentionを非フォロワーが見れない', async () => {
			const res = await show(speM.id, other);
			assert.strictEqual(res.body.isHidden, true);
		});

		test('[show] specified-mentionはログインが必要', async () => {
			await requiresSignIn('notes/show', speM.id);
		});
		//#endregion

		//#region reactions
		describe('reactions', () => {
			/** notes/reactions の noSuchNote エラー id */
			const noSuchNote = '263fff3d-d0e1-4af4-bea7-8408059b451a';

			const reactions = async (noteId: misskey.entities.Note['id'], by?: UserToken) => {
				return await api('notes/reactions', { noteId }, by);
			};

			const cannotSeeReactions = async (noteId: misskey.entities.Note['id'], by?: UserToken) => {
				return await failedApiCall({
					endpoint: 'notes/reactions',
					parameters: { noteId },
					user: by,
				}, {
					status: 400,
					code: 'NO_SUCH_NOTE',
					id: noSuchNote,
				});
			};

			beforeAll(async () => {
				await api('notes/reactions/create', { noteId: pub.id, reaction: '👍' }, follower);
				await api('notes/reactions/create', { noteId: fol.id, reaction: '👍' }, follower);
				await api('notes/reactions/create', { noteId: spe.id, reaction: '👍' }, target);
				await api('notes/reactions/create', { noteId: folR.id, reaction: '👍' }, follower);
			});

			test('[reactions] public-postのリアクションはログインが必要', async () => {
				await requiresSignIn('notes/reactions', pub.id);
			});

			test('[reactions] followers-postのリアクションを自分が見れる', async () => {
				const res = await reactions(fol.id, alice);
				assert.strictEqual(res.status, 200);
				assert.strictEqual(res.body.length, 1);
			});

			test('[reactions] followers-postのリアクションをフォロワーが見れる', async () => {
				const res = await reactions(fol.id, follower);
				assert.strictEqual(res.status, 200);
				assert.strictEqual(res.body.length, 1);
			});

			test('[reactions] followers-postのリアクションを非フォロワーが見れない', async () => {
				await cannotSeeReactions(fol.id, other);
			});

			test('[reactions] followers-postのリアクションはログインが必要', async () => {
				await requiresSignIn('notes/reactions', fol.id);
			});

			test('[reactions] specified-postのリアクションを指定ユーザーが見れる', async () => {
				const res = await reactions(spe.id, target);
				assert.strictEqual(res.status, 200);
				assert.strictEqual(res.body.length, 1);
			});

			test('[reactions] specified-postのリアクションをフォロワーが見れない', async () => {
				await cannotSeeReactions(spe.id, follower);
			});

			test('[reactions] specified-postのリアクションはログインが必要', async () => {
				await requiresSignIn('notes/reactions', spe.id);
			});

			test('[reactions] followers-replyのリアクションを非フォロワー (リプライ先である) が見れない', async () => {
				await cannotSeeReactions(folR.id, target);
			});

			test('[reactions] followers-replyのリアクションを非フォロワー (リプライ先ではない) が見れない', async () => {
				await cannotSeeReactions(folR.id, other);
			});

			test('[reactions] 存在しないノートのリアクションは見れない', async () => {
				await cannotSeeReactions('foo', alice);
			});
		});
		//#endregion

		//#region HTL
		test('[HTL] public-post が 自分が見れる', async () => {
			await vi.waitFor(async () => {
				const res = await api('notes/timeline', { limit: 100 }, alice);
				assert.strictEqual(res.status, 200);
				const notes = res.body.filter(n => n.id === pub.id);
				assert.strictEqual(notes[0].text, 'x');
			}, waitForPushToTlOptions);
		});

		test('[HTL] public-post が 非フォロワーから見れない', async () => {
			const res = await api('notes/timeline', { limit: 100 }, other);
			assert.strictEqual(res.status, 200);
			const notes = res.body.filter(n => n.id === pub.id);
			assert.strictEqual(notes.length, 0);
		});

		test('[HTL] followers-post が フォロワーから見れる', async () => {
			await vi.waitFor(async () => {
				const res = await api('notes/timeline', { limit: 100 }, follower);
				assert.strictEqual(res.status, 200);
				const notes = res.body.filter(n => n.id === fol.id);
				assert.strictEqual(notes[0].text, 'x');
			}, waitForPushToTlOptions);
		});
		//#endregion

		//#region RTL
		test('[replies] followers-reply が フォロワーから見れる', async () => {
			const res = await api('notes/replies', { noteId: tgt.id, limit: 100 }, follower);
			assert.strictEqual(res.status, 200);
			const notes = res.body.filter(n => n.id === folR.id);
			assert.strictEqual(notes[0].text, 'x');
		});

		test('[replies] followers-reply が 非フォロワー (リプライ先ではない) から見れない', async () => {
			const res = await api('notes/replies', { noteId: tgt.id, limit: 100 }, other);
			assert.strictEqual(res.status, 200);
			const notes = res.body.filter(n => n.id === folR.id);
			assert.strictEqual(notes.length, 0);
		});

		test('[replies] followers-reply が 非フォロワー (リプライ先である) から見れない', async () => {
			const res = await api('notes/replies', { noteId: tgt.id, limit: 100 }, target);
			assert.strictEqual(res.status, 200);
			const notes = res.body.filter(n => n.id === folR.id);
			assert.strictEqual(notes.length, 0);
		});
		//#endregion

		//#region MTL
		test('[mentions] followers-reply が 非フォロワー (リプライ先である) から見れない', async () => {
			const res = await api('notes/mentions', { limit: 100 }, target);
			assert.strictEqual(res.status, 200);
			const notes = res.body.filter(n => n.id === folR.id);
			assert.strictEqual(notes.length, 0);
		});

		test('[mentions] followers-mention が 非フォロワー (メンション先である) から見れない', async () => {
			const res = await api('notes/mentions', { limit: 100 }, target);
			assert.strictEqual(res.status, 200);
			const notes = res.body.filter(n => n.id === folM.id);
			assert.strictEqual(notes.length, 0);
		});
		//#endregion
	});
});

