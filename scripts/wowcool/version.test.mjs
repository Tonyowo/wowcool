/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { releaseTag, wowcoolTag, wowcoolVersion } from './version.mjs';

test('wowcool release tags follow the existing stable and candidate format', () => {
	assert.equal(releaseTag('1.0.0-rc.2'), 'wowcool-v1.0.0-rc.2');
	assert.equal(releaseTag('1.10.0'), 'wowcool-v1.10.0');
	for (const invalid of [null, 12, '', 'v1.0.0', '01.0.0', '1.0', '1.0.0-rc.0', '1.0.0-rc.03', '1.0.0-beta.1', '1.0.0 ']) {
		assert.throws(() => releaseTag(invalid));
	}
});

test('a release tag must match the product manifest on the tagged commit', () => {
	const cli = fileURLToPath(new URL('./version.mjs', import.meta.url));
	const check = tag => spawnSync(process.execPath, [cli, '--tag', tag]).status;
	assert.equal(check(wowcoolTag), 0);
	assert.equal(check(wowcoolTag + '0'), 1);
	assert.equal(check('v' + wowcoolVersion), 1);
});
