/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, beforeEach, describe, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import '../setup.unit.js';
import * as account from '@/i.js';
import * as drive from '@/utility/drive.js';
import * as os from '@/os.js';
import MkPostFormAttaches from '@/components/MkPostFormAttaches.vue';
import MkMenu from '@/components/MkMenu.vue';
import MkUploaderItems from '@/components/MkUploaderItems.vue';
import { popups } from '@/os.js';
import { preferState } from '../setup.unit.js';
import { useUploader, getUploadName, getTransferName, IMAGE_EDITING_SUPPORTED_TYPES, THUMBNAIL_SUPPORTED_TYPES } from '@/composables/use-uploader.js';
import type { UploaderItem } from '@/composables/use-uploader.js';
import { appendUploadFile, privateMediaName } from '@/utility/drive.js';
import { getDragData, setDragData } from '@/drag-and-drop.js';
import { i18n } from '@/i18n.js';

type DriveFile = NonNullable<UploaderItem['uploaded']>;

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
		const queue = renderUploadQueue();
		const file = { id: 'kept', objectUrl: 'blob:kept', thumbnail: null } as UploaderItem;
		queue.items.value = [file];
		queue.removeItem({ ...file, id: 'removed' });
		assert.deepEqual(queue.items.value.map(item => item.id), ['kept']);
		const cancel = vi.fn();
		const processing = queue.items.value[0];
		processing.abortPreprocess = cancel;
		queue.removeItem(processing);
		assert.equal(cancel.mock.calls.length, 1);
		assert.isEmpty(queue.items.value);
	});

	function renderUploadQueue(inlineUpload = true, attachment = false) {
		const signIn = vi.spyOn(account, 'ensureSignin').mockReturnValue({ policies: {} } as ReturnType<typeof account.ensureSignin>);
		let queue!: ReturnType<typeof useUploader>;
		render(defineComponent({
			setup() {
				queue = useUploader({ multiple: true, inlineUpload, features: { attachment } });
				return () => h('div');
			},
		}));
		signIn.mockRestore();
		return queue;
	}

	test('only shows a standalone upload action when the queue can accept it', () => {
		const queue = renderUploadQueue(false);
		queue.addFiles(['one', 'two'].map(name => new File([name], name + '.txt', { type: 'text/plain' })));
		const [first, second] = queue.items.value;
		const hasUpload = () => queue.getMenu(second).some(item => item && typeof item === 'object' && 'icon' in item && item.icon === 'ti ti-upload');
		assert.isTrue(hasUpload());
		first.uploading = true;
		assert.isFalse(hasUpload());
		first.uploading = false;
		assert.isTrue(hasUpload());
	});

	test('composer tiles own preview and removal, with a menu preview on failed uploads', () => {
		for (const inline of [true, false]) {
			const queue = renderUploadQueue(inline);
			queue.addFiles([new File(['a'], 'one.gif', { type: 'image/gif' })]);
			const [item] = queue.items.value;
			const labels = () => queue.getMenu(item).map(entry => entry && 'text' in entry ? entry.text : null);
			assert.equal(labels().includes(i18n.ts.preview), !inline);
			assert.equal(labels().includes(i18n.ts.remove), !inline);
			assert.equal(labels().includes(i18n.ts.upload), !inline);
			assert.include(labels(), i18n.ts.describeFile);
			const last = queue.getMenu(item).at(-1);
			assert.isFalse(!!last && 'type' in last && last.type === 'divider');
			item.uploadFailed = true;
			assert.include(labels(), i18n.ts.preview);
		}
	});

	test('confirming an unchanged name does not expose the local filename on upload', async () => {
		const queue = renderUploadQueue();
		queue.addFiles([new File(['a'], 'private.gif', { type: 'image/gif' })]);
		const [item] = queue.items.value;
		const initial = getTransferName(item);
		assert.notEqual(initial, item.name);
		const rename = queue.getMenu(item).find(entry => entry && 'text' in entry && entry.text === i18n.ts.rename);
		if (!rename || !('action' in rename)) throw new Error('Missing rename action');
		const input = vi.spyOn(os, 'inputText').mockResolvedValueOnce({ canceled: false, result: item.name })
			.mockResolvedValueOnce({ canceled: false, result: 'custom.gif' });
		try {
			await rename.action(new PointerEvent('click'));
			assert.equal(getTransferName(item), initial);
			await rename.action(new PointerEvent('click'));
			assert.equal(getTransferName(item), 'custom.gif');
		} finally {
			input.mockRestore();
		}
	});

	test('chat uploads opt into guarded storage before the user sends a message', async () => {
		const send = vi.spyOn(drive, 'uploadFile').mockReturnValue({
			filePromise: Promise.resolve({ id: 'uploaded' } as DriveFile), abort: vi.fn(),
		});
		try {
			for (const chat of [true, false]) {
				const queue = renderUploadQueue(false, chat);
				queue.addFiles([new File(['a'], 'one.gif', { type: 'image/gif' })]);
				await queue.upload();
				assert.equal(send.mock.calls.at(-1)?.[1]?.postMedia, chat);
			}
		} finally {
			send.mockRestore();
		}
	});

	test('a double submit and a late response after cancellation cannot duplicate an attachment', async () => {
		const queue = renderUploadQueue();
		queue.addFiles([new File(['a'], 'one.gif', { type: 'image/gif' }), new File(['b'], 'two.webm', { type: 'video/webm' })]);
		const first = Promise.withResolvers<DriveFile>();
		const retry = Promise.withResolvers<DriveFile>();
		const abort = vi.fn();
		const send = vi.spyOn(drive, 'uploadFile')
			.mockReturnValueOnce({ filePromise: first.promise, abort })
			.mockReturnValueOnce({ filePromise: retry.promise, abort: vi.fn() })
			.mockReturnValue({ filePromise: Promise.resolve({ id: 'second' } as DriveFile), abort: vi.fn() });
		const done: string[] = [];
		queue.events.on('itemUploaded', ({ item }) => {
			done.push(item.uploaded!.id);
			queue.removeItem(item);
		});
		try {
			const initial = queue.upload();
			await queue.upload();
			assert.equal(send.mock.calls.length, 1);
			const pending = queue.items.value[0];
			const report = send.mock.calls[0][1]!.onProgress!;
			report({ total: 100, loaded: 60 });
			assert.equal(pending.progress?.value, 60);
			pending.abort!();
			assert.equal(abort.mock.calls.length, 1);
			assert.isNull(pending.progress);
			assert.isFalse(pending.uploadFailed);
			const next = queue.upload();
			report({ total: 100, loaded: 99 });
			first.resolve({ id: 'stale' } as DriveFile);
			await initial;
			assert.isEmpty(done);
			assert.isTrue(queue.uploading.value);
			assert.isNull(queue.items.value[0].progress);
			retry.resolve({ id: 'first' } as DriveFile);
			await next;
			assert.deepEqual(done, ['first', 'second']);
			assert.isEmpty(queue.items.value);
			assert.equal(send.mock.calls.length, 3);
		} finally {
			send.mockRestore();
		}
	});

	test('failure stops an ordered batch and retry skips completed files', async () => {
		const queue = renderUploadQueue();
		const files = ['1.gif', '2.webm', '3.gif'].map(name => new File([name], name, { type: name.endsWith('gif') ? 'image/gif' : 'video/webm' }));
		queue.addFiles(files);
		const success = (file: File | Blob) => ({
			filePromise: Promise.resolve({ id: (file as File).name } as DriveFile),
			abort: vi.fn(),
		});
		const send = vi.spyOn(drive, 'uploadFile')
			.mockImplementationOnce(success)
			.mockImplementationOnce(() => ({ filePromise: Promise.reject(new Error('offline')), abort: vi.fn() }))
			.mockImplementation(success);
		try {
			await queue.upload();
			assert.deepEqual(queue.items.value.map(item => item.uploadFailed), [false, true, false]);
			assert.isNull(queue.items.value[1].abort);
			assert.isTrue(queue.readyForUpload.value);
			await queue.upload();
			assert.deepEqual(send.mock.calls.map(([file]) => file), [files[0], files[1], files[1], files[2]]);
			assert.isTrue(queue.allItemsUploaded.value);
		} finally {
			send.mockRestore();
		}
	});

	test('removal while decoding closes the bitmap and releases the preview exactly once', async () => {
		const queue = renderUploadQueue();
		const image = Promise.withResolvers<ImageBitmap>();
		const close = vi.fn();
		const create = vi.spyOn(window.URL, 'createObjectURL').mockReturnValue('blob:pending');
		const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
		const original = Object.getOwnPropertyDescriptor(window, 'createImageBitmap');
		Object.defineProperty(window, 'createImageBitmap', { configurable: true, value: () => image.promise });
		const send = vi.spyOn(drive, 'uploadFile');
		try {
			queue.addFiles([new File(['photo'], 'photo.png', { type: 'image/png' })]);
			assert.isTrue(queue.items.value[0].preprocessing);
			await queue.upload();
			assert.isEmpty(send.mock.calls);
			queue.removeItem(queue.items.value[0]);
			image.resolve({ close } as unknown as ImageBitmap);
			await image.promise;
			await nextTick();
			assert.isEmpty(queue.items.value);
			assert.equal(close.mock.calls.length, 1);
			assert.equal(create.mock.calls.length, 1);
			assert.deepEqual(revoke.mock.calls, [['blob:pending']]);
		} finally {
			if (original) Object.defineProperty(window, 'createImageBitmap', original);
			else Reflect.deleteProperty(window, 'createImageBitmap');
			create.mockRestore();
			revoke.mockRestore();
			send.mockRestore();
		}
	});

	test('removing a transcoding video cancels it and disposes the input without disturbing the next file', async () => {
		const { Input, Conversion } = await import('mediabunny');
		const queue = renderUploadQueue();
		const track = vi.spyOn(Input.prototype, 'getPrimaryVideoTrack').mockResolvedValue({
			getDisplayWidth: async () => 1280,
			getDisplayHeight: async () => 720,
		} as Awaited<ReturnType<InstanceType<typeof Input>['getPrimaryVideoTrack']>>);
		const dispose = vi.spyOn(Input.prototype, 'dispose');
		const conversion = Promise.withResolvers<void>();
		const cancel = vi.fn(async () => conversion.resolve());
		const init = vi.spyOn(Conversion, 'init').mockResolvedValue({
			execute: () => conversion.promise,
			cancel,
		} as unknown as Awaited<ReturnType<typeof Conversion.init>>);
		try {
			queue.addFiles([new File(['movie'], 'clip.mp4', { type: 'video/mp4' }), new File(['a'], 'keep.gif', { type: 'image/gif' })]);
			const video = queue.items.value[0];
			await vi.waitFor(() => assert.isFunction(video.abortPreprocess));
			queue.removeItem(video);
			await vi.waitFor(() => assert.equal(dispose.mock.calls.length, 1));
			assert.equal(cancel.mock.calls.length, 1);
			assert.deepEqual(queue.items.value.map(item => item.name), ['keep.gif']);
			assert.isTrue(queue.readyForUpload.value);
		} finally {
			track.mockRestore();
			dispose.mockRestore();
			init.mockRestore();
		}
	});

	test('a processing image can be removed without opening a menu', async () => {
		const { item, view } = renderQueuedImage();
		await view.rerender({ composer: true, items: [{ ...item, preprocessing: true }] });
		assert.isNull(view.queryByRole('button', { name: i18n.ts.menu }));
		await fireEvent.click(view.getByRole('button', { name: i18n.ts.remove + ' ' + item.name }));
		assert.lengthOf(view.emitted('remove'), 1);
	});

	test('saved attachments keep accessible preview and remove buttons when menu shortcuts are hidden', async () => {
		const file = { id: 'remote', type: 'image/png', name: 'art.png', comment: '夕暮れ' } as DriveFile;
		const view = render(MkPostFormAttaches, {
			props: { composer: true, modelValue: [file] },
			global: { stubs: { MkDriveFileThumbnail: true } },
		});
		const menu = vi.spyOn(os, 'popupMenu').mockResolvedValue(undefined);
		try {
			const preview = view.getByRole('button', { name: i18n.ts.preview + ' · ' + file.name });
			assert.equal(preview.getAttribute('aria-description'), file.comment);
			await fireEvent.click(view.getByRole('button', { name: i18n.ts.menu }));
			const items = menu.mock.calls[0][0].map(entry => entry && 'text' in entry ? entry.text : null);
			assert.notInclude(items, i18n.ts.preview);
			assert.notInclude(items, i18n.ts.attachCancel);
			assert.notInclude(items, i18n.ts.deleteFile);
			await fireEvent.click(view.getByRole('button', { name: i18n.ts.remove + ' ' + file.name }));
			assert.deepEqual(view.emitted('detach'), [[file.id]]);
			await view.rerender({ composer: false });
			await fireEvent.click(view.getByRole('button', { name: i18n.ts.menu }));
			const legacy = menu.mock.calls[1][0].map(entry => entry && 'text' in entry ? entry.text : null);
			assert.include(legacy, i18n.ts.attachCancel);
			assert.include(legacy, i18n.ts.deleteFile);
		} finally {
			menu.mockRestore();
		}
	});

	test('locked attachments cannot be changed via a context menu', async () => {
		const { item, view } = renderQueuedImage();
		await view.rerender({ composer: true, locked: true });
		const queued = view.container.querySelector<HTMLElement>('[data-grid-sort-id]')!;
		await fireEvent.contextMenu(queued);
		assert.isUndefined(view.emitted('showMenuViaContextmenu'));
		assert.isNull(view.queryByRole('button', { name: i18n.ts.menu }));
		const attached = render(MkPostFormAttaches, {
			props: { composer: true, locked: true, modelValue: [{ id: 'remote', type: 'image/png', name: item.name } as DriveFile] },
			global: { stubs: { MkDriveFileThumbnail: true } },
		});
		await fireEvent.contextMenu(attached.container.querySelector<HTMLElement>('[data-grid-sort-id]')!);
		assert.isEmpty(popups.value);
		assert.isNull(attached.queryByRole('button', { name: i18n.ts.menu }));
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

	test('a nine-tile drag preserves order across rows and a new gesture can start immediately', async () => {
		const { item, view } = renderQueuedImage();
		const items = Array.from({ length: 9 }, (_, i) => ({ ...item, id: String(i) }));
		await view.rerender({ items, composer: true });
		const tiles = Array.from(view.container.querySelectorAll<HTMLElement>('[data-grid-sort-id]'));
		tiles.forEach((tile, i) => {
			vi.spyOn(tile, 'getBoundingClientRect').mockReturnValue(new DOMRect((i % 3) * 100, Math.floor(i / 3) * 100, 90, 90));
		});
		const original = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
		Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [] });
		vi.useFakeTimers();
		try {
			const start = { identifier: 1, clientX: 45, clientY: 45 } as Touch;
			const end = { ...start, clientX: 245, clientY: 245 } as Touch;
			await fireEvent.touchStart(tiles[0], { touches: [start], changedTouches: [start] });
			vi.advanceTimersByTime(300);
			await fireEvent.touchMove(tiles[0], { touches: [end], changedTouches: [end] });
			assert.deepEqual(tiles.map(tile => tile.textContent?.trim()), ['9', '1', '2', '3', '4', '5', '6', '7', '8']);
			await fireEvent.touchEnd(tiles[0], { changedTouches: [end], touches: [] });
			assert.deepEqual(view.emitted('update:items'), [[[...items.slice(1), items[0]]]]);
			await fireEvent.contextMenu(tiles[0]);
			assert.isUndefined(view.emitted('showMenuViaContextmenu'));
			await fireEvent.touchStart(tiles[1], { touches: [start], changedTouches: [start] });
			await fireEvent.touchEnd(tiles[1], { touches: [], changedTouches: [start] });
			await fireEvent.contextMenu(tiles[1]);
			assert.lengthOf(view.emitted('showMenuViaContextmenu'), 1);
		} finally {
			vi.useRealTimers();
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

	test('a partially filled last row accepts a drop into an empty column but not outside the grid', async () => {
		const { item, view } = renderQueuedImage();
		const items = Array.from({ length: 10 }, (_, i) => ({ ...item, id: String(i) }));
		await view.rerender({ items, composer: true });
		const tiles = Array.from(view.container.querySelectorAll<HTMLElement>('[data-grid-sort-id]'));
		tiles.forEach((tile, i) => {
			vi.spyOn(tile, 'getBoundingClientRect').mockReturnValue(new DOMRect((i % 3) * 100, Math.floor(i / 3) * 100, 90, 90));
		});
		const original = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
		Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [] });
		try {
			for (const x of [345, 245]) {
				const drop = { buttons: 1, clientX: x, clientY: 345 };
				await fireEvent.mouseDown(tiles[0], { button: 0, clientX: 45, clientY: 45 });
				await fireEvent.mouseMove(tiles[0], drop);
				assert.equal(tiles[0].textContent?.trim(), x === 345 ? '1' : '10');
				await fireEvent.mouseUp(tiles[0], drop);
			}
			assert.deepEqual(view.emitted('update:items'), [[[...items.slice(1), items[0]]]]);
		} finally {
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
