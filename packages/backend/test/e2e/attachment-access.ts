/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test } from 'vitest';
import { api, origin, post, relativeFetch, signup, uploadFile } from '../utils.js';

const read = (url: string, cookie = '', range?: string) => relativeFetch(new URL(url).pathname, {
	headers: { cookie, ...(range ? { range } : {}) },
});

async function session(token: string) {
	const login = await relativeFetch('/media/session', { method: 'POST', headers: { origin, Authorization: 'Bearer ' + token } });
	expect(login.status).toBe(204);
	const ticket = login.headers.get('set-cookie')!;
	expect(ticket).toMatch(/Max-Age=600; HttpOnly; Path=\/; SameSite=Strict/);
	expect(ticket).not.toContain(token);
	return ticket.split(';')[0];
}

test('restricted media keeps the current audience even for old bookmarks, proxy, ranges and deleted parents', async () => {
	const author = await signup();
	const friend = await signup();
	const other = await signup();
	const viewer = await session(friend.token);
	const stranger = await session(other.token);
	const file = (await uploadFile(author, { force: true, postMedia: true })).body!;
	const note = await post(author, { fileIds: [file.id], visibility: 'followers', localOnly: true });
	const attachment = note.files![0];
	expect(attachment.url).toContain('/media/attachment/note/' + note.id);
	const paths = [file.url, file.thumbnailUrl!, attachment.url, attachment.thumbnailUrl!,
		origin + '/proxy/image.webp?url=' + encodeURIComponent(file.url)];
	const fetchUrl = (url: string, cookie: string) => relativeFetch(url.slice(origin.length), { headers: { cookie } });
	await api('following/create', { userId: author.id }, friend);
	for (const url of paths) {
		const response = await fetchUrl(url, viewer);
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toContain('no-store');
		expect(response.headers.get('cdn-cache-control')).toBe('no-store');
		expect((await fetchUrl(url, stranger)).status).toBe(404);
		expect((await fetchUrl(url, '')).status).toBe(404);
	}
	const partial = await read(attachment.url, viewer, 'bytes=0-5');
	expect(partial.status).toBe(206);
	expect((await partial.arrayBuffer()).byteLength).toBe(6);
	expect((await read(attachment.url, viewer, 'bytes=999999999-')).status).toBe(416);
	await api('following/delete', { userId: author.id }, friend);
	for (const url of paths) expect((await fetchUrl(url, viewer)).status).toBe(404);
	const publicPost = await post(author, { fileIds: [file.id], visibility: 'public', localOnly: true });
	expect((await read(file.url)).status).toBe(200);
	expect((await read(attachment.url, viewer)).status).toBe(404);
	await api('notes/delete', { noteId: publicPost.id }, author);
	await api('notes/delete', { noteId: note.id }, author);
	expect((await read(file.url)).status).toBe(404);
	expect((await read(file.url, await session(author.token))).status).toBe(200);
});

test('only current participants can open message attachments, and logout invalidates copied cookies', async () => {
	const author = await signup();
	const recipient = await signup();
	const other = await signup();
	await api('i/update', { chatScope: 'everyone' }, recipient);
	const file = (await uploadFile(author, { force: true })).body!;
	const sent = await api('chat/messages/create-to-user', { toUserId: recipient.id, fileId: file.id }, author);
	const url = sent.body.file!.url;
	const cookie = await session(recipient.token);
	expect((await read(url, cookie)).status).toBe(200);
	expect((await read(file.url, cookie)).status).toBe(200);
	expect((await read(url, await session(other.token))).status).toBe(404);
	expect((await read(file.url)).status).toBe(404);
	expect((await relativeFetch('/media/session', { method: 'POST', headers: { origin: 'https://example.org', cookie, 'X-Media-Logout': '1' } })).status).toBe(403);
	await relativeFetch('/media/session', { method: 'POST', headers: { origin, cookie, 'X-Media-Logout': '1' } });
	expect((await read(url, cookie)).status).toBe(404);
	await api('chat/messages/delete', { messageId: sent.body.id }, author);
	expect((await read(file.url, await session(recipient.token))).status).toBe(404);
});

test('a room removal immediately revokes the existing URL and thumbnail without invalidating other group members', async () => {
	const owner = await signup();
	const member = await signup();
	const roomId = (await api('chat/rooms/create', { name: '周末摄影' }, owner)).body.id;
	await api('chat/rooms/invitations/create', { roomId, userId: member.id }, owner);
	await api('chat/rooms/join', { roomId }, member);
	const file = (await uploadFile(owner, { force: true, postMedia: true })).body!;
	const viewer = await session(member.token);
	const sender = await session(owner.token);
	expect((await read(file.url)).status).toBe(404);
	expect((await read(file.url, sender)).status).toBe(200);
	const sent = await api('chat/messages/create-to-room', { toRoomId: roomId, fileId: file.id }, owner);
	const paths = [file.url, file.thumbnailUrl!, sent.body.file!.url, sent.body.file!.thumbnailUrl!];
	for (const url of paths) expect((await read(url, viewer)).status).toBe(200);
	await api('chat/rooms/members/kick', { roomId, userId: member.id }, owner);
	for (const url of paths) {
		expect((await read(url, viewer)).status).toBe(404);
		expect((await read(url, sender)).status).toBe(200);
	}
});

test('a specified recipient cannot transfer access, even when the same file is shared with another audience', async () => {
	const author = await signup();
	const recipient = await signup();
	const third = await signup();
	const file = (await uploadFile(author, { force: true })).body!;
	const note = await post(author, { fileIds: [file.id], visibility: 'specified', visibleUserIds: [recipient.id], localOnly: true });
	const mine = await post(author, { fileIds: [file.id], privateAudience: 'self', localOnly: true });
	const cookie = await session(recipient.token);
	const url = note.files![0].url;
	expect((await read(url, cookie)).status).toBe(200);
	expect((await read(mine.files![0].url, cookie)).status).toBe(404);
	expect((await read(url, await session(third.token))).status).toBe(404);
	const key = new URL(file.url).pathname.split('/').pop()!;
	const decision = () => relativeFetch('/media/legacy?key=' + key, { method: 'HEAD', headers: { 'X-Media-Check': '1' } });
	expect((await decision()).status).toBe(403);
	await api('blocking/create', { userId: recipient.id }, author);
	expect((await read(url, cookie)).status).toBe(404);
	expect((await read(file.url, cookie)).status).toBe(404);
	const open = await post(author, { fileIds: [file.id], visibility: 'home', localOnly: true });
	expect((await decision()).status).toBe(204);
	await api('notes/delete', { noteId: open.id }, author);
	expect((await decision()).status).toBe(403);
});
