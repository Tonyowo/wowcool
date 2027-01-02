/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, describe, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { defineComponent, nextTick, ref, shallowRef } from 'vue';
import { parse } from 'mfm-js';
import { preferState } from '../setup.unit.js';
import { useComposerEmoji } from '@/composables/use-composer-emoji.js';

const customEmoji = vi.hoisted(() => ({
	name: 'miku',
	url: 'https://example.com/miku.webp',
}));

vi.mock('@/custom-emojis.js', () => {
	const customEmojis = shallowRef([customEmoji]);
	const customEmojisMap = new Map([[customEmoji.name, customEmoji]]);

	return {
		customEmojis,
		customEmojisMap,
	};
});

vi.mock('@/utility/media-proxy.js', () => ({
	getProxiedImageUrl: (url: string) => url,
	getStaticImageUrl: (url: string) => url,
}));

describe('MkPostFormTextEditor', () => {
	afterEach(() => {
		cleanup();
		preferState.emojiStyle = undefined;
	});

	test('leaves candidate navigation and confirmation to the IME even when isComposing is missing', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '你好' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		editor.dispatchEvent(new CompositionEvent('compositionstart'));
		for (const key of ['Enter', 'Escape', 'ArrowLeft', 'ArrowRight']) {
			assert.isTrue(editor.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true })));
		}
		assert.isTrue(editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertParagraph', isComposing: true, cancelable: true })));
		editor.dispatchEvent(new CompositionEvent('compositionend'));
		const confirm = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
		Object.defineProperty(confirm, 'keyCode', { value: 229 });
		assert.isTrue(editor.dispatchEvent(confirm));
		await nextTick();
		assert.isUndefined(view.emitted().keydown);
		assert.deepEqual(view.emitted()['update:modelValue'], [['你好']]);
	});

	test('suppresses a trailing IME confirmation but releases shortcuts without keyup', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '你好:miku:' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		editor.dispatchEvent(new CompositionEvent('compositionstart'));
		editor.dispatchEvent(new CompositionEvent('compositionend'));
		const enter = () => editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true }));
		enter();
		assert.isFalse(editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertLineBreak', cancelable: true })));
		assert.isUndefined(view.emitted().keydown);
		assert.deepEqual(view.emitted()['update:modelValue'], [['你好:miku:']]);
		await new Promise(resolve => window.setTimeout(resolve, 0));
		enter();
		assert.lengthOf(view.emitted().keydown, 1);
	});

	test('keeps the final text and releases shortcuts when blur ends input without compositionend', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '今天' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		editor.dispatchEvent(new CompositionEvent('compositionstart'));
		editor.textContent = '今天晴天';
		editor.blur();
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'], [['今天晴天']]);
		editor.focus();
		editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true }));
		assert.lengthOf(view.emitted().keydown, 1);
	});

	test('keeps a writable caret at a new line before custom and unicode emoji', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		for (const emoji of [':miku:', '😀']) {
			const view = render(Editor, { props: { modelValue: '中文' + emoji } });
			const editor = view.getByRole('textbox');
			editor.focus();
			window.getSelection()!.collapse(editor.firstChild, 2);
			editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
			await nextTick();
			const anchor = editor.querySelector('[data-raw]')!.previousSibling!;
			assert.strictEqual(window.getSelection()!.anchorNode, anchor.firstChild);
			assert.strictEqual(window.getSelection()!.anchorOffset, 1);
			editor.dispatchEvent(new CompositionEvent('compositionstart'));
			anchor.firstChild!.textContent += '你好';
			editor.dispatchEvent(new CompositionEvent('compositionend'));
			assert.deepEqual(view.emitted()['update:modelValue'].at(-1), ['中文\n你好' + emoji]);
			view.unmount();
		}
	});

	test('preserves the selected range when a touch toolbar takes focus before click', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<InstanceType<typeof Editor> | null>(null);
		const view = render(defineComponent({
			components: { Editor },
			setup: () => ({ editorRef }),
			template: '<Editor ref="editorRef" modelValue="今天晴天！" />',
		}));
		const editor = view.getByRole('textbox');
		editor.focus();
		editorRef.value!.setSelectionRange(2, 4);
		editor.blur();
		window.getSelection()!.collapse(editor, 0);
		assert.deepEqual(editorRef.value!.getSelectionRange(), { start: 2, end: 4 });
	});

	test('keeps canonical work links intact as single tokens and leaves external links editable', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const path = '/works/09cfa81e-7b92-40ac-bb81-706320a70182';
		const local = '[星际穿越](' + window.location.origin + path + ')';
		const external = '[other](https://other.example' + path + ')';
		const view = render(Editor, { props: { modelValue: local + ' ' + external } });
		const editor = view.getByRole('textbox');
		const card = editor.querySelector('[data-raw]');
		assert.equal(card?.getAttribute('data-raw'), local);
		assert.equal(card?.textContent, '《星际穿越》');
		assert.include(editor.textContent, external);
	});

	test('a tap on text beside a wide work link does not jump to the link boundary', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const link = '[钢之炼金术师](' + window.location.origin + '/works/09cfa81e-7b92-40ac-bb81-706320a70182)';
		const view = render(Editor, { props: { modelValue: link + '我很喜欢' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		const card = editor.querySelector('[data-raw]')!;
		card.getClientRects = () => [new DOMRect(0, 0, 160, 24)] as unknown as DOMRectList;
		const point = { clientX: 192, clientY: 10, button: 0 };
		editor.dispatchEvent(new MouseEvent('pointerdown', point));
		window.getSelection()!.collapse(editor.lastChild, 2);
		editor.dispatchEvent(new MouseEvent('pointerup', point));
		editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
		assert.deepEqual(view.emitted()['update:modelValue'], [[link + '我很\n喜欢']]);
	});

	test.each(['ABC', '2026', '中文', ' ABC', '_'])('picker emoji render in both the composer and MFM before %s', async suffix => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<InstanceType<typeof Editor> | null>(null);
		const text = ref('你好' + suffix);
		let panel: ReturnType<typeof useComposerEmoji>;
		const view = render(defineComponent({
			components: { Editor },
			setup() {
				panel = useComposerEmoji(editorRef, text);
				return { editorRef, text };
			},
			template: '<Editor ref="editorRef" v-model="text" />',
		}));
		const editor = view.getByRole('textbox');
		editor.focus();
		editorRef.value!.setSelectionRange(2, 2);
		panel!.toggleEmoji();
		panel!.chooseEmoji(':miku:');
		panel!.chooseEmoji(':miku:');
		await nextTick();
		await nextTick();
		panel!.dismissEmoji();
		const trailing = ['ABC', '2026'].includes(suffix) ? '\u2060' + suffix : suffix;
		assert.equal(text.value, '你好:miku::miku:' + trailing);
		assert.lengthOf(editor.querySelectorAll('[data-editor-token="customEmoji"]'), 2);
		assert.lengthOf(parse(text.value).filter(token => token.type === 'emojiCode'), 2);
		for (const expected of ['你好:miku:' + trailing, '你好' + suffix]) {
			editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true }));
			await nextTick();
			assert.equal(text.value, expected);
		}
	});

	test.each([
		[':miku:', 'abc', ':miku:\u2060abc😄'],
		[':miku:\u2060ABC', '中', ':miku:中😄ABC'],
	])('inserts at the committed caret when the picker interrupts composition in %s', async (initial, typed, expected) => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<InstanceType<typeof Editor> | null>(null);
		const text = ref(initial);
		let panel: ReturnType<typeof useComposerEmoji>;
		const view = render(defineComponent({
			components: { Editor },
			setup: () => {
				panel = useComposerEmoji(editorRef, text);
				return { editorRef, text };
			},
			template: '<Editor ref="editorRef" v-model="text" />',
		}));
		view.getByRole('textbox').focus();
		const el = view.getByRole('textbox');
		el.dispatchEvent(new CompositionEvent('compositionstart'));
		const anchor = el.querySelector('[data-raw] + [data-caret-anchor]')!.firstChild!;
		anchor.textContent += typed;
		window.getSelection()!.collapse(anchor, 1 + typed.length);
		panel!.toggleEmoji();
		panel!.chooseEmoji('😄');
		await nextTick();
		assert.equal(text.value, expected);
	});

	test.each(['', 'ABC'])('a picked numeric keycap after an emoji preserves it before %s', async suffix => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<InstanceType<typeof Editor> | null>(null);
		const text = ref(suffix);
		let panel: ReturnType<typeof useComposerEmoji>;
		const view = render(defineComponent({
			components: { Editor },
			setup: () => {
				panel = useComposerEmoji(editorRef, text);
				return { editorRef, text };
			},
			template: '<Editor ref="editorRef" v-model="text" />',
		}));
		view.getByRole('textbox').focus();
		editorRef.value!.setSelectionRange(0, 0);
		panel!.toggleEmoji();
		panel!.chooseEmoji(':miku:');
		panel!.chooseEmoji('1️⃣');
		await nextTick();
		await nextTick();
		panel!.dismissEmoji();
		assert.equal(text.value, ':miku:\u20601️⃣' + suffix);
		assert.equal(parse(text.value)[0].type, 'emojiCode');
	});

	test('treats a restored joiner as part of the emoji for arrows and deletion', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<InstanceType<typeof Editor> | null>(null);
		const text = ref(':miku:\u2060A1');
		const view = render(defineComponent({
			components: { Editor },
			setup: () => ({ editorRef, text }),
			template: '<Editor ref="editorRef" v-model="text" />',
		}));
		const el = view.getByRole('textbox');
		el.focus();
		editorRef.value!.setSelectionRange(0, 0);
		el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
		assert.deepEqual(editorRef.value!.getSelectionRange(), { start: 7, end: 7 });
		assert.equal(el.querySelector('img')!.alt, ':miku:');
		el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true }));
		await nextTick();
		assert.equal(text.value, 'A1');
	});

	test.each(['ABC', '2027', 'x1Y', '1️⃣', '中文', '😀', ' '])('preserves a rendered emoji when typing %s after it', async suffix => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: ':miku:' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.collapse(editor.lastChild!.firstChild, 1);
		const type = (data: string) => editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, cancelable: true }));
		assert.isFalse(type(suffix));
		await nextTick();
		const expected = ':miku:' + (/^[a-zA-Z0-9]/.test(suffix) ? '\u2060' : '') + suffix;
		assert.deepEqual(view.emitted()['update:modelValue'], [[expected]]);
		assert.lengthOf(editor.querySelectorAll('[data-editor-token="customEmoji"]'), 1);
		assert.equal(parse(expected)[0].type, 'emojiCode');
		editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
		assert.deepEqual(view.emitted()['update:modelValue'].at(-1), [expected + '\n']);
	});

	test('normalizes committed composition text only after the IME has finished', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: ':miku:' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		editor.dispatchEvent(new CompositionEvent('compositionstart'));
		const anchor = editor.lastChild!.firstChild!;
		anchor.textContent += 'abc';
		window.getSelection()!.collapse(anchor, 4);
		editor.dispatchEvent(new InputEvent('input', { isComposing: true }));
		assert.isUndefined(view.emitted()['update:modelValue']);
		editor.dispatchEvent(new CompositionEvent('compositionend'));
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'], [[':miku:\u2060abc']]);
		assert.lengthOf(editor.querySelectorAll('[data-editor-token="customEmoji"]'), 1);
	});

	test.each(['', '正文', ':miku:', '😀', '正文\n'])('backspacing the last empty line restores %s', async prefix => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: prefix + '\n' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.collapse(editor.lastChild!.firstChild, 1);
		const backspace = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true });
		editor.dispatchEvent(backspace);
		assert.isTrue(backspace.defaultPrevented);
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'], [[prefix]]);
	});

	test.each([':miku:', '😀'])('backspacing the last character before %s leaves no phantom newline', async token => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '好' + token } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.collapse(editor.firstChild, 1);
		const backspace = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true });
		editor.dispatchEvent(backspace);
		assert.isTrue(backspace.defaultPrevented);
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'], [[token]]);
		assert.equal(window.getSelection()!.anchorNode, editor.firstChild!.firstChild);
		editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentForward', cancelable: true }));
		assert.deepEqual(view.emitted()['update:modelValue'].at(-1), ['']);
	});

	test('removing the last character and newline joins the lines without a placeholder break', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '正文\n字' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.collapse(editor.firstChild, 4);
		for (const text of ['正文\n', '正文']) {
			editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true }));
			await nextTick();
			assert.deepEqual(view.emitted()['update:modelValue'].at(-1), [text]);
		}
	});

	test('forward delete joins an emoji to a number without invalidating the shortcode', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: ':miku:\n123' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.collapse(editor.lastChild, 0);
		editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentForward', cancelable: true }));
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'], [[':miku:\u2060123']]);
		assert.lengthOf(editor.querySelectorAll('img'), 1);
	});

	test.each([
		['a', ':miku:\u2060aABC'],
		['中', ':miku:中ABC'],
		['\n', ':miku:\nABC'],
		[' ', ':miku: ABC'],
	])('moves the picker separator when inserting %s at the caret before ASCII', async (value, expected) => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<InstanceType<typeof Editor> | null>(null);
		const text = ref('ABC');
		const view = render(defineComponent({
			components: { Editor },
			setup: () => ({ editorRef, text }),
			template: '<Editor ref="editorRef" v-model="text" />',
		}));
		view.getByRole('textbox').focus();
		const editor = editorRef.value!;
		editor.getAutocompleteTarget().applyTextUpdate!(':miku:ABC', 6);
		await nextTick();
		assert.equal(text.value, ':miku:\u2060ABC');
		editor.replaceSelection(value);
		await nextTick();
		assert.equal(text.value, expected);
		assert.equal(parse(text.value)[0].type, 'emojiCode');
	});

	test('replacing all text preserves pasted literals and spaces, even with a matching prefix', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: ':miku:' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.collapse(editor.lastChild!.firstChild, 1);
		editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'A', cancelable: true }));
		await nextTick();
		for (const text of [':miku: 中文', ':miku:ABC']) {
			window.getSelection()!.selectAllChildren(editor);
			const paste = new Event('paste', { cancelable: true });
			Object.defineProperty(paste, 'clipboardData', { value: { getData: () => text } });
			editor.dispatchEvent(paste);
			await nextTick();
			assert.deepEqual(view.emitted()['update:modelValue'].at(-1), [text]);
		}
	});

	test('a paste with no plain text never clears the selected text or emoji', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '你好:miku:😀' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.selectAllChildren(editor);
		const paste = new Event('paste', { cancelable: true });
		Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '' } });
		editor.dispatchEvent(paste);
		assert.isTrue(paste.defaultPrevented);
		assert.isUndefined(view.emitted()['update:modelValue']);
	});

	test('leaves a selection intact if the clipboard is unavailable during cut', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '中文😀' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.selectAllChildren(editor);
		const cut = new Event('cut', { cancelable: true });
		editor.dispatchEvent(cut);
		assert.isTrue(cut.defaultPrevented);
		assert.isUndefined(view.emitted()['update:modelValue']);
	});

	test('uses the keyboard replacement text from dataTransfer for a selection containing tokens', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '旧文:miku:' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.selectAllChildren(editor);
		const replace = new InputEvent('beforeinput', { inputType: 'insertReplacementText', cancelable: true });
		Object.defineProperty(replace, 'dataTransfer', { value: { getData: () => '新文🌱' } });
		editor.dispatchEvent(replace);
		assert.isTrue(replace.defaultPrevented);
		assert.deepEqual(view.emitted()['update:modelValue'], [['新文🌱']]);
	});

	test('lets the browser finish a noncancelable replacement and commits its input once', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '之前:miku:' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.selectAllChildren(editor);
		editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertReplacementText', data: '现在', cancelable: false }));
		assert.isUndefined(view.emitted()['update:modelValue']);
		editor.textContent = '现在';
		editor.dispatchEvent(new InputEvent('input'));
		assert.deepEqual(view.emitted()['update:modelValue'], [['现在']]);
	});

	test.each(['ArrowLeft', 'ArrowRight'])('%s moves by whole characters before inserting a newline', async key => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '𠮷e\u0301:miku:' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.collapse(editor.firstChild, key === 'ArrowLeft' ? 4 : 0);
		editor.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
		editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
		assert.deepEqual(view.emitted()['update:modelValue'], [['𠮷\ne\u0301:miku:']]);
	});

	test('round-trips native block offsets before the next render', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<InstanceType<typeof MkPostFormTextEditor> | null>(null);
		const view = render(defineComponent({
			components: { MkPostFormTextEditor },
			setup: () => ({ editorRef }),
			template: '<MkPostFormTextEditor ref="editorRef" modelValue="" />',
		}));
		const editor = view.getByRole('textbox');
		editor.focus();
		editor.innerHTML = 'a<div>bc</div><div><br></div><p>d</p>';
		for (let i = 0; i <= 'a\nbc\n\nd'.length; i++) {
			editorRef.value!.setSelectionRange(i, i);
			assert.deepEqual(editorRef.value!.getSelectionRange(), { start: i, end: i });
		}
	});

	test('preserves native paragraph breaks, blank lines and caret offsets', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(MkPostFormTextEditor, { props: { modelValue: '' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		editor.innerHTML = '中文<div><br></div><div>ゲーム</div><p>末行</p>';
		window.getSelection()!.collapse(editor.lastChild!.firstChild, 1);
		editor.dispatchEvent(new InputEvent('input'));
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'], [['中文\n\nゲーム\n末行']]);
		editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'][1], ['中文\n\nゲーム\n末\n行']);
	});

	test('clearing the editor does not count a browser placeholder as an extra newline', async () => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(Editor, { props: { modelValue: '正文' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		editor.innerHTML = '<br>';
		editor.dispatchEvent(new InputEvent('input'));
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'], [['']]);
	});

	test('keeps a caret on the last empty line without serializing the placeholder', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const view = render(MkPostFormTextEditor, { props: { modelValue: '中文' } });
		const editor = view.getByRole('textbox');
		editor.focus();
		window.getSelection()!.collapse(editor.firstChild, 2);
		editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
		await nextTick();
		assert.strictEqual(editor.lastElementChild?.getAttribute('data-caret-anchor'), 'true');
		editor.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertLineBreak', cancelable: true }));
		await nextTick();
		assert.deepEqual(view.emitted()['update:modelValue'], [['中文\n'], ['中文\n\n']]);
	});

	test('restores the caret to a text anchor after a trailing custom emoji', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<{ setSelectionRange: (start: number, end: number) => void } | null>(null);
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			setup() {
				return {
					editorRef,
				};
			},
			template: '<MkPostFormTextEditor ref="editorRef" modelValue=":miku:" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		const trailing = editor.querySelector('[data-raw] + [data-caret-anchor]')!;
		assert.strictEqual(trailing.textContent, '\u200b');

		assert.exists(editorRef.value);
		editorRef.value!.setSelectionRange(':miku:'.length, ':miku:'.length);

		const selection = window.getSelection();
		assert.exists(selection);
		assert.strictEqual(selection!.anchorNode, trailing.firstChild);
		assert.instanceOf(selection!.anchorNode, Text);
		assert.strictEqual(selection!.anchorNode?.textContent, '\u200b');
		assert.strictEqual(selection!.anchorOffset, 1);
	});

	test.each(['😀', ':miku:'])('keeps a text caret before a leading %s without changing the message', async token => {
		const { default: Editor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<InstanceType<typeof Editor> | null>(null);
		const text = ref(token);
		const view = render(defineComponent({
			components: { Editor },
			setup: () => ({ editorRef, text }),
			template: '<Editor ref="editorRef" v-model="text" />',
		}));
		const editor = view.getByRole('textbox');
		editor.focus();
		editorRef.value!.setSelectionRange(token.length, token.length);
		editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }));
		const start = editor.querySelector('[data-raw]')!.previousSibling!.firstChild!;
		assert.instanceOf(start, Text);
		assert.equal(window.getSelection()!.anchorNode, start);
		assert.deepEqual(editorRef.value!.getSelectionRange(), { start: 0, end: 0 });
		editor.dispatchEvent(new CompositionEvent('compositionstart'));
		start.textContent += '你好';
		window.getSelection()!.collapse(start, 3);
		editor.dispatchEvent(new CompositionEvent('compositionend'));
		assert.equal(text.value, '你好' + token);
	});

	test('renders unicode emoji as Fluent Emoji by default while keeping custom emoji images', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			template: '<MkPostFormTextEditor modelValue="Hi 😀 :miku:" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		const imgs = editor.querySelectorAll('img');

		assert.strictEqual(imgs.length, 2);
		assert.strictEqual(imgs[0].getAttribute('alt'), '😀');
		assert.strictEqual(imgs[0].getAttribute('src'), '/fluent-emoji/1f600.png');
		assert.strictEqual(imgs[1].getAttribute('alt'), ':miku:');
		assert.strictEqual(imgs[1].getAttribute('src'), customEmoji.url);
		assert.strictEqual(editor.textContent, 'Hi \u200b \u200b');
		assert.strictEqual(editor.querySelectorAll('[data-caret-anchor="true"]').length, 2);
	});

	test('keeps custom emoji shortcode followed by ASCII alphanumeric text as plain text', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			template: '<MkPostFormTextEditor modelValue=":miku:1 :miku:a :miku:_" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		const imgs = editor.querySelectorAll('img');

		assert.strictEqual(imgs.length, 1);
		assert.strictEqual(imgs[0].getAttribute('alt'), ':miku:');
		assert.strictEqual(editor.textContent, ':miku:1 :miku:a \u200b_');
	});

	test('keeps unicode emoji as text when emoji style is native', async () => {
		preferState.emojiStyle = 'native';
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			template: '<MkPostFormTextEditor modelValue="Hi 😀 :miku:" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		const imgs = editor.querySelectorAll('img');

		assert.strictEqual(imgs.length, 1);
		assert.strictEqual(imgs[0].getAttribute('alt'), ':miku:');
		assert.strictEqual(editor.textContent, 'Hi 😀 \u200b');
	});

	test('renders unicode emoji as Twemoji when emoji style is twemoji', async () => {
		preferState.emojiStyle = 'twemoji';
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			template: '<MkPostFormTextEditor modelValue="Hi 😀" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		const img = editor.querySelector('img');

		assert.exists(img);
		assert.strictEqual(img!.getAttribute('alt'), '😀');
		assert.strictEqual(img!.getAttribute('src'), '/twemoji/1f600.svg');
	});

	test('uses cached Twemoji fallback after a Fluent Emoji image fails', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const text = ref('🍋‍🟩');
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			setup() {
				return {
					text,
				};
			},
			template: '<MkPostFormTextEditor v-model="text" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		const img = editor.querySelector('img');
		assert.exists(img);
		assert.strictEqual(img!.getAttribute('src'), '/fluent-emoji/1f34b-200d-1f7e9.png');

		img!.dispatchEvent(new Event('error'));
		assert.strictEqual(img!.getAttribute('src'), '/twemoji/1f34b-200d-1f7e9.svg');

		text.value = `${text.value}8`;
		await nextTick();
		await nextTick();

		const nextImg = editor.querySelector('img');
		assert.exists(nextImg);
		assert.strictEqual(nextImg!.getAttribute('src'), '/twemoji/1f34b-200d-1f7e9.svg');
	});

	test('inserts text at a caret anchor between rendered unicode emoji', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<{ setSelectionRange: (start: number, end: number) => void } | null>(null);
		const text = ref('😀😀');
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			setup() {
				return {
					editorRef,
					text,
				};
			},
			template: '<MkPostFormTextEditor ref="editorRef" v-model="text" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		editorRef.value!.setSelectionRange('😀'.length, '😀'.length);

		const event = new InputEvent('beforeinput', {
			inputType: 'insertText',
			data: '8',
			bubbles: true,
			cancelable: true,
		});
		editor.dispatchEvent(event);
		await nextTick();
		await nextTick();

		assert.strictEqual(text.value, '😀8😀');
		assert.strictEqual(editor.querySelectorAll('img').length, 2);
		assert.strictEqual(editor.textContent, '\u200b\u200b8\u200b');
	});

	test('places the caret between rendered unicode emoji from pointer position', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const text = ref('😀😀');
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			setup() {
				return {
					text,
				};
			},
			template: '<MkPostFormTextEditor v-model="text" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		const tokens = editor.querySelectorAll<HTMLElement>('[data-raw]');
		assert.strictEqual(tokens.length, 2);

		tokens[0].getClientRects = () => [new DOMRect(0, 0, 20, 20)] as unknown as DOMRectList;
		tokens[1].getClientRects = () => [new DOMRect(20, 0, 20, 20)] as unknown as DOMRectList;

		const pointerDown = new MouseEvent('pointerdown', {
			clientX: 20,
			clientY: 10,
			button: 0,
			bubbles: true,
			cancelable: true,
		});
		assert.strictEqual(editor.dispatchEvent(pointerDown), true);

		editor.dispatchEvent(new MouseEvent('pointerup', {
			clientX: 20,
			clientY: 10,
			button: 0,
			bubbles: true,
			cancelable: true,
		}));

		editor.dispatchEvent(new InputEvent('beforeinput', {
			inputType: 'insertText',
			data: '8',
			bubbles: true,
			cancelable: true,
		}));
		await nextTick();
		await nextTick();

		assert.strictEqual(text.value, '😀8😀');
	});

	test('moves over rendered unicode emoji in one arrow key press', async () => {
		const { default: MkPostFormTextEditor } = await import('@/components/MkPostFormTextEditor.vue');
		const editorRef = ref<{
			getSelectionRange: () => { start: number; end: number };
			setSelectionRange: (start: number, end: number) => void;
		} | null>(null);
		const Wrapper = defineComponent({
			components: {
				MkPostFormTextEditor,
			},
			setup() {
				return {
					editorRef,
				};
			},
			template: '<MkPostFormTextEditor ref="editorRef" modelValue="😀😀" />',
		});

		const view = render(Wrapper);
		await nextTick();

		const editor = view.getByRole('textbox') as HTMLDivElement;
		editorRef.value!.setSelectionRange(0, 0);

		editor.dispatchEvent(new KeyboardEvent('keydown', {
			key: 'ArrowRight',
			bubbles: true,
			cancelable: true,
		}));

		assert.deepStrictEqual(editorRef.value!.getSelectionRange(), {
			start: '😀'.length,
			end: '😀'.length,
		});

		editor.dispatchEvent(new KeyboardEvent('keydown', {
			key: 'ArrowLeft',
			bubbles: true,
			cancelable: true,
		}));

		assert.deepStrictEqual(editorRef.value!.getSelectionRange(), {
			start: 0,
			end: 0,
		});
	});
});
