/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { execFile } from 'node:child_process';
import { copyFile, link, mkdtemp, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import mime from 'mime-types';
import promiseLimit from 'promise-limit';
import { fileTypeFromFile } from 'file-type';
import { mediaTypes } from './media-storage.js';

const exec = promisify(execFile);
const limit = promiseLimit<void>(2);
const options = { timeout: 120000, maxBuffer: 256 * 1024, killSignal: 'SIGKILL' as const };

export function publicFileName(file: { id: string; name: string; type: string; userHost: string | null }) {
	if (file.userHost != null) return file.name;
	const ext = mime.extension(file.type);
	return 'file-' + file.id + (ext ? '.' + ext : '');
}

// Work only on a private copy. Never fall back to sending the source on a tool failure.
export async function withCleanUpload<T>(path: string, consume: (clean: string) => Promise<T>): Promise<T> {
	const detected = await fileTypeFromFile(path);
	if (!detected) return consume(path);
	const raw = detected.mime === 'image/x-adobe-dng' || detected.mime === 'image/tiff';
	if (!raw && !mediaTypes.includes(detected.mime)) return consume(path);
	const dir = await mkdtemp(join(tmpdir(), 'wowcool-upload-'));
	const output = join(dir, 'media.' + detected.ext);
	try {
		await limit(async () => {
			const tool = createRequire(import.meta.url)('exiftool-vendored.pl') as string;
			if (['video/webm', 'video/x-matroska', 'video/mpeg'].includes(detected.mime)) {
				await exec('ffmpeg', [
					'-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file',
					'-i', resolve(path), '-map', '0', '-c', 'copy', '-map_metadata', '-1',
					'-map_metadata:s', '-1', '-map_chapters', '-1', output,
				], options);
			} else {
				// ExifTool needs an extension on multipart temporary files. Use a private
				// alias based only on detected bytes, keeping the original read-only.
				const input = join(dir, 'source.' + detected.ext);
				await link(path, input).catch(() => copyFile(path, input));
				// RAW/TIFF stores pixel layout in IFDs. Erasing every tag could break the image.
				const strip = raw
					? ['-GPS:all=', '-XMP:all=', '-IPTC:all=', '-SerialNumber=', '-OwnerName=', '-Artist=']
					: ['-all=', '--ICC_Profile:all', '-tagsFromFile', '@', '-EXIF:Orientation'];
				await exec('perl', [tool, '-config', '', ...strip, '-o', output, input], options);
			}
			const tags = await exec('perl', [tool, '-config', '', '-a', '-s', '-GPS:all', '-GPSCoordinates',
				'-GPSPosition', '-GPSLatitude', '-GPSLongitude', '-LocationInformation', '-LocationISO6709', output], options);
			if (tags.stdout.trim()) throw new Error('Location metadata retained');
			if ((await fileTypeFromFile(output))?.mime !== detected.mime || !(await stat(output)).size) {
				throw new Error('Unexpected media format after privacy processing');
			}
		}).catch(() => {
			// Do not log paths or metadata returned by external tools.
			throw new Error('Failed to sanitize upload');
		});
		return await consume(output);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
