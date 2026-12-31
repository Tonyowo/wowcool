/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

// Derive only the bundled cover at build time. Vite hashes each result so
// old tabs keep their own assets and no request needs an image processor.
export function coverAssets(): Plugin {
	const id = 'virtual:wowcool-cover';
	const source = fileURLToPath(new URL('../assets/wowcool-cover.jpg', import.meta.url));
	return {
		name: 'wowcool-cover',
		resolveId(name) {
			if (name === id) return '\0' + id;
		},
		async load(name) {
			if (name !== '\0' + id) return;
			this.addWatchFile(source);
			if (this.environment.mode !== 'build') return 'export const small = "/client-assets/wowcool-cover.jpg", large = small;';
			const { default: sharp } = await import('sharp');
			const outputs = await Promise.all([960, 1920].map(async width => {
				const bytes = await sharp(source).resize({ width, withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
				const ref = this.emitFile({ type: 'asset', name: 'cover-' + width + '.webp', source: bytes });
				return 'import.meta.ROLLUP_FILE_URL_' + ref;
			}));
			return 'export const small = ' + outputs[0] + ', large = ' + outputs[1] + ';';
		},
	};
}
