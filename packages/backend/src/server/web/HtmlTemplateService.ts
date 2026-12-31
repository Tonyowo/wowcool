/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { resolve } from 'node:path';
import { promises as fsp } from 'node:fs';
import sharp from 'sharp';
import { recoveryLocales } from 'i18n/community';
import { languages } from 'i18n/const';
import { Injectable, Inject } from '@nestjs/common';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { htmlSafeJsonStringify } from '@/misc/json-stringify-html-safe.js';
import { MetaEntityService } from '@/core/entities/MetaEntityService.js';
import type { FastifyReply } from 'fastify';
import type { Manifest } from 'vite';
import type { Config } from '@/config.js';
import type { MiMeta } from '@/models/Meta.js';
import type { CommonData, ViteFiles } from './views/_.js';

@Injectable()
export class HtmlTemplateService {
	private frontendAssetsReady?: Promise<void>;
	private readonly frontendViteBuilt: string;
	private readonly frontendEmbedViteBuilt: string;
	public frontendViteFiles: ViteFiles | null = null;
	public frontendBootloaderJs: string | null = null;
	public errorPageCss = '';
	public errorPageJs = '';
	private splashIcon = '/vite/wowcool.png';
	public frontendBootloaderCss: string | null = null;
	public frontendEmbedViteFiles: ViteFiles | null = null;
	public frontendEmbedBootloaderJs: string | null = null;
	public frontendEmbedBootloaderCss: string | null = null;

	constructor(
		@Inject(DI.config)
		private config: Config,

		@Inject(DI.meta)
		private meta: MiMeta,

		private metaEntityService: MetaEntityService,
	) {
		this.frontendViteBuilt = resolve(this.config.rootDir, 'built/_frontend_vite_');
		this.frontendEmbedViteBuilt = resolve(this.config.rootDir, 'built/_frontend_embed_vite_');
	}

	// 初期ロードで読み込むべきファイルのパスを収集する。
	// See https://ja.vite.dev/guide/backend-integration
	@bindThis
	private collectViteAssetFiles(manifest: Manifest): ViteFiles {
		const entryFile = manifest['src/_boot_.ts'] ?? Object.values(manifest).find((chunk) => chunk.isEntry);
		if (!entryFile) return {
			entryJs: null,
			css: [],
			modulePreloads: [],
		};

		const seenChunkIds = new Set<string>();
		const cssFiles = new Set<string>();
		const modulePreloads = new Set<string>();

		if (entryFile.css) {
			entryFile.css.forEach((css) => cssFiles.add(css));
		}

		if (entryFile.imports != null && Array.isArray(entryFile.imports)) {
			function collectImports(imports: string[], recursive = false) {
				for (const importId of imports) {
					if (seenChunkIds.has(importId)) continue;
					seenChunkIds.add(importId);

					const importedChunk = manifest[importId];
					if (!importedChunk) return;

					if (importedChunk.css) {
						importedChunk.css.forEach((css) => cssFiles.add(css));
					}

					if (importedChunk.imports != null && Array.isArray(importedChunk.imports)) {
						collectImports(importedChunk.imports, true);
					}

					if (!recursive) {
						modulePreloads.add(importedChunk.file);
					}
				}
			}

			collectImports(entryFile.imports);
		}

		// The boot module always waits for this stylesheet before it starts.
		const icons = manifest['../icons-subsetter/built/tabler-icons-frontend.css']?.file;
		if (icons) cssFiles.add(icons);

		// Browsers need several round trips to discover nested imports. Start
		// the deepest static modules early, without preloading the whole graph.
		const depths = new Map<string, number>();
		const queue = (entryFile.imports ?? []).map(id => ({ id, depth: 1 }));
		for (const { id, depth } of queue) {
			if (depths.has(id) || !manifest[id]) continue;
			depths.set(id, depth);
			for (const child of manifest[id].imports ?? []) queue.push({ id: child, depth: depth + 1 });
		}
		const scripts = (ids: string[]) => ids.map(id => manifest[id]?.file)
			.filter(file => file && /^scripts\/[\w-]+\.js$/.test(file));
		const nested = Array.from(depths.keys()).filter(id => depths.get(id)! >= 3);
		const guest = new Set(['src/ui/visitor.vue', 'src/pages/welcome.vue']);
		for (const id of guest) {
			for (const child of manifest[id]?.imports ?? []) {
				if (!seenChunkIds.has(child)) guest.add(child);
			}
		}

		return {
			entryJs: entryFile.file,
			importMap: 'wowcoolImports' in entryFile ? htmlSafeJsonStringify({ imports: entryFile.wowcoolImports }) : undefined,
			css: Array.from(cssFiles),
			modulePreloads: Array.from(modulePreloads),
			nestedEntries: scripts(nested).slice(0, 6),
			guestEntries: scripts(Array.from(guest)).slice(0, 12),
		};
	}

	@bindThis
	private async prepareFrontendAssets() {
		const [
			bootJs,
			bootCss,
			errorCss,
			errorJs,
			embedBootJs,
			embedBootCss,
		] = await Promise.all([
			fsp.readFile(resolve(this.frontendViteBuilt, 'loader/boot.js'), 'utf-8').catch(() => null),
			fsp.readFile(resolve(this.frontendViteBuilt, 'loader/splash-v5.css'), 'utf-8').catch(() => null),
			fsp.readFile(resolve(this.config.rootDir, 'packages/backend/assets/misc/error.css'), 'utf-8').catch(() => ''),
			fsp.readFile(resolve(this.config.rootDir, 'packages/backend/assets/misc/error.js'), 'utf-8').catch(() => ''),
			fsp.readFile(resolve(this.frontendEmbedViteBuilt, 'loader/boot.js'), 'utf-8').catch(() => null),
			fsp.readFile(resolve(this.frontendEmbedViteBuilt, 'loader/style.css'), 'utf-8').catch(() => null),
		]);

		this.errorPageCss = errorCss;
		const localizeRecovery = (script: string) => script.replace('/*__RECOVERY__*/{}', () => htmlSafeJsonStringify(recoveryLocales));
		this.errorPageJs = localizeRecovery(errorJs);

		let feViteManifest: Manifest | null = null;
		let embedFeViteManifest: Manifest | null = null;

		if (this.config.frontendManifestExists) {
			const manifestContent = await fsp.readFile(resolve(this.frontendViteBuilt, 'manifest.json'), 'utf-8').catch(() => null);
			feViteManifest = manifestContent ? JSON.parse(manifestContent) : null;
		}

		if (this.config.frontendEmbedManifestExists) {
			const manifestContent = await fsp.readFile(resolve(this.frontendEmbedViteBuilt, 'manifest.json'), 'utf-8').catch(() => null);
			embedFeViteManifest = manifestContent ? JSON.parse(manifestContent) : null;
		}

		if (feViteManifest != null) {
			this.frontendViteFiles = this.collectViteAssetFiles(feViteManifest);
		}

		if (bootJs != null) {
			this.frontendBootloaderJs = localizeRecovery(bootJs);
		}

		if (bootCss != null) {
			// Share the same inline image between the logo and CSS masks on a cold load.
			const icon = await sharp(resolve(this.frontendViteBuilt, 'wowcool.png'))
				.webp({ lossless: true }).toBuffer().catch(() => null);
			if (icon) this.splashIcon = `data:image/webp;base64,${icon.toString('base64')}`;
			// Only the white lettering has red in the blue mark. Exclude the upper glass highlight.
			const letters = icon && await sharp(icon).resize(160, 160).ensureAlpha().raw().toBuffer().then(pixels => {
				for (let i = 0; i < pixels.length; i += 4) {
					const row = Math.floor(i / (160 * 4));
					pixels[i + 3] = row >= 45 && row < 115 ? Math.round(pixels[i] * pixels[i + 3] / 255) : 0;
					pixels.fill(255, i, i + 3);
				}
				return sharp(pixels, { raw: { width: 160, height: 160, channels: 4 } }).webp({ lossless: true }).toBuffer();
			}).catch(() => null);
			const mask = letters ? `url(data:image/webp;base64,${letters.toString('base64')})` : 'linear-gradient(transparent, transparent)';
			this.frontendBootloaderCss = `#splash{--splash-image:url(${this.splashIcon});--splash-letters:${mask}}\n` + bootCss + '\n' + errorCss;
		}

		if (embedFeViteManifest != null) {
			this.frontendEmbedViteFiles = this.collectViteAssetFiles(embedFeViteManifest);
		}

		if (embedBootJs != null) {
			this.frontendEmbedBootloaderJs = localizeRecovery(embedBootJs);
		}

		if (embedBootCss != null) {
			this.frontendEmbedBootloaderCss = embedBootCss;
		}
	}

	@bindThis
	public async getCommonData(): Promise<CommonData> {
		await (this.frontendAssetsReady ??= this.prepareFrontendAssets().catch(error => {
			this.frontendAssetsReady = undefined;
			throw error;
		}));

		return {
			version: this.config.version,
			config: this.config,
			langs: [...languages],
			instanceName: this.meta.name ?? 'Misskey',
			// Match the small navigation mark without changing the API, manifest or custom branding.
			icon: this.meta.iconUrl === 'https://cdn.wowcool.moe/17ef5b5a-3e39-4dd5-a195-8371876ac176.png' ? '/vite/wowcool.png' : this.meta.iconUrl,
			appleTouchIcon: this.meta.app512IconUrl,
			themeColor: this.meta.themeColor,
			serverErrorImageUrl: this.meta.serverErrorImageUrl ?? 'https://xn--931a.moe/assets/error.jpg',
			infoImageUrl: this.meta.infoImageUrl ?? 'https://xn--931a.moe/assets/info.jpg',
			notFoundImageUrl: this.meta.notFoundImageUrl ?? 'https://xn--931a.moe/assets/not-found.jpg',
			instanceUrl: this.config.url,
			metaJson: htmlSafeJsonStringify(await this.metaEntityService.packDetailed(this.meta)),
			now: Date.now(),
			federationEnabled: this.meta.federation !== 'none',
			frontendViteFiles: this.frontendViteFiles,
			frontendBootloaderJs: this.frontendBootloaderJs,
			frontendBootloaderCss: this.frontendBootloaderCss,
			splashIcon: this.splashIcon,
			frontendEmbedViteFiles: this.frontendEmbedViteFiles,
			frontendEmbedBootloaderJs: this.frontendEmbedBootloaderJs,
			frontendEmbedBootloaderCss: this.frontendEmbedBootloaderCss,
		};
	}

	public static async replyHtml(reply: FastifyReply, html: string | Promise<string>) {
		reply.header('Content-Type', 'text/html; charset=utf-8');
		const _html = await html;
		return reply.send(_html);
	}
}
