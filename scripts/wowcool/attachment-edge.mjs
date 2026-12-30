/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Worker route on the existing R2 custom domain. Only a fresh, explicit
// public decision can read the CDN cache. Never forward viewer credentials.
const origin = 'https://wowcool.moe';
// Static error and policy documents share the bucket with historic uploads.
const documents = new Set(['pages/404.html', 'pages/error.html', 'pages/no-content.html', 'pages/privacy.html', 'pages/terms.html']);
const noStore = {
	'Cache-Control': 'private, no-store',
	'CDN-Cache-Control': 'no-store',
	'Cloudflare-CDN-Cache-Control': 'no-store',
	'Referrer-Policy': 'no-referrer',
};

export async function attachmentEdge(request, upstream = fetch) {
	const deny = status => new Response(null, { status, headers: noStore });
	if (!['GET', 'HEAD'].includes(request.method)) return deny(405);
	const url = new URL(request.url);
	const key = url.pathname.slice(1);
	if (!key || key.length > 256 || key.split('/').some(part => !/^[a-zA-Z0-9_.-]+$/.test(part) || part === '.' || part === '..')) return deny(404);
	const check = new URL('/media/legacy', origin);
	check.searchParams.set('key', key);
	try {
		if (!documents.has(key)) {
			const decision = await upstream(check.href, {
				method: 'HEAD', redirect: 'manual', cache: 'no-store',
				headers: { 'X-Media-Check': '1' },
			});
			if (decision.status === 403) {
				return new Response(null, { status: 307, headers: { ...noStore, Location: check.href } });
			}
			if (decision.status !== 204) return deny(decision.status === 404 ? 404 : 503);
		}
		url.search = '';
		const headers = new Headers();
		for (const name of ['Range', 'If-Range', 'If-None-Match', 'If-Modified-Since', 'Origin']) {
			if (request.headers.has(name)) headers.set(name, request.headers.get(name));
		}
		const hit = await upstream(url.href, { method: request.method, headers, redirect: 'manual' });
		if (hit.status >= 300 && hit.status < 400 && hit.status !== 304) return deny(503);
		const out = new Response(hit.body, hit);
		out.headers.set('Cache-Control', 'private, no-cache, must-revalidate');
		out.headers.delete('CDN-Cache-Control');
		out.headers.delete('Cloudflare-CDN-Cache-Control');
		return out;
	} catch {
		return deny(503);
	}
}

export default { fetch: request => attachmentEdge(request) };
