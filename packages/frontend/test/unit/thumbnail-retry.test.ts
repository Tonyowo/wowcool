/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { file } from '../../.storybook/fakes.js';
import { preferState } from '../setup.unit.js';
import MkMediaImage from '@/components/MkMediaImage.vue';
import MkMediaVideo from '@/components/MkMediaVideo.vue';
import { i18n } from '@/i18n.js';
import * as sensitiveFile from '@/utility/sensitive-file.js';

vi.mock('@/components/MkBlurhash.vue', () => ({ default: { template: '<canvas/>' } }));

const thumbnailUrl = '/files/thumbnail-123.webp';
const image = { ...file(), url: '/files/original', thumbnailUrl };
const dataSaver = preferState.dataSaver;

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.useRealTimers();
	preferState.dataSaver = dataSaver;
	delete preferState.enableHighQualityImagePlaceholders;
});

test.each([true, false])('retries the same lazy thumbnail once and preserves manual retry (blurhash %s)', async quality => {
	preferState.enableHighQualityImagePlaceholders = quality;
	const view = render(MkMediaImage, { props: { image } });
	const thumbnail = () => view.container.querySelector('img');
	await fireEvent.error(thumbnail()!);
	expect(view.getByRole('status')).toBeTruthy();
	await vi.advanceTimersByTimeAsync(1500);
	expect(thumbnail()?.getAttribute('src')).toBe(thumbnailUrl);
	expect(thumbnail()?.getAttribute('loading')).toBe('lazy');
	await fireEvent.error(thumbnail()!);
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(5000);
	expect(thumbnail()).toBeNull();
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.retry }));
	expect(thumbnail()?.getAttribute('src')).toBe(thumbnailUrl);
});

test('waits for reconnection without starting the video or requesting metadata', async () => {
	const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
	const video = { ...image, type: 'video/mp4' };
	const view = render(MkMediaVideo, { props: { video } });
	await fireEvent.error(view.container.querySelector('img')!);
	await vi.advanceTimersByTimeAsync(2000);
	expect(view.container.querySelector('img, video, source')).toBeNull();
	online.mockReturnValue(true);
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(200);
	expect(view.container.querySelector('img')?.getAttribute('src')).toBe(thumbnailUrl);
	expect(view.container.querySelector('video, source')).toBeNull();
});

test('only retries the configured CDN from the community site and keeps the exact URL', async () => {
	vi.spyOn(window.location, 'origin', 'get').mockReturnValue('https://wowcool.moe');
	const src = 'https://cdn.wowcool.moe/thumbnail-456.webp?v=1';
	const view = render(MkMediaImage, { props: { image: { ...image, thumbnailUrl: src } } });
	await fireEvent.error(view.container.querySelector('img')!);
	await vi.advanceTimersByTimeAsync(1500);
	expect(view.container.querySelector('img')?.getAttribute('src')).toBe(src);
});

test.each([
	'/media/attachment/chat/1/2/thumb',
	'/media/attachment/note/1/2/thumb',
	'/proxy/static.webp?url=external',
	'https://cdn.wowcool.moe/thumbnail-123.webp',
	'https://cdn.wowcool.moe.example/thumbnail-123.webp',
	'https://external.example/files/thumbnail-123.webp',
	image.url,
])('never retries private, proxied, external or original media at %s', async url => {
	const view = render(MkMediaImage, { props: { image: { ...image, thumbnailUrl: url } } });
	await fireEvent.error(view.container.querySelector('img')!);
	window.dispatchEvent(new Event('online'));
	await vi.advanceTimersByTimeAsync(2000);
	expect(view.container.querySelector('img')).toBeNull();
});

test('does not retry a known permanent response', async () => {
	vi.spyOn(window.performance, 'getEntriesByName').mockReturnValue([{ responseStatus: 404 } as PerformanceResourceTiming]);
	const view = render(MkMediaImage, { props: { image } });
	await fireEvent.error(view.container.querySelector('img')!);
	await vi.advanceTimersByTimeAsync(2000);
	expect(view.container.querySelector('img')).toBeNull();
});

test('cancels pending work when a tile is reused for sensitive media', async () => {
	const view = render(MkMediaImage, { props: { image } });
	await fireEvent.error(view.container.querySelector('img')!);
	await view.rerender({ image: { ...image, id: 'hidden', isSensitive: true } });
	await vi.advanceTimersByTimeAsync(2000);
	expect(view.container.querySelector('img[src]')).toBeNull();
	expect(view.queryByRole('status')).toBeNull();
});

test('re-hides a video when flagged sensitive or replaced after reveal', async () => {
	const video = { ...image, type: 'video/mp4' };
	const view = render(MkMediaVideo, { props: { video } });
	await fireEvent.error(view.container.querySelector('img')!);
	const sensitive = { ...video, isSensitive: true };
	await view.rerender({ video: sensitive });
	await vi.advanceTimersByTimeAsync(2000);
	expect(view.container.querySelector('img, video, source')).toBeNull();
	await fireEvent.click(view.getByRole('button'));
	expect(view.container.querySelector('img')?.getAttribute('src')).toBe(thumbnailUrl);
	await view.rerender({ video: { ...sensitive, id: 'replacement', thumbnailUrl: null } });
	expect(view.container.querySelector('img, video, source')).toBeNull();
});

test.each(['image', 'video'])('a delayed reveal confirmation cannot show a replacement %s', async kind => {
	const approval = Promise.withResolvers<boolean>();
	const reveal = vi.spyOn(sensitiveFile, 'canRevealFile').mockReturnValueOnce(approval.promise);
	const sensitive = { ...image, isSensitive: true, type: kind === 'video' ? 'video/mp4' : 'image/jpeg' };
	const view = kind === 'video'
		? render(MkMediaVideo, { props: { video: sensitive } })
		: render(MkMediaImage, { props: { image: sensitive, disableImageLink: true } });
	await fireEvent.click(view.getByRole('button'));
	expect(reveal).toHaveBeenCalledOnce();
	await view.rerender({ [kind]: { ...sensitive, id: 'replacement' } });
	approval.resolve(true);
	await vi.advanceTimersByTimeAsync(0);
	expect(view.container.querySelector('img[src], video, source')).toBeNull();
});

test('preserves keyboard focus in the failed panel while other thumbnails recover', async () => {
	const first = render(MkMediaImage, { props: { image } });
	const second = render(MkMediaImage, { props: { image } });
	await fireEvent.error(first.container.querySelector('img')!);
	await fireEvent.error(second.container.querySelector('img')!);
	const retry = first.container.querySelector('button')!;
	retry.focus();
	await vi.advanceTimersByTimeAsync(1500);
	expect(window.document.activeElement).toBe(retry);
	expect(first.container.querySelector('img')).toBeNull();
	expect(second.container.querySelector('img')?.getAttribute('src')).toBe(thumbnailUrl);
});

test('manual retry discards the previous timer before another failure', async () => {
	const view = render(MkMediaImage, { props: { image } });
	await fireEvent.error(view.container.querySelector('img')!);
	await vi.advanceTimersByTimeAsync(800);
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.retry }));
	await fireEvent.error(view.container.querySelector('img')!);
	await vi.advanceTimersByTimeAsync(800);
	expect(view.container.querySelector('img')).toBeNull();
});

test('removes the reconnect listener when the failed tile leaves the feed', async () => {
	vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
	const remove = vi.spyOn(window, 'removeEventListener');
	const view = render(MkMediaImage, { props: { image } });
	await fireEvent.error(view.container.querySelector('img')!);
	await vi.advanceTimersByTimeAsync(2000);
	view.unmount();
	expect(remove).toHaveBeenCalledWith('online', expect.any(Function));
});

test('rechecks data saver before a pending retry', async () => {
	const view = render(MkMediaImage, { props: { image } });
	await fireEvent.error(view.container.querySelector('img')!);
	preferState.dataSaver = { media: true };
	await vi.advanceTimersByTimeAsync(2000);
	expect(view.container.querySelector('img')).toBeNull();
});
