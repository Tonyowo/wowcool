/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { mockDeep } from 'vitest-mock-extended';
import Fastify from 'fastify';
import { parse } from 'node-html-parser';
import { htmlToPlainText } from '@/misc/html-to-plain-text.js';
import { ClientServerService } from '@/server/web/ClientServerService.js';
import { HtmlTemplateService } from '@/server/web/HtmlTemplateService.js';
import { defaultDescription } from '@/server/web/views/_.js';
import type { Config } from '@/config.js';
import type { MiMeta } from '@/models/_.js';
import type { ClientLoggerService } from '@/server/web/ClientLoggerService.js';

function createClient(html: string | null, rootDir?: string) {
	const meta = { description: html, name: 'Test', bannerUrl: null } as MiMeta;
	const htmlTemplateService = mockDeep<HtmlTemplateService>();
	const clientLoggerService = mockDeep<ClientLoggerService>();
	htmlTemplateService.getCommonData.mockResolvedValue({
		config: { url: 'https://example.test' } as Config,
		version: 'test', langs: [], instanceName: 'Test', instanceUrl: 'https://example.test',
		icon: null, appleTouchIcon: null, themeColor: null,
		serverErrorImageUrl: '', infoImageUrl: '', notFoundImageUrl: '',
		now: 0, federationEnabled: true, frontendViteFiles: null,
		frontendBootloaderJs: null, frontendBootloaderCss: null,
		frontendEmbedViteFiles: null, frontendEmbedBootloaderJs: null, frontendEmbedBootloaderCss: null,
	});
	const service = new ClientServerService(
		{ url: 'https://example.test', rootDir: rootDir ?? process.cwd(), frontendManifestExists: !!rootDir } as Config,
		meta,
		mockDeep(), mockDeep(), mockDeep(), mockDeep(), mockDeep(),
		mockDeep(), mockDeep(), mockDeep(), mockDeep(), mockDeep(),
		mockDeep(), mockDeep(), mockDeep(), mockDeep(), mockDeep(),
		mockDeep(), mockDeep(), mockDeep(), mockDeep(),
		htmlTemplateService,
		clientLoggerService,
	);
	const server = Fastify();
	server.register(service.createServer);
	return { server, htmlTemplateService, clientLoggerService };
}

describe('built client cache headers', () => {
	it('keeps mutable documents revalidatable and immutable representations distinct', async () => {
		const root = await mkdtemp(join(tmpdir(), 'client-cache-'));
		const out = join(root, 'built/_frontend_vite_');
		const { server } = createClient(null, root);
		try {
			const script = 'zh-CN/wc-123456789abcdef01234.js';
			const body = 'export default true;';
			for (const name of [script, 'scripts/abc-aB_12d-E.js', 'assets/wc-abcdefgh0123.webp', 'loader/boot.js', 'manifest.json', 'community/v1/rules.html', 'wowcool.png']) {
				await mkdir(join(out, name, '..'), { recursive: true });
				await writeFile(join(out, name), body);
				const res = await server.inject('/vite/' + name);
				expect(res.statusCode).toBe(200);
				expect(res.headers['cache-control']).toBe(name === 'wowcool.png' ? 'public, max-age=86400'
					: /\.(?:json|html)$|^loader/.test(name) ? 'public, no-cache' : 'public, max-age=31536000, immutable');
			}
			for (const [encoding, ext, content] of [['gzip', 'gz', gzipSync(body)], ['br', 'br', brotliCompressSync(body)]] as const) {
				await writeFile(join(out, script + '.' + ext), content);
				const url = '/vite/' + script;
				const headers = { 'accept-encoding': encoding };
				const res = await server.inject({ url, headers });
				expect(res.rawPayload).toEqual(content);
				expect(res.headers['content-encoding']).toBe(encoding);
				expect(res.headers.vary).toMatch(/accept-encoding/i);
				expect(res.headers['cache-control']).toContain('immutable');
				const cached = await server.inject({ url, headers: { ...headers, 'if-none-match': String(res.headers.etag) } });
				expect(cached.statusCode).toBe(304);
				expect(cached.headers['cache-control']).toContain('immutable');
			}
			const missing = await server.inject('/vite/assets/wc-missing00000.css');
			expect(missing.statusCode).toBe(404);
			expect(missing.headers['cache-control'] ?? '').not.toContain('immutable');
		} finally {
			await server.close();
			await rm(root, { recursive: true, force: true });
		}
	});
});

describe('HTML descriptions as plain text', () => {
	it.each([
		['Misskey server', 'Misskey server'],
		['紹介<br>説明<BR />補足<br class="break">最後', '紹介 説明 補足 最後'],
		['<p>紹介</p><p>説明</p><div>補足</div>', '紹介 説明 補足'],
		['<ul><li>項目1</li><li>項目2</li></ul>', '項目1 項目2'],
		['<strong>紹介</strong><span style="color:red">文</span>', '紹介文'],
		['<a href="https://example.test/">リンク</a>', 'リンク'],
		['A &amp; B &quot;C&quot; &#39;D&#39; &#x1F680;&nbsp;E', 'A & B "C" \'D\' 🚀 E'],
		['紹介&lt;br&gt;説明&lt;BR /&gt;補足', '紹介 説明 補足'],
		['文字としての &lt;b&gt;紹介&lt;/b&gt;', '文字としての <b>紹介</b>'],
		['&amp;lt;br&amp;gt;', '&lt;br&gt;'],
		['<span title="1 > 0">紹介</span><br data-label="a > b">説明', '紹介 説明'],
		['<h2>紹介</h2><blockquote>説明</blockquote>', '紹介 説明'],
		['<section>one</section><section>two</section>', 'one two'],
		['<table><tr><td>紹介</td><td>説明</td></tr></table>', '紹介 説明'],
		['<table><tr><th>見出し</th><th>補足</th></tr><tr><td>紹介</td><td>説明</td></tr></table>', '見出し 補足 紹介 説明'],
		['紹介<option>hidden</option>文', '紹介文'],
		['紹介<xmp><b>hidden</b></xmp>文', '紹介文'],
		['\n  紹介\t\n説明  ', '紹介 説明'],
		['紹介<!-- comment --><script>secret</script><style>hidden</style><template>hidden</template>文', '紹介文'],
		['<div>紹介<br>説明', '紹介 説明'],
		['1 < 2 > 0', '1 < 2 > 0'],
		['<div><br></div>', ''],
		['', ''],
	])('converts %s into %s', (html, expected) => {
		expect(htmlToPlainText(html)).toBe(expected);
	});

	it.each([
		['紹介<br><span>説明 &amp; 補足</span>', '紹介 説明 & 補足'],
		['<section>one</section><section>two</section>', 'one two'],
		['紹介&lt;br&gt;説明&lt;BR /&gt;補足', '紹介 説明 補足'],
		['<div><br></div>', defaultDescription],
		[null, undefined],
	])('renders instance metadata through ClientServerService for %s', async (html, expected) => {
		const { server, clientLoggerService } = createClient(html);
		try {
			const response = await server.inject({ method: 'GET', url: '/' });
			expect(response.statusCode, JSON.stringify(clientLoggerService.logger.error.mock.calls)).toBe(200);
			const document = parse(response.body);
			expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(expected);
			expect(document.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(expected ?? defaultDescription);
			expect(response.body).not.toContain('&lt;span');
			expect(response.body).not.toContain('&lt;br');
		} finally {
			await server.close();
		}
	});
});

it('serves a self-contained recovery page when the client cannot load', async () => {
	const { server, htmlTemplateService } = createClient(null);
	htmlTemplateService.errorPageCss = '.wc-failure { color: blue; }';
	htmlTemplateService.errorPageJs = 'document.title = "Retry";';
	htmlTemplateService.getCommonData.mockRejectedValue(new Error('metadata unavailable'));
	try {
		const response = await server.inject({ method: 'GET', url: '/' });
		expect(response.statusCode).toBe(500);
		expect(response.headers['cache-control']).toBe('no-store');
		expect(response.headers['x-misskey-error-page']).toBe('1');
		const document = parse(response.body);
		expect(document.querySelector('style')?.text).toContain(htmlTemplateService.errorPageCss);
		expect(document.querySelector('script')?.text).toContain(htmlTemplateService.errorPageJs);
		expect(document.querySelector('script[src], link[rel="stylesheet"]')).toBeNull();
	} finally {
		await server.close();
	}
});
