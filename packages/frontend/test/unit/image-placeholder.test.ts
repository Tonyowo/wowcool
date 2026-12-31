/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cleanup, fireEvent, render } from '@testing-library/vue';
import { afterEach, expect, test, vi } from 'vitest';
import { file, galleryPost, note, userLite } from '../../.storybook/fakes.js';
import Avatar from '@/components/global/MkAvatar.vue';
import GalleryPostPreview from '@/components/MkGalleryPostPreview.vue';
import ImageWithPlaceholder from '@/components/MkImgWithBlurhash.vue';
import NoteMediaGrid from '@/components/MkNoteMediaGrid.vue';

const settings = vi.hoisted(() => ({
	animation: true,
	confirmWhenRevealingSensitiveMedia: true,
	enableHighQualityImagePlaceholders: true,
	showAvatarDecorations: true,
	nsfw: 'respect',
	dataSaver: { avatar: false, media: false },
}));
const confirmReveal = vi.hoisted(() => vi.fn().mockResolvedValue({ canceled: false }));
vi.mock('@/os.js', () => ({ confirm: confirmReveal }));
vi.mock('@/preferences.js', () => ({ prefer: { s: settings } }));
vi.mock('@/composables/use-note.js', () => ({ checkNoteWordMute: () => false }));
vi.mock('@/components/MkBlurhash.vue', () => ({ default: { props: ['show'], template: '<canvas v-show="show"/>' } }));

afterEach(() => {
	cleanup();
	settings.enableHighQualityImagePlaceholders = true;
	settings.dataSaver.media = false;
	confirmReveal.mockClear();
});

test.each([true, false])('gallery data saver suppresses the cover even on hover, compact=%s', async compact => {
	settings.dataSaver.media = true;
	const view = render(GalleryPostPreview, {
		props: { post: galleryPost(), compact, shelf: true },
		global: { stubs: { MkA: { template: '<a><slot/></a>' }, MkAvatar: true } },
	});
	await fireEvent.pointerEnter(view.container.querySelector('a')!);
	expect(view.container.querySelector('img[src]')).toBeNull();
});

test.each([true, false])('load avatars and decorations lazily with placeholders=%s', placeholders => {
	settings.enableHighQualityImagePlaceholders = placeholders;
	const user = { ...userLite(), avatarUrl: '/avatar', avatarDecorations: [{ id: 'star', url: '/star' }] };
	const { container } = render(Avatar, { props: { user }, global: { directives: { userPreview: {} } } });
	const images = [...container.querySelectorAll('img')];
	expect(images.map(image => image.getAttribute('src'))).toEqual(['/avatar', '/star']);
	for (const image of images) expect(image.getAttribute('loading')).toBe('lazy');
});

test.each([
	{ placeholders: true, sensitive: true },
	{ placeholders: false, sensitive: true },
	{ placeholders: true, sensitive: false },
	{ placeholders: false, sensitive: false },
])('hide grid thumbnails until reveal with placeholders=$placeholders and sensitive=$sensitive', async ({ placeholders, sensitive }) => {
	settings.enableHighQualityImagePlaceholders = placeholders;
	settings.dataSaver.media = !sensitive;
	const attachment = { ...file(sensitive), url: '/media/attachment/note/n/f/view', thumbnailUrl: '/media/attachment/note/n/f/thumb' };
	const view = render(NoteMediaGrid, {
		props: { note: { ...note(), files: [attachment] } },
		global: { directives: { panel: {} }, stubs: { MkA: { template: '<a><slot/></a>' } } },
	});
	expect(view.container.querySelector('img[src]')).toBeNull();
	expect(view.container.innerHTML).not.toContain(attachment.name);
	expect(!!view.container.querySelector('canvas')).toBe(placeholders);
	if (sensitive) {
		confirmReveal.mockResolvedValueOnce({ canceled: true });
		await fireEvent.click(view.getByRole('button'));
		expect(confirmReveal).toHaveBeenCalledOnce();
		expect(view.container.querySelector('img[src]')).toBeNull();
	}
	await fireEvent.click(view.getByRole('button'));
	const image = await view.findByAltText(attachment.name);
	expect(image.getAttribute('src')).toBe(attachment.thumbnailUrl);
	expect(image.getAttribute('loading')).toBe('lazy');
});

test('a loaded thumbnail survives priority changes but conceals a new or protected image', async () => {
	const view = render(ImageWithPlaceholder, { props: { src: '/first', alt: '封面', width: 320, height: 180 } });
	const img = view.getByAltText('封面') as HTMLImageElement;
	Object.defineProperties(img, { complete: { value: true }, naturalWidth: { value: 320, configurable: true } });
	await fireEvent.load(img);
	expect(img.style.display).not.toBe('none');
	await view.rerender({ loading: 'lazy' });
	expect(img.style.opacity).not.toBe('0');
	await view.rerender({ forceBlurhash: true });
	expect(img.style.opacity).toBe('0');
	Object.defineProperty(img, 'naturalWidth', { value: 0 });
	await view.rerender({ src: '/second', forceBlurhash: false });
	expect(img.style.opacity).toBe('0');
	await fireEvent.error(img);
	expect(view.emitted().error).toHaveLength(1);
	Object.defineProperty(img, 'naturalWidth', { value: 240 });
	await fireEvent.load(img);
	expect(img.style.opacity).not.toBe('0');
});
