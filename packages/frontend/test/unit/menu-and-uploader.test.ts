/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, beforeEach, describe, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import '../setup.unit.js';
import * as account from '@/i.js';
import MkMenu from '@/components/MkMenu.vue';
import MkUploaderItems from '@/components/MkUploaderItems.vue';
import { popups } from '@/os.js';
import { preferState } from '../setup.unit.js';
import { useUploader, getUploadName, getTransferName, IMAGE_EDITING_SUPPORTED_TYPES, THUMBNAIL_SUPPORTED_TYPES } from '@/composables/use-uploader.js';
import type { UploaderItem } from '@/composables/use-uploader.js';
import { appendUploadFile, privateMediaName } from '@/utility/drive.js';
import { getDragData, setDragData } from '@/drag-and-drop.js';
import { i18n } from '@/i18n.js';

describe('menu and uploader regressions', () => {
	const originalMenuStyle = preferState.menuStyle;

	beforeEach(() => {
		preferState.menuStyle = 'drawer';
		popups.value = [];
		window.document.body.removeAttribute('inert');
	});

	afterEach(() => {
		cleanup();
		popups.value = [];
		preferState.menuStyle = originalMenuStyle;
		window.document.body.removeAttribute('inert');
	});

	test('missing upload suffixes never become part of the filename', () => {
		assert.equal(getUploadName({ name: '1.png' }), '1.png');
		assert.equal(getUploadName({ name: '1.png', suffix: '.png' }), '1.png');
		assert.equal(getUploadName({ name: '1', suffix: '.webp' }), '1.webp');
		assert.equal(getUploadName({ name: 'undefined.png', suffix: '' }), 'undefined.png');
	});

	test('image upload keeps the local filename out of both multipart fields', () => {
		const file = new File(['test'], 'private-name.png', { type: 'image/png' });
		const uploadName = privateMediaName(file)!;
		assert.notEqual(uploadName, privateMediaName(file));
		assert.match(uploadName, /^[a-f0-9-]{36}\.png$/);
		const data = new FormData();
		appendUploadFile(data, file, getTransferName({ name: file.name, uploadName }));
		assert.equal(data.get('name'), uploadName);
		assert.equal((data.get('file') as File).name, uploadName);
		assert.equal(file.name, 'private-name.png');
		assert.equal(privateMediaName(new File([], 'notes.txt')), null);
		assert.match(privateMediaName(new File([], 'private.mov', { type: 'video/quicktime' }))!, /^[a-f0-9-]{36}\.mov$/);
		assert.notEqual(privateMediaName(new File([], 'private.PNG')), null);
		const video = new File([], 'private.MP4');
		const form = new FormData();
		appendUploadFile(form, video, getTransferName({ name: video.name, file: video }));
		assert.match(String(form.get('name')), /^[a-f0-9-]{36}\.MP4$/);
		assert.equal((form.get('file') as File).name, form.get('name'));
		assert.equal(getTransferName({ name: file.name, uploadName: 'custom.webp' }), 'custom.webp');
	});

	test('drawer announces the current switch and radio states', async () => {
		const enabled = ref(false);
		const menu = render(MkMenu, {
			props: {
				asDrawer: true,
				items: [
					{ type: 'switch', text: 'Alerts', ref: enabled },
					{ type: 'radioOption', text: 'Selected', active: true, action: vi.fn() },
					{ type: 'radioOption', text: 'Other', action: vi.fn() },
				],
			},
		});
		const toggle = menu.getByRole('menuitemcheckbox');
		assert.equal(toggle.getAttribute('aria-checked'), 'false');
		await fireEvent.click(toggle);
		assert.equal(toggle.getAttribute('aria-checked'), 'true');
		assert.deepEqual(menu.getAllByRole('menuitemradio').map(item => item.getAttribute('aria-checked')), ['true', 'false']);
	});

	test('drawer parent menu items open their child menu on tap', async () => {
		const Wrapper = defineComponent({
			components: {
				MkMenu,
			},
			setup() {
				const hidden = ref(false);
				const items = [{
					type: 'parent' as const,
					text: 'Watermark',
					children: [{
						type: 'button' as const,
						text: 'Preset A',
						action: () => {},
					}],
				}];

				return {
					hidden,
					items,
					popups,
				};
			},
			render() {
				return h('div', [
					!this.hidden ? h(MkMenu, {
						items: this.items,
						asDrawer: true,
						onHide: () => {
							this.hidden = true;
						},
					}) : null,
					...this.popups.map(popup => h(popup.component, {
						key: popup.id,
						...popup.props,
						...popup.events,
					})),
				]);
			},
		});

		const view = render(Wrapper, {
			global: {
				directives: {
					hotkey: {
						mounted() {},
						unmounted() {},
					},
				},
				stubs: {
					MkA: true,
					MkAvatar: true,
					MkEllipsis: true,
					MkUserName: true,
				},
			},
		});

		await fireEvent.click(view.getByRole('menuitem', { name: 'Watermark' }));
		await nextTick();

		assert.exists(await view.findByText('Preset A'));
	});

	test('avif uploads keep thumbnails and editing menu support', () => {
		assert.include(THUMBNAIL_SUPPORTED_TYPES, 'image/avif');
		assert.include(IMAGE_EDITING_SUPPORTED_TYPES, 'image/avif');
	});

	test('drag data keeps uploader file objects intact after reordering', () => {
		const data = new Map<string, string>();
		const file = new File(['hello'], 'hello.jpg', { type: 'image/jpeg' });
		const event = {
			dataTransfer: {
				setData(type: string, value: string) {
					data.set(type, value);
				},
				getData(type: string) {
					return data.get(type) ?? '';
				},
			},
		} as DragEvent;

		setDragData(event, 'MkDraggable', {
			item: {
				id: 'item-1',
				file,
			} as { id: string },
			instanceId: 'instance-1',
			group: 'group-1',
		});

		const dragged = getDragData(event, 'MkDraggable') as {
			item: { id: string; file: File };
			instanceId: string;
			group: string;
		};

		assert.strictEqual(dragged.item.file, file);
		assert.strictEqual(dragged.item.file.type, 'image/jpeg');
	});

	test('a stale attachment action cannot remove the last queued file', () => {
		const signIn = vi.spyOn(account, 'ensureSignin').mockReturnValue({} as ReturnType<typeof account.ensureSignin>);
		let queue: ReturnType<typeof useUploader>;
		render(defineComponent({
			setup() {
				queue = useUploader({ multiple: true });
				return () => h('div');
			},
		}));
		signIn.mockRestore();
		const file = { id: 'kept', objectUrl: 'blob:kept', thumbnail: null } as UploaderItem;
		queue!.items.value = [file];
		queue!.removeItem({ ...file, id: 'removed' });
		assert.deepEqual(queue!.items.value.map(item => item.id), ['kept']);
		const cancel = vi.fn();
		const processing = queue!.items.value[0];
		processing.abortPreprocess = cancel;
		queue!.removeItem(processing);
		assert.equal(cancel.mock.calls.length, 1);
		assert.isEmpty(queue!.items.value);
	});

	function renderQueuedImage() {
		const item: UploaderItem = {
			id: 'item-1',
			name: 'hello.jpg',
			uploadName: 'hello.jpg',
			suffix: '.jpg',
			progress: null,
			thumbnail: 'blob:http://example.test/preview',
			preprocessing: false,
			preprocessProgress: null,
			uploading: false,
			uploaded: null,
			objectUrl: 'blob:test',
			uploadFailed: false,
			aborted: false,
			file: new File(['hello'], 'hello.jpg', { type: 'image/jpeg' }),
			watermarkPreset: null,
			watermarkLayers: null,
			imageFrameParams: null,
		};

		const view = render(MkUploaderItems, {
			props: {
				items: [item],
				showAddButton: true,
			},
			global: {
				directives: {
					panel: {
						mounted() {},
					},
				},
				stubs: {
					MkCondensedLine: {
						props: ['minScale'],
						template: '<span><slot /></span>',
					},
				},
			},
		});

		return { item, view };
	}

	test('composer shows per-file progress and retries a failed tile without removing it', async () => {
		const { item, view } = renderQueuedImage();
		await view.rerender({ composer: true, items: [{ ...item, uploading: true, progress: { value: 7, max: 10 } }] });
		assert.equal(view.getByRole('progressbar').getAttribute('aria-valuenow'), '70');
		assert.isNull(view.container.querySelector('[data-upload-failed]'));
		await view.rerender({ items: [{ ...item, uploadFailed: true }] });
		assert.exists(view.container.querySelector('[data-upload-failed]'));
		assert.isNull(view.queryByRole('progressbar'));
		await fireEvent.click(view.getByRole('button', { name: i18n.ts._communityViewing.uploadRetry + ' 1' }));
		assert.equal(view.emitted('retry')?.length, 1);
		assert.isUndefined(view.emitted('remove'));
	});

	test('uploader items render queued image previews', async () => {
		const { item, view } = renderQueuedImage();
		assert.exists(view.getByText('hello.jpg'));
		const menu = view.getByRole('button', { name: i18n.ts.menu });
		const preview = view.getByRole('button', { name: i18n.ts.preview + ' · hello.jpg' });
		assert.equal(menu.parentElement, preview.parentElement);
		assert.isNull(menu.parentElement?.closest('button, [role="button"]'));
		await fireEvent.click(menu);
		assert.lengthOf(view.emitted('showMenu'), 1);
		const video = { ...item, thumbnail: null, file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }) };
		await view.rerender({ items: [video], composer: true });
		assert.equal(view.container.querySelector('video')?.getAttribute('src'), 'blob:test#t=0.1');
		await view.rerender({ items: [{ ...video, isSensitive: true }] });
		assert.isNull(view.container.querySelector('video'));
	});

	test('mouse sorting previews the destination, cancels on Escape and commits only on release', async () => {
		const { item, view } = renderQueuedImage();
		const other = { ...item, id: 'item-2', name: 'other.jpg' };
		await view.rerender({ items: [item, other], composer: true });
		const [a, b] = view.container.querySelectorAll<HTMLElement>('[data-grid-sort-id]');
		const rect = vi.spyOn(b, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 90, 90));
		const original = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
		Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [b] });
		const point = { clientX: 105, clientY: 45, buttons: 1 };
		try {
			for (const cancel of [true, false]) {
				await fireEvent.mouseDown(a, { button: 0, clientX: 45, clientY: 45 });
				await fireEvent.mouseMove(a, point);
				assert.exists(view.getByText('2').closest('[data-grid-moving="held"]'));
				assert.isUndefined(view.emitted('update:items'));
				if (cancel) await fireEvent.keyDown(a, { key: 'Escape' });
				await fireEvent.mouseUp(a, point);
				if (cancel) assert.isUndefined(view.emitted('update:items'));
			}
			assert.deepEqual(view.emitted('update:items'), [[[other, item]]]);
		} finally {
			rect.mockRestore();
			if (original) Object.defineProperty(document, 'elementsFromPoint', original);
			else Reflect.deleteProperty(document, 'elementsFromPoint');
		}
	});

	test('composer scrolls while held at an edge and drops using the original slots plus scroll distance', async () => {
		const { item, view } = renderQueuedImage();
		const other = { ...item, id: 'item-2', name: 'other.jpg' };
		await view.rerender({ items: [item, other], composer: true });
		const [first, last] = view.container.querySelectorAll<HTMLElement>('[data-grid-sort-id]');
		const box = view.container as HTMLElement;
		box.style.overflowY = 'auto';
		Object.defineProperties(box, { scrollHeight: { value: 200 }, clientHeight: { value: 100 } });
		box.scrollTop = 100;
		vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
		vi.spyOn(first, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -100, 90, 90));
		vi.spyOn(last, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 90, 90));
		const original = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
		Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [last] });
		vi.useFakeTimers();
		try {
			const edge = { clientX: 45, clientY: 2, buttons: 1 };
			await fireEvent.mouseDown(last, { button: 0, clientX: 45, clientY: 50 });
			await fireEvent.mouseMove(last, edge);
			vi.advanceTimersByTime(700);
			await fireEvent.scroll(box);
			assert.isBelow(box.scrollTop, 1);
			assert.isUndefined(view.emitted('update:items'));
			await fireEvent.mouseUp(last, edge);
			assert.deepEqual(view.emitted('update:items'), [[[other, item]]]);
		} finally {
			vi.useRealTimers();
			if (original) Object.defineProperty(document, 'elementsFromPoint', original);
			else Reflect.deleteProperty(document, 'elementsFromPoint');
		}
	});

	test('queued tiles keep numbering after draft files and only sort within their own group', async () => {
		const { item, view } = renderQueuedImage();
		const other = { ...item, id: 'item-2', name: 'other.jpg' };
		await view.rerender({ items: [item, other], composer: true, offset: 2 });
		const [first, second] = view.container.querySelectorAll<HTMLElement>('[data-grid-sort-id]');
		assert.exists(view.getByText('3'));
		assert.exists(view.getByText('4'));
		const existing = document.createElement('div');
		existing.dataset.gridSortId = 'draft';
		const hit = vi.fn<typeof document.elementsFromPoint>();
		const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
		Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: hit });
		const rect = vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 200, 90, 90));
		vi.useFakeTimers();
		try {
			const start = { identifier: 1, clientX: 50, clientY: 220 } as Touch;
			const point = { ...start, clientX: 102 } as Touch;
			const drag = async (target: HTMLElement) => {
				hit.mockReturnValue([target]);
				await fireEvent.touchStart(first, { touches: [start], changedTouches: [start] });
				vi.advanceTimersByTime(300);
				await fireEvent.touchMove(first, { touches: [point], changedTouches: [point] });
				await fireEvent.touchEnd(first, { touches: [], changedTouches: [point] });
			};
			await drag(existing);
			assert.isUndefined(view.emitted('update:items'));
			await drag(second);
			assert.deepEqual(view.emitted('update:items'), [[[other, item]]]);
		} finally {
			vi.useRealTimers();
			rect.mockRestore();
			if (originalHitTest) Object.defineProperty(document, 'elementsFromPoint', originalHitTest);
			else Reflect.deleteProperty(document, 'elementsFromPoint');
		}
	});
});
