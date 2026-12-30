/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import MkRadios from '@/components/MkRadios.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkInput from '@/components/MkInput.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import MkCodeEditor from '@/components/MkCodeEditor.vue';
import MkSelect from '@/components/MkSelect.vue';
import { observedWidth } from '@/utility/observed-width.js';
import { popupMenu } from '@/os.js';

vi.mock('@/os.js', () => ({ popupMenu: vi.fn() }));
vi.mock('@/utility/autocomplete.js', () => ({ Autocomplete: class {} }));
vi.mock('@/utility/haptic.js', () => ({ haptic: vi.fn() }));
vi.mock('@/components/MkCode.core.vue', () => ({ default: { template: '<span/>' } }));
const global = { directives: { tooltip: {}, adaptiveBorder: {} } };

beforeEach(() => {
	vi.stubGlobal('ResizeObserver', class {
		observe() {}
		disconnect() {}
	});
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

test('text fields expose independent visible labels, hints and explicit overrides', () => {
	const view = render({
		components: { MkInput, MkTextarea, Mfm: { template: '<span/>' } },
		directives: { panel: {} },
		template: `<MkInput modelValue=""><template #label>Title</template><template #caption>Hint</template></MkInput>
			<MkTextarea modelValue=""><template #label>Body</template></MkTextarea>
			<MkInput modelValue="" ariaLabel="Search users" placeholder="Search"/>`,
	});
	const title = view.getByRole('textbox', { name: 'Title', description: 'Hint' });
	const body = view.getByRole('textbox', { name: 'Body' });
	expect(title.getAttribute('aria-labelledby')).not.toEqual(body.getAttribute('aria-labelledby'));
	expect(view.getByRole('textbox', { name: 'Search users' })).toBeTruthy();
});

test('Enter works on a numpad and virtual keyboard without submitting IME candidates', async () => {
	const enter = vi.fn();
	const view = render({
		components: { MkInput, MkTextarea, Mfm: { template: '<span/>' } },
		directives: { panel: {} },
		methods: { enter },
		template: '<MkInput modelValue="" @enter="enter"/><MkTextarea modelValue="" @enter="enter"/>',
	});
	for (const field of view.getAllByRole('textbox')) {
		enter.mockClear();
		await fireEvent.keyDown(field, { key: 'Enter', code: 'Enter', isComposing: true });
		await fireEvent.keyDown(field, { key: 'Process', code: 'Enter' });
		await fireEvent.keyDown(field, { key: 'Enter', code: 'NumpadEnter', keyCode: 229 });
		expect(enter).not.toHaveBeenCalled();
		for (const code of ['Enter', 'NumpadEnter', '']) {
			await fireEvent.keyDown(field, { key: 'Enter', code });
		}
		expect(enter).toHaveBeenCalledTimes(3);
	}
});

test('numpad Enter preserves code indentation and manual save without changing read-only text', async () => {
	const view = render(MkCodeEditor, { props: { modelValue: '  文字', manualSave: true, readonly: true }, global });
	const field = view.getByRole('textbox') as HTMLTextAreaElement;
	const save = view.getByRole('button') as HTMLButtonElement;
	const key = { key: 'Enter', code: 'NumpadEnter' };
	field.setSelectionRange(4, 4);
	await fireEvent.keyDown(field, key);
	expect(field.value).toBe('  文字');
	await view.rerender({ readonly: false });
	await fireEvent.keyDown(field, { ...key, isComposing: true });
	expect(field.value).toBe('  文字');
	expect(save.disabled).toBe(true);
	await fireEvent.keyDown(field, key);
	expect(field.value).toBe('  文字\n  ');
	expect(save.disabled).toBe(false);
	expect(view.emitted('update:modelValue')).toBeUndefined();
	await fireEvent.click(save);
	expect(view.emitted('update:modelValue')).toEqual([['  文字\n  ']]);
});

test('switch help is independently operable and cannot toggle the switch', async () => {
	const view = render(MkSwitch, { global, props: { modelValue: false, helpText: 'Help' }, slots: { label: 'Autoplay' } });
	await fireEvent.click(view.getByRole('button', { name: 'Help' }));
	expect(view.emitted('change')).toBeUndefined();
	await fireEvent.click(view.getByRole('switch', { name: 'Autoplay' }));
	expect(view.emitted('change')).toEqual([[true]]);
});

test('radio groups have their own native navigation and selection state', async () => {
	const props = { modelValue: 'a', options: [{ value: 'a', label: 'First' }, { value: 'b', label: 'Second' }] };
	const view = render(MkRadios, { props, global, slots: { label: 'Filter' } });
	const first = view.getByRole('radio', { name: 'First', checked: true });
	const second = view.getByRole('radio', { name: 'Second', checked: false });
	expect(view.getByRole('radiogroup', { name: 'Filter' })).toBeTruthy();
	expect(first.getAttribute('name')).toBe(second.getAttribute('name'));
	await fireEvent.click(second);
	expect(view.emitted('update:modelValue')).toEqual([['b']]);
	const other = render(MkRadios, { props, global });
	expect(other.container.querySelector('input')?.name).not.toEqual(first.getAttribute('name'));
});

test('select announces the visible value and only opens once on a keyboard action', async () => {
	const view = render(MkSelect, { global, props: { modelValue: 'a', items: [{ label: 'Today', value: 'a' }] }, slots: { label: 'Range' } });
	const button = view.getByRole('button', { name: 'Range Today', expanded: false });
	await fireEvent.keyDown(button, { key: 'ArrowDown' });
	await fireEvent.keyDown(button, { key: 'Enter' });
	expect(button.getAttribute('aria-expanded')).toBe('true');
	expect(popupMenu).toHaveBeenCalledTimes(1);
});

test('code fields allow reverse tabbing and never edit a read-only result', async () => {
	const view = render(MkTextarea, { props: { modelValue: 'text', code: true, readonly: true }, global });
	const field = view.getByRole('textbox') as HTMLTextAreaElement;
	field.setSelectionRange(0, 0);
	await fireEvent.keyDown(field, { key: 'Tab' });
	expect(field.value).toBe('text');
	await view.rerender({ readonly: false });
	await fireEvent.keyDown(field, { key: 'Tab', shiftKey: true });
	expect(field.value).toBe('text');
	await fireEvent.keyDown(field, { key: 'Tab' });
	expect(field.value).toBe('\ttext');
});

test('uses the border width even on browsers with contentRect only', () => {
	const target = document.createElement('div');
	Object.defineProperty(target, 'offsetWidth', { value: 410 });
	const legacy = { target, contentRect: new DOMRect(0, 0, 380, 32) } as unknown as ResizeObserverEntry;
	expect(observedWidth(legacy)).toBe(410);
	expect(observedWidth({ ...legacy, borderBoxSize: [] })).toBe(410);
	expect(observedWidth({ ...legacy, borderBoxSize: [{ inlineSize: 0, blockSize: 32 }] })).toBe(0);
});
