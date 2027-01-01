/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { defineComponent, h, nextTick, ref, toHandlers } from 'vue';
import { preferState } from '../setup.unit.js';
import MkDialog from '@/components/MkDialog.vue';
import MkMenu from '@/components/MkMenu.vue';
import MkModalWindow from '@/components/MkModalWindow.vue';
import { hotkeyDirective } from '@/directives/hotkey.js';
import { i18n } from '@/i18n.js';
import { confirm, inputText, popups, popupMenu } from '@/os.js';

const global = {
	directives: { hotkey: hotkeyDirective },
	stubs: { MkA: true, Mfm: true, MkSystemIcon: true, MkLoading: true, MkAvatar: true, MkEllipsis: true, MkUserName: true, transition: false },
};
const opener = window.document.createElement('button');
const originalMenuStyle = preferState.menuStyle;
const originalAnimation = preferState.animation;

function renderPopups() {
	return render(defineComponent({
		setup: () => () => h('div', popups.value.map(p => h(p.component, { key: p.id, ...p.props, ...toHandlers(p.events) }))),
	}), { global });
}

beforeEach(() => {
	preferState.menuStyle = 'popup';
	window.document.body.append(opener);
	opener.focus();
});

afterEach(() => {
	cleanup();
	opener.remove();
	popups.value = [];
	preferState.menuStyle = originalMenuStyle;
	preferState.animation = originalAnimation;
	vi.restoreAllMocks();
});

describe('popup menu focus and dismissal', () => {
	test.each(['Enter', 'ArrowRight', ' '])('opens a submenu with %s and returns focus one level at a time', async key => {
		const action = vi.fn();
		const view = render(MkMenu, {
			props: { items: [{ type: 'parent', text: 'Share', children: [{ text: 'Copy', action }] }] },
			global,
		});
		await nextTick();
		const share = view.getByRole('menuitem', { name: 'Share' });
		share.focus();
		await fireEvent.keyDown(share, { key });
		const copy = await view.findByRole('menuitem', { name: 'Copy' });
		await waitFor(() => expect(window.document.activeElement).toBe(copy));
		expect(share.getAttribute('aria-expanded')).toBe('true');
		await fireEvent.keyDown(copy, { key: 'Escape' });
		await nextTick();
		expect(window.document.activeElement).toBe(share);
		expect(view.queryByText('Copy')).toBeNull();
		expect(share.getAttribute('aria-expanded')).toBe('false');
		expect(view.emitted('close')).toBeUndefined();
		await fireEvent.keyDown(share, { key: 'Escape' });
		expect(view.emitted('close')).toEqual([[false]]);
		expect(action).not.toHaveBeenCalled();
	});

	test('leaves mouse hover focus in place, supports keyboard selection and returns with Left', async () => {
		const view = render(MkMenu, {
			props: { items: [{ type: 'radio', text: 'Sort', ref: ref('date'), options: [{ label: 'Date', value: 'date' }] }] },
			global,
		});
		await nextTick();
		const sort = view.getByRole('menuitem', { name: 'Sort' });
		sort.focus();
		await fireEvent.mouseEnter(sort);
		await view.findByRole('menuitemradio');
		expect(window.document.activeElement).toBe(sort);
		await fireEvent.keyDown(sort, { key: 'ArrowRight' });
		const choice = await view.findByRole('menuitemradio');
		await waitFor(() => expect(window.document.activeElement).toBe(choice));
		await fireEvent.keyDown(choice, { key: 'ArrowLeft' });
		expect(window.document.activeElement).toBe(sort);
		expect(view.queryByRole('menuitemradio')).toBeNull();
	});

	test('keyboard navigation distinguishes actions from close, disabled and pending options', async () => {
		const view = render(MkMenu, {
			props: {
				menuTitle: 'Actions',
				items: [
					{ type: 'label', text: 'Section' },
					{ text: 'First', action: vi.fn() },
					{ type: 'divider' },
					{ type: 'radio', text: 'Sort', ref: ref('date'), options: [], disabled: true },
					new Promise<never>(() => {}),
					{ text: 'Last', action: vi.fn() },
				],
			},
			global,
		});
		await nextTick();
		expect(view.getByRole('separator').hasAttribute('tabindex')).toBe(false);
		const first = view.getByRole('menuitem', { name: 'First' });
		const last = view.getByRole('menuitem', { name: 'Last' });
		const close = view.getByRole('button', { name: i18n.ts.close });
		first.focus();
		for (const [key, target, shiftKey = false] of [
			['ArrowDown', last], ['ArrowDown', first], ['End', last], ['Home', first],
			['Tab', close, true], ['Tab', last, true], ['Tab', close], ['Tab', first],
		] as const) {
			await fireEvent.keyDown(window.document.activeElement!, { key, shiftKey });
			expect(window.document.activeElement).toBe(target);
		}
	});

	test('a dismissed mobile submenu releases both popups and resolves the parent once', async () => {
		preferState.menuStyle = 'drawer';
		const view = renderPopups();
		const onClosing = vi.fn();
		const onClosed = vi.fn();
		const done = popupMenu([{ type: 'parent', text: 'Share', children: [{ text: 'Copy', action: vi.fn() }] }], opener, { onClosing, onClosed });
		await fireEvent.click(await view.findByRole('menuitem', { name: 'Share' }));
		await view.findByRole('menuitem', { name: 'Copy' });
		await fireEvent.click(view.getByRole('button', { name: i18n.ts.close }));
		await waitFor(() => expect(popups.value.length).toBe(0));
		await done;
		expect(onClosing).toHaveBeenCalledTimes(1);
		expect(onClosed).toHaveBeenCalledTimes(1);
		expect(window.document.activeElement).toBe(opener);
	});

	test('Escape first dismisses a hovered flyout, then returns to the original button', async () => {
		const view = renderPopups();
		const done = popupMenu([{ type: 'parent', text: 'Share', children: [{ text: 'Copy', action: vi.fn() }] }], opener);
		const share = await view.findByRole('menuitem', { name: 'Share' });
		await fireEvent.mouseEnter(share);
		await view.findByRole('menuitem', { name: 'Copy' });
		await fireEvent.keyDown(window.document.activeElement!, { key: 'Escape' });
		expect(view.queryByText('Copy')).toBeNull();
		expect(window.document.activeElement).toBe(share);
		await fireEvent.keyDown(share, { key: 'Escape' });
		await done;
		expect(window.document.activeElement).toBe(opener);
	});

	test('a menu dismissed via the backdrop does not steal focus during the exit animation', async () => {
		preferState.animation = true;
		const view = renderPopups();
		const done = popupMenu([{ text: 'Share', action: vi.fn() }], opener);
		const share = await view.findByRole('menuitem', { name: 'Share' });
		share.focus();
		// WebKit's default mousedown action would blur the freshly restored opener.
		const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
		await fireEvent(view.getByTestId('bg'), press);
		expect(press.defaultPrevented).toBe(true);
		await nextTick();
		await nextTick();
		expect(window.document.activeElement).toBe(opener);
		await done;
		expect(window.document.activeElement).toBe(opener);
	});
});

test.each([false, true])('dialog loops both ways, ignores IME Escape and restores the opener (auth %s)', async auth => {
	vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
	const view = render(defineComponent({
		components: { MkModalWindow },
		setup: () => ({ auth }),
		template: '<MkModalWindow ref="modal" :auth="auth" @esc="$refs.modal.close()"><template #header>Options</template><input /><button disabled>Off</button><button>Done</button></MkModalWindow>',
	}), { global });
	await nextTick();
	for (const el of view.container.querySelectorAll<HTMLElement>('button, input')) el.style.visibility = 'visible';
	const first = view.getByTestId('modal-window-close');
	const last = view.getByText('Done');
	const field = view.getByRole('textbox');
	first.focus();
	await fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
	expect(window.document.activeElement).toBe(last);
	await fireEvent.keyDown(last, { key: 'Tab' });
	expect(window.document.activeElement).toBe(first);
	await fireEvent.keyDown(first, { key: 'Tab' });
	expect(window.document.activeElement).toBe(field);
	await fireEvent.keyDown(field, { key: 'Tab' });
	expect(window.document.activeElement).toBe(last);
	await fireEvent.keyDown(last, { key: 'Tab', shiftKey: true });
	expect(window.document.activeElement).toBe(field);
	await fireEvent.keyDown(field, { key: 'Escape', isComposing: true });
	expect(window.document.activeElement).toBe(field);
	await fireEvent.keyDown(field, { key: 'Escape', repeat: true });
	expect(window.document.activeElement).toBe(field);
	await fireEvent.keyDown(field, { key: 'Escape' });
	await waitFor(() => expect(window.document.activeElement).toBe(opener));
});

test('a prompt traps focus while the submit button is disabled, then restores its opener', async () => {
	vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
	const view = render(MkDialog, {
		props: { title: 'Rename', text: 'Choose a name', plainText: true, input: { default: null, minLength: 2 } },
		global,
	});
	await nextTick();
	const dialog = view.getByRole('dialog', { name: 'Rename' });
	expect(dialog.getAttribute('aria-modal')).toBe('true');
	expect(dialog.getAttribute('aria-describedby')).toBe(view.getByText('Choose a name').parentElement?.id);
	for (const el of dialog.querySelectorAll<HTMLElement>('button, input')) el.style.visibility = 'visible';
	const field = view.getByLabelText('Rename', { selector: 'input' });
	const cancel = view.getByTestId('modal-dialog-cancel');
	field.focus();
	await fireEvent.keyDown(field, { key: 'Enter' });
	expect(view.emitted('done')).toBeUndefined();
	await fireEvent.keyDown(field, { key: 'Tab', shiftKey: true });
	expect(window.document.activeElement).toBe(cancel);
	await fireEvent.keyDown(cancel, { key: 'Tab' });
	expect(window.document.activeElement).toBe(field);
	await fireEvent.keyDown(field, { key: 'Escape', repeat: true });
	expect(window.document.activeElement).toBe(field);
	await fireEvent.keyDown(field, { key: 'Escape' });
	await waitFor(() => expect(window.document.activeElement).toBe(opener));
	expect(view.emitted('done')).toEqual([[{ canceled: true, result: undefined }]]);
});

test('only the frontmost dialog handles Escape, restoring the previous control each time', async () => {
	const first = render(MkDialog, { props: { title: 'First' }, global });
	await nextTick();
	const firstOk = first.getByTestId('modal-dialog-ok');
	firstOk.focus();
	const second = render(MkDialog, { props: { title: 'Second', showCancelButton: true, danger: true }, global });
	await nextTick();
	const cancel = second.getByTestId('modal-dialog-cancel');
	expect(window.document.activeElement).toBe(cancel);
	await fireEvent.keyDown(cancel, { key: 'Escape', isComposing: true });
	await fireEvent.keyDown(cancel, { key: 'Escape', repeat: true });
	expect(second.emitted('done')).toBeUndefined();
	await fireEvent.keyDown(cancel, { key: 'Escape' });
	await waitFor(() => expect(window.document.activeElement).toBe(firstOk));
	expect(first.emitted('done')).toBeUndefined();
	await fireEvent.keyDown(firstOk, { key: 'Escape' });
	await waitFor(() => expect(window.document.activeElement).toBe(opener));
});

test('confirmation opened by a menu returns to the original button after the menu goes away', async () => {
	const view = renderPopups();
	const done = popupMenu([{ text: 'Remove', action: () => {
		void confirm({ type: 'warning', title: 'Delete file?', danger: true });
	} }], opener);
	const remove = await view.findByRole('menuitem', { name: 'Remove' });
	remove.focus();
	await fireEvent.click(remove);
	const cancel = await view.findByTestId('modal-dialog-cancel');
	await done;
	expect(window.document.activeElement).toBe(cancel);
	await fireEvent.keyDown(cancel, { key: 'Escape' });
	await waitFor(() => expect(window.document.activeElement).toBe(opener));
});

test('Tab keeps the editing host in sequence and treats each radio group as one stop', async () => {
	vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
	const view = render(defineComponent({
		components: { MkModalWindow },
		template: `<MkModalWindow :withCloseButton="false">
			<button>Back</button>
			<div role="textbox" contenteditable="true"></div>
			<input type="radio" name="color" checked>
			<input type="radio" name="color">
		</MkModalWindow>`,
	}), { global });
	await nextTick();
	for (const el of view.container.querySelectorAll<HTMLElement>('button, input, [contenteditable]')) el.style.visibility = 'visible';
	const first = view.getByText('Back');
	const editor = view.getByRole('textbox');
	const [checked, unchecked] = view.getAllByRole('radio') as HTMLInputElement[];
	checked.focus();
	await fireEvent.keyDown(checked, { key: 'Tab' });
	expect(window.document.activeElement).toBe(first);
	checked.checked = false;
	await fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
	expect(window.document.activeElement).toBe(unchecked);
	unchecked.focus();
	await fireEvent.keyDown(unchecked, { key: 'Tab' });
	expect(window.document.activeElement).toBe(first);
	checked.disabled = true;
	unchecked.disabled = true;
	// happy-dom has no browser default editing-host tab stop.
	Object.defineProperty(editor, 'isContentEditable', { value: true });
	await fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
	expect(window.document.activeElement).toBe(editor);
	await fireEvent.keyDown(editor, { key: 'Tab' });
	expect(window.document.activeElement).toBe(first);
});

test('Tab allows the browser to traverse native date fields within the dialog', async () => {
	vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
	const view = render(defineComponent({
		components: { MkModalWindow },
		template: '<MkModalWindow><input type="date" /><button>Done</button></MkModalWindow>',
	}), { global });
	await nextTick();
	for (const el of view.container.querySelectorAll<HTMLElement>('button, input')) el.style.visibility = 'visible';
	const date = view.container.querySelector<HTMLInputElement>('input[type=date]')!;
	date.focus();
	for (const shiftKey of [false, true]) {
		const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, shiftKey });
		await fireEvent(date, tab);
		expect(tab.defaultPrevented).toBe(false);
	}
});

test('dialog follows the keyboard viewport and resets when zoomed or restored', async () => {
	const viewport = Object.assign(new window.EventTarget(), { height: 649, offsetTop: 35, scale: 1 });
	vi.stubGlobal('innerHeight', 1180);
	vi.stubGlobal('visualViewport', viewport);
	try {
		const view = render(MkModalWindow, { global });
		await nextTick();
		const panel = view.getByTestId('bg').nextElementSibling as HTMLElement;
		expect(panel.style.top).toBe('35px');
		expect(panel.style.height).toBe('649px');
		viewport.offsetTop = 76;
		viewport.dispatchEvent(new window.Event('scroll'));
		await nextTick();
		expect(panel.style.top).toBe('76px');
		for (const [scale, height, expected] of [[2, 400, ''], [1, 0, ''], [1, 580, '580px'], [1, 1180, '']] as const) {
			Object.assign(viewport, { scale, height });
			viewport.dispatchEvent(new window.Event('resize'));
			await nextTick();
			expect(panel.style.height).toBe(expected);
		}
		view.unmount();
	} finally {
		vi.unstubAllGlobals();
	}
});

test('repeated openings share a single anchored menu, then a later click can reopen it', async () => {
	const view = renderPopups();
	const action = vi.fn();
	const open = () => popupMenu([{ text: 'Share', action }], opener);
	const first = open();
	expect(open()).toBe(first);
	const item = await view.findByRole('menuitem', { name: 'Share' });
	item.click();
	item.click();
	expect(action).toHaveBeenCalledTimes(1);
	await first;
	const second = open();
	expect(second).not.toBe(first);
	(await view.findByRole('menuitem', { name: 'Share' })).click();
	await second;
	expect(action).toHaveBeenCalledTimes(2);
});

test('double confirmation during dialog dismissal emits only one result', async () => {
	const view = render(MkDialog, { props: { title: 'Continue?' }, global });
	const ok = await view.findByTestId('modal-dialog-ok');
	ok.click();
	ok.click();
	expect(view.emitted('done')).toHaveLength(1);
});

test('revoking access cancels pending and visible lookups and releases the trigger for later use', async () => {
	const view = renderPopups();
	const early = new AbortController();
	const open = (signal?: AbortSignal) => popupMenu([{ text: 'Lookup', action: vi.fn() }], opener, { signal });
	const pending = open(early.signal);
	early.abort();
	await pending;
	expect(popups.value).toHaveLength(0);
	const active = new AbortController();
	const visible = open(active.signal);
	await view.findByRole('menuitem', { name: 'Lookup' });
	active.abort();
	await visible;
	await waitFor(() => expect(popups.value).toHaveLength(0));
	const dialog = new AbortController();
	const prompt = inputText({ title: 'Query', signal: dialog.signal });
	await view.findByRole('textbox', { name: 'Query' });
	dialog.abort();
	expect(await prompt).toEqual({ canceled: true, result: undefined });
	await waitFor(() => expect(popups.value).toHaveLength(0));
	const reopened = open();
	(await view.findByRole('menuitem', { name: 'Lookup' })).click();
	await reopened;
});
