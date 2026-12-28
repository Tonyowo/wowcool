/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Check a clean main-client build before packaging (never the merged live tree).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import locales from '../../packages/i18n/built/index.js';

const root = process.argv[2] ?? 'built/_frontend_vite_';
const read = name => readFileSync(join(root, name));
const entry = JSON.parse(read('manifest.json'))['src/_boot_.ts'].file;
const primary = new Set(['zh-CN', 'zh-TW', 'en-US', 'ja-JP']);
const scripts = readdirSync(join(root, 'scripts')).filter(f => f.endsWith('.js')).sort();
assert(scripts.includes(basename(entry)));
assert.equal(scripts.filter(f => read('scripts/' + f).includes('globalThis.__wowcoolLocale')).length, 1);
for (const code of primary) {
	assert.deepEqual(readdirSync(join(root, code)).filter(f => f.endsWith('.js')).sort(), scripts, code);
}
for (const [code, locale] of Object.entries(locales)) {
	if (primary.has(code)) continue;
	const content = 'globalThis.__wowcoolLocale = JSON.parse(' + JSON.stringify(JSON.stringify(locale)) + ');';
	const dictionary = 'dictionary-' + createHash('sha256').update(content).digest('hex').slice(0, 20) + '.js';
	assert.deepEqual(readdirSync(join(root, code)).sort(), [basename(entry), dictionary, dictionary + '.gz'].sort(), code);
	assert.equal(read(code + '/' + dictionary).toString(), content, code);
	assert.equal(read(code + '/' + basename(entry)).toString(), `import './${dictionary}';\nimport '../${entry}';\n`, code);
}
let checked = 0;
for (const file of readdirSync(root, { recursive: true })) {
	if (!/\.(gz|br)$/.test(file)) continue;
	const decode = file.endsWith('.gz') ? gunzipSync : brotliDecompressSync;
	assert(decode(read(file)).equals(read(file.slice(0, -3))), file);
	checked++;
}
console.log('Checked client locales', Object.keys(locales).length, 'compressed files', checked);
