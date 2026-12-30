/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cleanup, fireEvent, render } from '@testing-library/vue';
import { afterEach, expect, test, vi } from 'vitest';
import ImageWithPlaceholder from '@/components/MkImgWithBlurhash.vue';

vi.mock('@/preferences.js', () => ({ prefer: { s: { animation: true } } }));
vi.mock('@/components/MkBlurhash.vue', () => ({ default: { props: ['show'], template: '<canvas v-show="show"/>' } }));

afterEach(cleanup);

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
