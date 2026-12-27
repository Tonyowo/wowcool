/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export function releaseTag(version) {
	assert.match(version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-rc\.[1-9]\d*)?$/, 'Expected X.Y.Z or X.Y.Z-rc.N in wowcool.json');
	return 'wowcool-v' + version;
}

export const { version: wowcoolVersion } = JSON.parse(readFileSync(new URL('../../wowcool.json', import.meta.url), 'utf8'));
export const wowcoolTag = releaseTag(wowcoolVersion);

if (import.meta.main) {
	const args = process.argv.slice(2);
	if (args.length > 0) {
		assert.deepEqual(args, ['--tag', wowcoolTag], 'Expected --tag ' + wowcoolTag);
	}
	console.log('wowcool ' + wowcoolVersion + ' (' + wowcoolTag + ')');
}
