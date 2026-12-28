/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { WorkSyncService } from '@/core/WorkSyncService.js';

export const meta = {
	tags: ['works'], requireCredential: true, secure: true, prohibitMoved: true,
	limit: { duration: 3600000, max: 5 },
	res: { type: 'object', optional: false, nullable: false, properties: {
		status: { type: 'string', enum: ['queued', 'invalid', 'unavailable'], optional: false, nullable: false },
	} },
} as const;

export const paramDef = {
	type: 'object', properties: {
		title: { type: 'string', minLength: 2, maxLength: 64 },
		category: { type: 'string', enum: ['film', 'tv', ''] },
	}, required: ['title', 'category'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(service: WorkSyncService) {
		super(meta, paramDef, async ps => ({ status: await service.requestArchive(ps.title, ps.category) }));
	}
}
