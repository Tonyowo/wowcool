/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gzipSync, gunzipSync } from 'node:zlib';

const script = fileURLToPath(new URL('./stage-delta.mjs', import.meta.url));
const hash = text => createHash('sha256').update(text).digest('hex');

test('stage, resume, and refuse existing content changes without switching the live version', t => {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'delta-')));
	t.after(() => fs.rmSync(root, { recursive: true }));
	const c = path.join(root, 'candidate');
	const v = path.join(root, 'live');
	fs.mkdirSync(c);
	fs.mkdirSync(v);
	fs.writeFileSync(path.join(v, 'manifest.json'), '{}');
	const reused = path.join(v, 'shared.css');
	fs.writeFileSync(reused, 'same');
	fs.writeFileSync(path.join(c, 'old.json'), JSON.stringify({ 'manifest.json': hash('{}'), 'shared.css': hash('same') }));
	fs.writeFileSync(path.join(c, 'manifest.json'), '{"new":true}');
	const inventory = { 'manifest.json': hash('{"new":true}'), 'shared.css': hash('same'), 'shared.css.gz': true, 'shared.css.br': true };
	for (const name of ['a.js', 'b.js', 'c.js']) {
		const text = name === 'c.js' ? 'different' : 'same';
		fs.writeFileSync(path.join(c, name), text);
		inventory[name] = hash(text);
		inventory[name + '.br'] = inventory[name + '.gz'] = true;
	}
	fs.writeFileSync(path.join(c, 'new.json'), JSON.stringify(inventory));
	const run = (...args) => spawnSync(process.execPath, [script, c, v, ...args], { encoding: 'utf8' });
	const preview = run();
	assert.equal(preview.status, 0);
	assert.match(preview.stdout, /reusableSidecars: 2/);
	fs.writeFileSync(reused + '.gz', gzipSync('wrong'));
	assert.notEqual(run('--apply').status, 0);
	assert.equal(gunzipSync(fs.readFileSync(reused + '.gz')).toString(), 'wrong');
	fs.unlinkSync(reused + '.gz');
	fs.writeFileSync(path.join(c, 'c.js'), 'corrupt');
	assert.notEqual(run('--apply').status, 0);
	fs.writeFileSync(path.join(c, 'c.js'), 'different');
	assert.deepEqual(fs.readdirSync(v).sort(), ['manifest.json', 'shared.css']);
	const staged = run('--apply');
	if (fs.statfsSync(v).bavail * fs.statfsSync(v).bsize < 6200 * 1024 * 1024) {
		assert.match(staged.stderr, /insufficient deployment headroom/);
		assert.deepEqual(fs.readdirSync(v).sort(), ['manifest.json', 'shared.css']);
		return;
	}
	assert.equal(staged.status, 0, staged.stderr);
	assert.equal(gunzipSync(fs.readFileSync(reused + '.gz')).toString(), 'same');
	assert.equal(brotliDecompressSync(fs.readFileSync(reused + '.br')).toString(), 'same');
	fs.unlinkSync(path.join(v, 'b.js.gz'));
	assert.equal(run('--apply').status, 0);
	for (const ext of ['.gz', '.br']) {
		const inode = name => fs.statSync(path.join(v, name + ext)).ino;
		assert.equal(inode('a.js'), inode('b.js'));
		assert.notEqual(inode('a.js'), inode('c.js'));
		assert.notEqual(inode('a.js'), inode('shared.css'));
	}
	fs.unlinkSync(path.join(v, 'a.js'));
	fs.writeFileSync(path.join(v, 'a.js'), 'collision');
	assert.notEqual(run('--apply').status, 0);
	assert.equal(fs.readFileSync(path.join(v, 'a.js'), 'utf8'), 'collision');
	assert.equal(fs.readFileSync(path.join(v, 'manifest.json'), 'utf8'), '{}');
});
