/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import sharp from 'sharp';
import { publicFileName, withCleanUpload } from '@/misc/media-privacy.js';

const dir = mkdtempSync(join(tmpdir(), 'media-test-'));
const tool = createRequire(import.meta.url)('exiftool-vendored.pl') as string;
const exif = (...args: string[]) => execFileSync('perl', [tool, '-config', '', ...args], { encoding: 'utf8' });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('local public names hide the original, remote names remain untouched', () => {
	const file = { id: 'abc', name: 'private.jpg', type: 'image/jpeg', userHost: null };
	expect(publicFileName(file)).toBe('file-abc.jpg');
	expect(publicFileName({ ...file, userHost: 'example.org' })).toBe(file.name);
});

test('extensionless multipart JPEG is readable after sanitizing', async () => {
	const src = join(dir, 'upload');
	copyFileSync('test/resources/192.jpg', src);
	await withCleanUpload(src, async clean => {
		expect(await sharp(clean).metadata()).toMatchObject({ format: 'jpeg', width: 192, height: 192 });
	});
	expect(existsSync(src)).toBe(true);
});

test('strip JPEG GPS and author without losing orientation or changing source', async () => {
	const src = join(dir, 'test.jpg');
	exif('-GPSLatitude=12', '-GPSLongitude=34', '-GPSLatitudeRef=N', '-GPSLongitudeRef=E',
		'-Artist=Demo', '-Orientation#=6', '-o', src, 'test/resources/192.jpg');
	const tags = (file: string) => exif('-s', '-GPS:all', '-Artist', file);
	const before = tags(src);
	expect(before).toContain('GPSLatitude');
	let temp = '';
	await expect(withCleanUpload(src, async path => {
		temp = path;
		expect(tags(path)).toBe('');
		expect((await sharp(path).metadata()).orientation).toBe(6);
		throw new Error('save failed');
	})).rejects.toThrow('save failed');
	expect(existsSync(temp)).toBe(false);
	expect(tags(src)).toBe(before);
});

test.each(['anime.gif', 'anime.png', 'with-alpha.webp', 'with-alpha.avif'])('preserve frames and transparency of %s', async name => {
	const src = 'test/resources/' + name;
	const pixels = (path: string) => sharp(path, { animated: true }).raw().toBuffer();
	const before = await pixels(src);
	await withCleanUpload(src, async path => {
		expect(path).not.toBe(src);
		expect((await pixels(path)).equals(before)).toBe(true);
	});
});

test.each(['mp4', 'webm'])('strip %s location without re-encoding streams', async format => {
	const src = join(dir, 'test.' + format);
	execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=64x48:d=1',
		'-f', 'lavfi', '-i', 'sine=duration=1', '-c:v', format === 'mp4' ? 'mpeg4' : 'libvpx',
		'-c:a', format === 'mp4' ? 'aac' : 'libopus', '-metadata', 'location=+12.0000+034.0000/', '-metadata', 'author=Demo', src]);
	const tags = (file: string) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags:stream_tags', file], { encoding: 'utf8' });
	const hash = (file: string) => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0', '-c', 'copy', '-f', 'streamhash', '-'], { encoding: 'utf8' });
	expect(tags(src)).toMatch(/location/i);
	await withCleanUpload(src, async path => {
		expect(tags(path)).not.toMatch(/location|Demo/i);
		expect(hash(path)).toBe(hash(src));
	});
});

test('TIFF GPS removal preserves decoded pixels', async () => {
	const source = join(dir, 'source.tiff');
	const tagged = join(dir, 'tagged.tiff');
	await sharp('test/resources/192.jpg').tiff().toFile(source);
	exif('-GPSLatitude=12', '-GPSLongitude=34', '-o', tagged, source);
	expect(exif('-s', '-GPS:all', tagged)).toContain('GPSLatitude');
	await withCleanUpload(tagged, async path => {
		expect(exif('-s', '-GPS:all', path)).toBe('');
		expect((await sharp(path).raw().toBuffer()).equals(await sharp(source).raw().toBuffer())).toBe(true);
	});
});
