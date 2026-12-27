/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { nextTick } from 'vue';
import Rules from '@/pages/admin/server-rules.vue';
import { i18n } from '@/i18n.js';

const { menu, save } = vi.hoisted(() => ({ menu: vi.fn(), save: vi.fn() }));
vi.mock('@/instance.js', () => ({ instance: { serverRules: ['Alpha', 'Beta'] }, fetchInstance: vi.fn() }));
vi.mock('@/os.js', () => ({ popupMenu: menu, apiWithDialog: save }));
vi.mock('@/components/MkFolder.vue', () => ({ default: { template: '<section><slot/></section>' } }));
vi.mock('@/components/MkDraggable.vue', () => ({ default: {
	props: ['modelValue'],
	template: '<div v-for="(item,index) in modelValue" :key="item.id"><slot :item="item" :index="index"/></div>',
} }));
vi.mock('@/components/MkInput.vue', () => ({ default: {
	props: ['modelValue', 'ariaLabel'],
	template: '<input :value="modelValue" :aria-label="ariaLabel"/>',
} }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));

afterEach(cleanup);

test('rules can be reordered without dragging and only persisted by Save', async () => {
	const page = render(Rules, { global: { stubs: {
		SearchMarker: { template: '<main><slot/></main>' },
		SearchText: true,
	} } });
	const first = page.getByRole('button', { name: i18n.ts.sort + ' · 1' });
	await fireEvent.click(first);
	expect(menu).toHaveBeenCalledWith([null, expect.objectContaining({ text: i18n.ts._reviewUi.moveDown })], first);
	menu.mock.calls[0][0][1].action();
	await nextTick();
	expect((page.getByRole('textbox', { name: i18n.ts.serverRules + ' 1' }) as HTMLInputElement).value).toBe('Beta');
	expect(first.getAttribute('aria-label')).toBe(i18n.ts.sort + ' · 2');
	expect(save).not.toHaveBeenCalled();
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.save }));
	expect(save).toHaveBeenCalledWith('admin/update-meta', { serverRules: ['Beta', 'Alpha'] });
});
