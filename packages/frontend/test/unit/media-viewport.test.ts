/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { nextTick } from 'vue';
import { file } from '../../.storybook/fakes.js';
import { i18n } from '@/i18n.js';
import MkMediaVideo from '@/components/MkMediaVideo.vue';
import MkLazy from '@/components/global/MkLazy.vue';

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function viewport() {
	let update: (entries: { isIntersecting: boolean }[]) => void;
	const disconnect = vi.fn();
	vi.stubGlobal('IntersectionObserver', class {
		constructor(callback: typeof update) {
			update = callback;
		}
		observe() {}
		disconnect = disconnect;
	});
	return {
		disconnect,
		async show(isIntersecting: boolean) {
			update([{ isIntersecting }]);
			await nextTick();
		},
	};
}

test('defers metadata for offscreen videos without a thumbnail', async () => {
	const view = viewport();
	const video = { ...file(), type: 'video/mp4', thumbnailUrl: null, isSensitive: false };
	const { container } = render(MkMediaVideo, { props: { video } });
	await view.show(false);
	expect(container.querySelector('source')).toBeNull();
	await view.show(true);
	expect(container.querySelector('source')?.getAttribute('src')).toBe(video.url);
	expect(view.disconnect).toHaveBeenCalledOnce();
});

test('revealing a hidden video from the keyboard keeps focus on the play button', async () => {
	const video = { ...file(), type: 'video/mp4', isSensitive: true, comment: '' };
	const { getByRole, emitted } = render(MkMediaVideo, { props: { video, positionLabel: '2/3' } });
	const reveal = getByRole('button', { name: /2\/3/ });
	expect(reveal.textContent).not.toContain(video.name);
	reveal.focus();
	await fireEvent.click(reveal);
	await nextTick();
	const play = getByRole('button', { name: i18n.ts.video + ' · 2/3' });
	expect(window.document.activeElement).toBe(play);
	expect(emitted('mediaClick')).toBeUndefined();
	await fireEvent.keyDown(play, { key: 'Enter' });
	expect(emitted('mediaClick')).toHaveLength(1);
});

test('lazy content stops observing after first exposure', async () => {
	const view = viewport();
	const { container } = render(MkLazy, { slots: { default: 'profile' } });
	expect(container.textContent).not.toContain('profile');
	await view.show(true);
	expect(container.textContent).toContain('profile');
	expect(view.disconnect).toHaveBeenCalledOnce();
});

test('keeps a failed poster playable without downloading video metadata', async () => {
	const video = { ...file(), type: 'video/mp4', thumbnailUrl: '/broken.jpg', isSensitive: false };
	const view = render(MkMediaVideo, { props: { video } });
	await fireEvent.error(view.container.querySelector('img')!);
	expect(view.container.querySelector('img, video')).toBeNull();
	await fireEvent.click(view.getByRole('button'));
	expect(view.emitted('mediaClick')).toHaveLength(1);
});

test('does not preload video sources inside a mixed grid', () => {
	const video = { ...file(), type: 'video/mp4', thumbnailUrl: null, isSensitive: false };
	const view = render(MkMediaVideo, { props: { video, cover: true } });
	expect(view.container.querySelector('video')).toBeNull();
});
