/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { Inject, Injectable } from '@nestjs/common';
import { ArrayContains, IsNull } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { ChatService } from '@/core/ChatService.js';
import { IdService } from '@/core/IdService.js';
import { InternalStorageService } from '@/core/InternalStorageService.js';
import { FileInfoService } from '@/core/FileInfoService.js';
import { S3Service } from '@/core/S3Service.js';
import { NoteEntityService } from '@/core/entities/NoteEntityService.js';
import { contentDisposition } from '@/misc/content-disposition.js';
import { publicFileName } from '@/misc/media-privacy.js';
import { shouldHideNoteByTime } from '@/misc/should-hide-note-by-time.js';
import { isNativeUserToken } from '@/misc/token.js';
import type { Config } from '@/config.js';
import type { BlockingsRepository, ChatMessagesRepository, DriveFilesRepository, GalleryPostsRepository, MiChatMessage, MiDriveFile, MiMeta, MiNote, NotesRepository, UsersRepository } from '@/models/_.js';
import { getSafeContentType } from './FileServerUtils.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';

const ttl = 600;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
type Attachment = { kind: string; parent: string; fileId: string; variant: string };

export function parseAttachmentRange(header: string, size: number) {
	const match = /^bytes=(\d*)-(\d*)$/.exec(header);
	if (!match || (!match[1] && !match[2])) return null;
	const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
	const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
	return start <= end && Number.isSafeInteger(start) && Number.isSafeInteger(end) ? { start, end } : null;
}

function protect(reply: FastifyReply) {
	reply.headers({
		'Cache-Control': 'private, no-store, max-age=0',
		'CDN-Cache-Control': 'no-store',
		'Cloudflare-CDN-Cache-Control': 'no-store',
		'Vary': 'Cookie, Authorization',
		'X-Content-Type-Options': 'nosniff',
		'Cross-Origin-Resource-Policy': 'same-origin',
		'Referrer-Policy': 'no-referrer',
	});
}

function unavailable(request: FastifyRequest, reply: FastifyReply) {
	protect(reply);
	reply.code(404);
	if (request.headers['sec-fetch-dest'] === 'document' || request.headers.accept?.includes('text/html')) {
		return reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>暂时无法查看附件 · 哇酷 wowcool</title>
<style>body{margin:0;display:grid;min-height:100vh;place-items:center;background:#f4f7fa;color:#253849;font:15px/1.7 system-ui}main{background:white;padding:24px;border-radius:16px;margin:16px;max-width:26rem}h1{font-size:19px;margin:0}p{margin:8px 0 16px}a{color:#076ca8;text-decoration:none}@media(prefers-color-scheme:dark){body{background:#151e25;color:#dce6ee}main{background:#1e2c37}a{color:#72ceff}}</style><main><h1>暂时无法查看附件</h1><p>请确认已登录有权限的账号。帖子或消息已删除、可见范围发生变化时，附件也可能无法打开。</p><a href="/">返回哇酷</a></main></html>`);
	}
	return reply.send();
}

@Injectable()
export class AttachmentAccessService {
	constructor(
		@Inject(DI.config) private config: Config,
		@Inject(DI.meta) private meta: MiMeta,
		@Inject(DI.redis) private redis: Redis,
		@Inject(DI.usersRepository) private users: UsersRepository,
		@Inject(DI.driveFilesRepository) private files: DriveFilesRepository,
		@Inject(DI.galleryPostsRepository) private gallery: GalleryPostsRepository,
		@Inject(DI.notesRepository) private notes: NotesRepository,
		@Inject(DI.chatMessagesRepository) private messages: ChatMessagesRepository,
		@Inject(DI.blockingsRepository) private blocks: BlockingsRepository,
		private noteService: NoteEntityService,
		private chat: ChatService,
		private ids: IdService,
		private storage: InternalStorageService,
		private info: FileInfoService,
		private s3: S3Service,
	) {}

	private readonly revalidate = new WeakSet<FastifyReply>();

	private get cookie() {
		return this.config.url.startsWith('https:') ? '__Host-wc-media' : 'wc-media';
	}

	private sessionToken(request: FastifyRequest) {
		const token = request.headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith(this.cookie + '='))?.slice(this.cookie.length + 1);
		return token && /^[0-9a-f]{64}$/.test(token) ? token : null;
	}

	private sessionKey(request: FastifyRequest) {
		const token = this.sessionToken(request);
		return token && 'media-session:' + digest(token);
	}

	private async bearer(request: FastifyRequest) {
		const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
		if (!token || !isNativeUserToken(token)) return null;
		return this.users.findOne({ where: { token, host: IsNull(), isSuspended: false, isDeleted: false }, select: { id: true, token: true } });
	}

	private async viewer(request: FastifyRequest) {
		if (request.headers.authorization) return (await this.bearer(request))?.id ?? null;
		const key = this.sessionKey(request);
		const session = key && await this.redis.get(key);
		if (!session) return null;
		const [id, rev] = session.split(':');
		const user = await this.users.findOne({ where: { id, host: IsNull(), isSuspended: false, isDeleted: false }, select: { token: true } });
		return user?.token && digest(user.token) === rev ? id : null;
	}

	private async session(request: FastifyRequest, reply: FastifyReply) {
		protect(reply);
		if (request.headers.origin !== this.config.url) return reply.code(403).send();
		const key = this.sessionKey(request);
		const attrs = '; HttpOnly; Path=/; SameSite=Strict' + (this.config.url.startsWith('https:') ? '; Secure' : '');
		if (request.headers['x-media-logout'] === '1') {
			if (key) await this.redis.del(key);
			return reply.header('Set-Cookie', this.cookie + '=; Max-Age=0' + attrs).code(204).send();
		}
		const user = await this.bearer(request);
		if (!user?.token) return reply.code(401).send();
		const value = user.id + ':' + digest(user.token);
		if (key && (await this.redis.get(key)) === value && await this.redis.expire(key, ttl)) {
			const current = this.cookie + '=' + this.sessionToken(request);
			return reply.header('Set-Cookie', current + '; Max-Age=' + ttl + attrs).code(204).send();
		}
		const token = randomBytes(32).toString('hex');
		await this.redis.set('media-session:' + digest(token), value, 'EX', ttl);
		if (key) await this.redis.del(key);
		return reply.header('Set-Cookie', this.cookie + '=' + token + '; Max-Age=' + ttl + attrs).code(204).send();
	}

	private async blocked(a: string, b: string) {
		return a !== b && this.blocks.existsBy([{ blockerId: a, blockeeId: b }, { blockerId: b, blockeeId: a }]);
	}

	private async canReadNote(note: MiNote, viewer: string | null) {
		if (!note.user || note.user.isDeleted || note.user.isSuspended) return false;
		if (viewer === note.userId) return true;
		if (!viewer && (note.user.requireSigninToViewContents || this.meta.ugcVisibilityForVisitor === 'none')) return false;
		const created = this.ids.parse(note.id).date;
		if (shouldHideNoteByTime(note.user.makeNotesHiddenBefore, created)) return false;
		if (viewer && (await this.blocked(viewer, note.userId) ||
			(note.audienceOwnerId && note.audienceOwnerId !== note.userId && await this.blocked(viewer, note.audienceOwnerId)))) return false;
		if ((note.visibility === 'public' || note.visibility === 'home') && shouldHideNoteByTime(note.user.makeNotesFollowersOnlyBefore, created)) {
			note.visibility = 'followers';
		}
		return this.noteService.isVisibleForMe(note, viewer);
	}

	private async canReadMessage(message: MiChatMessage, viewer: string) {
		if (viewer !== message.fromUserId && !await this.users.existsBy({ id: message.fromUserId, isSuspended: false, isDeleted: false })) return false;
		if (!(await this.chat.getChatAvailability(viewer)).read || await this.blocked(message.fromUserId, viewer)) return false;
		if (message.toRoomId) {
			const room = await this.chat.findRoomById(message.toRoomId);
			return room != null && await this.chat.hasPermissionToViewRoomTimeline(viewer, room);
		}
		return message.toUserId === viewer || message.fromUserId === viewer;
	}

	private async scoped(request: FastifyRequest<{ Params: Attachment }>, reply: FastifyReply) {
		protect(reply);
		const { kind, parent, fileId, variant } = request.params;
		const viewer = await this.viewer(request);
		if (!viewer || !['thumb', 'view'].includes(variant)) return unavailable(request, reply);
		const file = await this.files.findOneBy({ id: fileId, userHost: IsNull(), isLink: false });
		if (!file?.userId) return unavailable(request, reply);
		if (kind === 'note') {
			const note = await this.notes.findOne({ where: { id: parent, userId: file.userId }, relations: { user: true } });
			if (!note?.fileIds.includes(fileId) || !await this.canReadNote(note, viewer)) return unavailable(request, reply);
		} else if (kind === 'chat') {
			const message = await this.messages.findOneBy({ id: parent, fileId, fromUserId: file.userId });
			if (!message || !await this.canReadMessage(message, viewer)) return unavailable(request, reply);
		} else {
			return unavailable(request, reply);
		}
		const view = file.webpublicUrl ? file.webpublicAccessKey : file.accessKey;
		return this.send(file, variant === 'thumb' && file.thumbnailUrl ? file.thumbnailAccessKey : view, request, reply);
	}

	// A legacy URL names a file, not a parent. A live public reference must
	// keep working, but a deleted or restricted reference grants nothing.
	public async legacy(key: string, request: FastifyRequest, reply: FastifyReply, edge = false): Promise<boolean> {
		if (edge) protect(reply);
		const file = await this.files.findOneBy([{ accessKey: key }, { thumbnailAccessKey: key }, { webpublicAccessKey: key }]);
		if (!file) {
			if (edge) await unavailable(request, reply);
			return edge;
		}
		let open = !file.guardAttachment || file.userHost != null;
		const notes = open ? [] : await this.notes.find({ where: { fileIds: ArrayContains([file.id]), userHost: IsNull() }, relations: { user: true } });
		if (!open && file.userId) {
			for (const note of notes) {
				if (note.userId === file.userId && await this.canReadNote(note, null)) {
					open = true;
					break;
				}
			}
			if (!open) open = await this.users.existsBy([{ avatarId: file.id }, { bannerId: file.id }]) ||
				await this.gallery.existsBy({ userId: file.userId, fileIds: ArrayContains([file.id]) });
		}
		if (open && !edge) {
			if (file.userHost == null && !file.isLink) {
				this.revalidate.add(reply);
			}
			return false;
		}
		protect(reply);
		if (edge && request.headers['x-media-check'] === '1') {
			await reply.code(open ? 204 : 403).send();
			return true;
		}
		const viewer = open ? null : await this.viewer(request);
		let allowed = open || (viewer != null && viewer === file.userId);
		if (!allowed && viewer && file.userId) {
			for (const note of notes) {
				if (note.userId === file.userId && await this.canReadNote(note, viewer)) {
					allowed = true;
					break;
				}
			}
			if (!allowed) {
				const messages = await this.messages.findBy({ fileId: file.id, fromUserId: file.userId });
				for (const message of messages) {
					if (await this.canReadMessage(message, viewer)) {
						allowed = true;
						break;
					}
				}
			}
		}
		if (!allowed || file.isLink) await unavailable(request, reply);
		else await this.send(file, key, request, reply);
		return true;
	}

	private async send(file: MiDriveFile, key: string | null, request: FastifyRequest, reply: FastifyReply) {
		if (!key) return unavailable(request, reply);
		const thumb = key === file.thumbnailAccessKey;
		let mime = key === file.webpublicAccessKey ? file.webpublicType ?? file.type : file.type;
		const head = request.method === 'HEAD';
		const range = request.headers.range;
		reply.header('Accept-Ranges', 'bytes');
		reply.header('Content-Disposition', contentDisposition('inline', publicFileName(file)));
		try {
			if (file.storedInternal) {
				if (!/^[a-zA-Z0-9._-]+$/.test(key) || key === '.' || key === '..') return unavailable(request, reply);
				const path = this.storage.resolvePath(key);
				const { size } = await fs.promises.stat(path);
				if (thumb) mime = (await this.info.detectType(path)).mime;
				const slice = range ? parseAttachmentRange(range, size) : null;
				if (range && !slice) return reply.header('Content-Range', 'bytes */' + size).code(416).send();
				if (slice) reply.code(206).header('Content-Range', 'bytes ' + slice.start + '-' + slice.end + '/' + size);
				reply.type(getSafeContentType(mime)).header('Content-Length', slice ? slice.end - slice.start + 1 : size);
				return reply.send(head ? undefined : fs.createReadStream(path, slice ?? undefined));
			}
			if (!this.meta.objectStorageBucket || (this.meta.objectStorageBaseUrl && file.url !== this.meta.objectStorageBaseUrl + '/' + file.accessKey)) return unavailable(request, reply);
			if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return reply.code(416).send();
			const client = this.s3.getS3Client(this.meta);
			const params = { Bucket: this.meta.objectStorageBucket, Key: key, Range: range };
			const result = head ? await client.send(new HeadObjectCommand(params)) : await client.send(new GetObjectCommand(params));
			if (result.ContentRange) reply.code(206).header('Content-Range', result.ContentRange);
			if (result.ContentLength != null) reply.header('Content-Length', result.ContentLength);
			reply.type(getSafeContentType(thumb ? result.ContentType ?? 'application/octet-stream' : mime));
			return reply.send('Body' in result ? result.Body : undefined);
		} catch (err) {
			if (err instanceof Error && err.name === 'InvalidRange') return reply.code(416).send();
			return unavailable(request, reply);
		}
	}

	public register(server: FastifyInstance) {
		// The standard file handlers otherwise mark the upload preview immutable for a year.
		server.addHook('onSend', async (_request, reply, payload) => {
			if (this.revalidate.has(reply)) reply.header('Cache-Control', 'private, no-cache, must-revalidate');
			return payload;
		});
		server.post('/media/session', async (request, reply) => this.session(request, reply));
		server.get<{ Params: Attachment }>('/media/attachment/:kind/:parent/:fileId/:variant', async (request, reply) => this.scoped(request, reply));
		server.get<{ Querystring: { key?: string } }>('/media/legacy', async (request, reply) => {
			const key = request.query.key;
			if (typeof key !== 'string' || !key || key.length > 256) return unavailable(request, reply);
			await this.legacy(key, request, reply, true);
			return reply;
		});
	}
}
