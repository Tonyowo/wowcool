/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import * as fs from 'fs/promises';
import * as path from 'node:path';
import MagicString from 'magic-string';
import { collectModifications } from './locale-inliner/collect-modifications.js';
import { applyWithLocale } from './locale-inliner/apply-with-locale.js';
import { blankLogger } from './logger.js';
import { detectI18nFacadeChunk } from './locale-inliner/facade-chunk-detection.js';
import type { Logger } from './logger.js';
import type { Locale } from 'i18n';
import type { Manifest as ViteManifest } from 'vite';

export class LocaleInliner {
	outputDir: string;
	scriptsDir: string;
	i18nFile: string;
	i18nFileName: string;
	i18nSymbol: string;
	logger: Logger;
	chunks: ScriptChunk[];
	private readonly startup = new Set<string>();

	static async create(options: {
		outputDir: string,
		scriptsDir: string,
		i18nFile: string,
		startupEntries?: string[],
		logger: Logger,
	}): Promise<LocaleInliner> {
		const manifest: ViteManifest = JSON.parse(await fs.readFile(`${options.outputDir}/manifest.json`, 'utf-8'));
		return new LocaleInliner({ ...options, manifest });
	}

	constructor(options: {
		outputDir: string,
		scriptsDir: string,
		i18nFile: string,
		startupEntries?: string[],
		manifest: ViteManifest,
		logger: Logger,
	}) {
		// Only lower the compression threshold for initial static dependencies.
		// Lazy pages, embed builds and the legacy shared runtime keep the old budget.
		const entries = new Set(options.startupEntries);
		for (const id of entries) {
			const chunk = options.manifest[id];
			if (!chunk) continue;
			this.startup.add(chunk.file);
			for (const name of chunk.css ?? []) this.startup.add(name);
			for (const child of chunk.imports ?? []) entries.add(child);
		}

		this.outputDir = options.outputDir;
		this.scriptsDir = options.scriptsDir;
		this.i18nFile = options.i18nFile;
		this.i18nFileName = this.stripScriptDir(options.manifest[this.i18nFile].file);
		this.logger = options.logger;
		this.i18nSymbol = 'i18n';
		this.chunks = Object.values(options.manifest).filter(chunk => this.isScriptFile(chunk.file)).map(chunk => ({
			fileName: this.stripScriptDir(chunk.file),
			src: chunk.src,
			chunkName: chunk.name,
		}));
	}

	async loadFiles() {
		await Promise.all(this.chunks.map(async chunk => {
			const filePath = path.join(this.outputDir, this.scriptsDir, chunk.fileName);
			chunk.sourceCode = await fs.readFile(filePath, 'utf-8');
		}));
	}

	collectsModifications() {
		this.#detectI18nFacadeChunk();

		for (const chunk of this.chunks) {
			if (chunk.sourceCode == null) {
				throw new Error(`Source code for ${chunk.fileName} is not loaded.`);
			}
			if (chunk.isFacadeOfI18n) {
				chunk.modifications = [];
				continue;
			}
			const fileLogger = this.logger.prefixed(`${chunk.fileName} (${chunk.chunkName}): `);
			chunk.modifications = collectModifications(chunk.sourceCode, chunk.fileName, fileLogger, this);
		}

		if (!this.chunks.flatMap(x => x.modifications ?? []).some(x => x.type === 'localized')) {
			throw new Error('No localizations are inlined! this should mean locale inliner is not working well!');
		}
	}

	#detectI18nFacadeChunk() {
		// For some reason, even with `preserveEntrySignatures: 'allow-extension'`, rolldown may generate facade chunk
		// This method detects facade chunk and replace i18nFile / i18nFileName with correct file name
		const chunk = this.chunks.find(x => x.fileName === this.i18nFileName);
		if (chunk == null) throw new Error(`i18n script file '${this.i18nFile}' not found`);
		if (chunk.sourceCode == null) throw new Error(`Source code for '${this.i18nFile}' not loaded`);
		const fileLogger = this.logger.prefixed(`${chunk.fileName} (${chunk.chunkName}): `);
		const facadeInfo = detectI18nFacadeChunk(chunk.sourceCode, chunk.fileName, fileLogger);
		if (facadeInfo != null) {
			const i18nSymbol = facadeInfo.nameMap[this.i18nSymbol];
			if (i18nSymbol == null) throw new Error(`Facade module for i18n file does not map ${this.i18nSymbol}. mapping: ${JSON.stringify(facadeInfo.nameMap)}`);
			this.logger.info(`We detected ${this.i18nFileName} is facade chunk maps ${facadeInfo.fileName} with ${i18nSymbol} as ${this.i18nSymbol}`);
			chunk.isFacadeOfI18n = true;
			this.i18nFileName = facadeInfo.fileName;
			this.i18nSymbol = i18nSymbol;
		}
	}

	// Paths are valid only for this clean build. Never mutate a linked output.
	private readonly variants = new Map<string, string>();

	private async saveVariant(file: string, key: string, encode: () => Buffer) {
		const source = this.variants.get(key);
		if (source) {
			try {
				await fs.link(source, file);
				return;
			} catch (error) {
				if (!['EXDEV', 'EPERM', 'EMLINK', 'ENOTSUP', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
			}
		}
		await fs.writeFile(file, encode(), { flag: 'wx' });
		this.variants.set(key, file);
	}

	private async precompress(file: string, data: Buffer, hash: string, brotli: boolean, startup = false) {
		if (data.length < (startup ? 1024 : 4096)) return;
		await this.saveVariant(file + '.gz', hash + '.gz', () => gzipSync(data));
		if (brotli) {
			await this.saveVariant(file + '.br', hash + '.br', () => brotliCompressSync(data, {
				params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
			}));
		}
	}

	// Run only on the main client after emitting its inlined variants. The
	// compatibility entry initializes the dictionary before the shared graph.
	async saveSharedRuntime() {
		const chunks = this.chunks.filter(chunk => chunk.modifications?.some(m => m.type === 'locale-json'));
		if (chunks.length !== 1) throw new Error('Expected one shared locale initializer');
		const chunk = chunks[0];
		const code = new MagicString(chunk.sourceCode!);
		for (const change of chunk.modifications!) {
			if (change.type === 'locale-json') code.update(change.begin, change.end, 'globalThis.__wowcoolLocale');
		}
		const runtime = path.join(this.outputDir, this.scriptsDir, chunk.fileName);
		await fs.writeFile(runtime, code.toString());
		for (const { fileName } of this.chunks) {
			const file = path.join(this.outputDir, this.scriptsDir, fileName);
			const data = await fs.readFile(file);
			await this.precompress(file, data, createHash('sha256').update(data).digest('hex'), false);
		}
		this.variants.clear();
	}

	async saveAllLocales(locales: Record<string, Locale>, brotliLocales?: ReadonlySet<string>) {
		this.variants.clear();
		const assets = path.join(this.outputDir, 'assets');
		for (const name of await fs.readdir(assets)) {
			if (!name.endsWith('.css')) continue;
			const file = path.join(assets, name);
			const data = await fs.readFile(file);
			await this.precompress(file, data, createHash('sha256').update(data).digest('hex'), true, this.startup.has('assets/' + name));
		}
		const localeNames = Object.keys(locales);
		for (const localeName of localeNames) {
			this.logger.info(`Creating bundle for ${localeName}`);
			await this.saveLocale(localeName, locales[localeName], brotliLocales?.has(localeName) ?? true);
		}
		this.variants.clear();
		this.logger.info('Done');
	}

	async saveLocale(localeName: string, localeJson: Locale, brotli = true) {
		// create directory
		await fs.mkdir(path.join(this.outputDir, localeName), { recursive: true });
		const localeLogger = localeName === 'ja-JP' ? this.logger : blankLogger; // we want to log for single locale only
		for (const chunk of this.chunks) {
			if (chunk.sourceCode == null || !chunk.modifications) {
				throw new Error(`Source code or modifications for ${chunk.fileName} is not available.`);
			}
			const fileLogger = localeLogger.prefixed(`${chunk.fileName} (${chunk.chunkName}): `);
			const magicString = new MagicString(chunk.sourceCode);
			applyWithLocale(magicString, chunk.modifications, localeName, localeJson, fileLogger);

			const file = path.join(this.outputDir, localeName, chunk.fileName);
			const data = Buffer.from(magicString.toString());
			const hash = createHash('sha256').update(data).digest('hex');
			await Promise.all([
				this.saveVariant(file, hash, () => data),
				this.precompress(file, data, hash, brotli, this.startup.has(this.scriptsDir + '/' + chunk.fileName)),
			]);
		}
	}

	isScriptFile(fileName: string) {
		return fileName.startsWith(this.scriptsDir + '/') && fileName.endsWith('.js');
	}

	stripScriptDir(fileName: string) {
		if (!fileName.startsWith(this.scriptsDir + '/')) {
			throw new Error(`${fileName} does not start with ${this.scriptsDir}/`);
		}
		return fileName.slice(this.scriptsDir.length + 1);
	}
}

interface ScriptChunk {
	fileName: string;
	chunkName?: string;
	sourceCode?: string;
	isFacadeOfI18n?: true;
	modifications?: TextModification[];
}

export type TextModification = {
	type: 'delete';
	begin: number;
	end: number;
	localizedOnly: boolean;
} | {
	// can be used later to insert '../scripts' for common files
	type: 'insert';
	begin: number;
	text: string;
	localizedOnly: boolean;
} | {
	type: 'replace';
	begin: number;
	end: number;
	text: string;
	localizedOnly: boolean;
} | {
	type: 'localized';
	begin: number;
	end: number;
	localizationKey: string[];
	localizedOnly: true;
} | {
	type: 'parameterized-function';
	begin: number;
	end: number;
	localizationKey: string[];
	localizedOnly: true;
} | {
	type: 'locale-name';
	begin: number;
	end: number;
	literal: boolean;
	localizedOnly: true;
} | {
	type: 'locale-json';
	begin: number;
	end: number;
	localizedOnly: true;
};
