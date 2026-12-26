/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { defineComponent, inject, nextTick } from 'vue';
import MkStickyContainer from '@/components/global/MkStickyContainer.vue';
import { DI } from '@/di.js';

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

test('a removed header and footer release their offsets for nested sticky content before the next paint', async () => {
	const observers = new Map<HTMLElement, () => void>();
	vi.stubGlobal('ResizeObserver', class {
		constructor(private readonly update: () => void) {}
		observe(el: HTMLElement) {
			observers.set(el, this.update);
		}

		disconnect() {}
	});
	const Offsets = defineComponent({
		setup() {
			const top = inject(DI.currentStickyTop);
			const bottom = inject(DI.currentStickyBottom);
			return () => `${top?.value},${bottom?.value}`;
		},
	});
	const view = render(defineComponent({
		components: { MkStickyContainer, Offsets },
		template: `<main><MkStickyContainer>
			<template #header>Navigation</template>
			<MkStickyContainer><Offsets/></MkStickyContainer>
			<template #footer>Actions</template>
		</MkStickyContainer></main>`,
	}));
	const header = view.getByText('Navigation');
	const footer = view.getByText('Actions');
	const resize = observers.get(header)!;
	for (const [top, bottom] of [[54, 44], [0, 0]]) {
		Object.defineProperty(header, 'offsetHeight', { value: top, configurable: true });
		Object.defineProperty(footer, 'offsetHeight', { value: bottom, configurable: true });
		resize();
		await nextTick();
		expect(view.getByText(`${top},${bottom}`)).toBeTruthy();
		expect(header.nextElementSibling?.getAttribute('data-sticky-container-header-height')).toBe(String(top));
	}
});
