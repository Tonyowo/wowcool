import * as fs from 'fs/promises';
import url from 'node:url';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { execa } from 'execa';
import locales from 'i18n';
import { communityLanguages } from './src/utility/community-languages.js';
import { LocaleInliner } from '../frontend-builder/locale-inliner.js';
import { createLogger } from '../frontend-builder/logger';

// requires node 21 or later
const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const outputDir = __dirname + '/../../built/_frontend_vite_';

/**
 * @return {Promise<void>}
 */
async function viteBuild() {
	await execa('vite', ['build'], {
		cwd: __dirname,
		stdout: process.stdout,
		stderr: process.stderr,
	});
}

async function buildAllLocale() {
	const logger = createLogger();
	const inliner = await LocaleInliner.create({
		outputDir,
		logger,
		scriptsDir: 'scripts',
		i18nFile: 'src/i18n.ts',
	});

	await inliner.loadFiles();

	inliner.collectsModifications();

	const primary = new Set<string>(communityLanguages.map(([code]) => code));
	const selected = Object.fromEntries([...primary].map(code => {
		if (!Object.hasOwn(locales, code)) throw new Error('Missing community locale ' + code);
		return [code, locales[code]];
	}));
	await inliner.saveAllLocales(selected);
	await inliner.saveSharedRuntime();

	// The existing loader replaces scripts/ with the stored locale. Keep that
	// contract, but load just a dictionary and the shared graph for legacy users.
	const manifest = JSON.parse(await fs.readFile(path.join(outputDir, 'manifest.json'), 'utf8'));
	const entry = inliner.stripScriptDir(manifest['src/_boot_.ts'].file);
	for (const [code, locale] of Object.entries(locales)) {
		if (primary.has(code)) continue;
		if (!/^[a-z]{2,3}-[A-Z]{2,3}$/.test(code)) throw new Error('Invalid locale ' + code);
		const dir = path.join(outputDir, code);
		await fs.mkdir(dir);
		const content = 'globalThis.__wowcoolLocale = JSON.parse(' + JSON.stringify(JSON.stringify(locale)) + ');';
		const file = 'dictionary-' + createHash('sha256').update(content).digest('hex').slice(0, 20) + '.js';
		await fs.writeFile(path.join(dir, file), content, { flag: 'wx' });
		await fs.writeFile(path.join(dir, file + '.gz'), gzipSync(content), { flag: 'wx' });
		await fs.writeFile(path.join(dir, entry), `import './${file}';\nimport '../scripts/${entry}';\n`, { flag: 'wx' });
	}

	if (logger.errorCount > 0) {
		throw new Error(`Build failed with ${logger.errorCount} errors and ${logger.warningCount} warnings.`);
	}
}

async function build() {
	await fs.rm(outputDir, { recursive: true, force: true });
	await viteBuild();
	await buildAllLocale();
}

await build();
