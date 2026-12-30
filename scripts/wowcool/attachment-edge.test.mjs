/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { attachmentEdge } from './attachment-edge.mjs';

const request = new Request('https://cdn.wowcool.moe/old.jpg?v=1', { headers: { Cookie: 'private', Range: 'bytes=0-5', Authorization: 'private' } });

test('cache is consulted only while the file is public, including after a public cache hit', async () => {
	let status = 204;
	let reads = 0;
	const upstream = async (url, init) => {
		if (url === 'https://wowcool.moe/media/legacy?key=old.jpg') {
			assert.equal(init.method, 'HEAD');
			assert.equal(init.cache, 'no-store');
			assert.deepEqual(init.headers, { 'X-Media-Check': '1' });
			return new Response(null, { status });
		}
		assert.equal(url, 'https://cdn.wowcool.moe/old.jpg');
		assert.equal(init.headers.get('Range'), 'bytes=0-5');
		assert.ok(!init.headers.has('Cookie') && !init.headers.has('Authorization'));
		reads++;
		return new Response('cached', { status: 206, headers: { 'Cache-Control': 'immutable' } });
	};
	const hit = await attachmentEdge(request, upstream);
	assert.equal(hit.status, 206);
	assert.equal(await hit.text(), 'cached');
	assert.match(hit.headers.get('cache-control'), /must-revalidate/);
	for (const [code, expected] of [[403, 307], [404, 404], [500, 503], [302, 503], [200, 503]]) {
		status = code;
		const response = await attachmentEdge(request, upstream);
		assert.equal(response.status, expected);
		assert.match(response.headers.get('cache-control'), /no-store/);
		assert.equal(response.body, null);
		if (code === 403) assert.equal(response.headers.get('location'), 'https://wowcool.moe/media/legacy?key=old.jpg');
	}
	assert.equal(reads, 1);
});

test('origin outage and ambiguous keys fail closed', async () => {
	const down = () => { throw new Error('offline'); };
	assert.equal((await attachmentEdge(request, down)).status, 503);
	assert.equal((await attachmentEdge(new Request('https://cdn.wowcool.moe/a%2Fb'), down)).status, 404);
	assert.equal((await attachmentEdge(new Request(request.url, { method: 'PUT' }), down)).status, 405);
});

test('only the five legacy site documents bypass attachment checks', async () => {
	const calls = [];
	const upstream = async (url, init) => {
		calls.push(url);
		assert.equal(new Headers(init.headers).has('Cookie'), false);
		return url.startsWith('https://cdn.wowcool.moe/') ? new Response('document') : new Response(null, { status: 404 });
	};
	for (const name of ['404', 'error', 'no-content', 'privacy', 'terms']) {
		const url = 'https://cdn.wowcool.moe/pages/' + name + '.html';
		const result = await attachmentEdge(new Request(url + '?v=1', { headers: request.headers }), upstream);
		assert.equal(await result.text(), 'document');
		assert.equal(calls.pop(), url);
		assert.equal(calls.length, 0);
	}
	const denied = await attachmentEdge(new Request('https://cdn.wowcool.moe/pages/other.html'), upstream);
	assert.equal(denied.status, 404);
	assert.deepEqual(calls, ['https://wowcool.moe/media/legacy?key=pages%2Fother.html']);
});
