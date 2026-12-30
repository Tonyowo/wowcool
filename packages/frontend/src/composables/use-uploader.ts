/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as Misskey from 'misskey-js';
import { imageCompression, videoDimensions } from '@/utility/media-compression.js';
import { readAndCompressImage } from '@misskey-dev/browser-image-resizer';
import isAnimated from 'is-file-animated';
import { EventEmitter } from 'eventemitter3';
import { computed, markRaw, onUnmounted, ref } from 'vue';
import type { MenuItem } from '@/types/menu.js';
import type { WatermarkLayers, WatermarkPreset } from '@/utility/watermark/WatermarkRenderer.js';
import type { ImageFrameParams } from '@/utility/image-frame-renderer/ImageFrameRenderer.js';
import type { Content } from '@/components/MkLightbox.item.vue';
import { genId } from '@/utility/id.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { isWebpSupported } from '@/utility/isWebpSupported.js';
import { privateMediaName, uploadFile, UploadAbortedError } from '@/utility/drive.js';
import * as os from '@/os.js';
import { isPreviewable, getType } from '@/utility/lightbox.js';
import { ensureSignin } from '@/i.js';

export type UploaderFeatures = {
	attachment?: boolean;
	imageEditing?: boolean;
	watermark?: boolean;
};

export const THUMBNAIL_SUPPORTED_TYPES = [
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/avif',
	'image/svg+xml',
	'image/gif',
];

export const IMAGE_EDITING_SUPPORTED_TYPES = [
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/avif',
];

const VIDEO_COMPRESSION_SUPPORTED_TYPES = [ // TODO
	'video/mp4',
	'video/quicktime',
	'video/x-matroska',
];

const mimeTypeMap = {
	'image/webp': 'webp',
	'image/jpeg': 'jpg',
	'image/png': 'png',
} as const;

function getFileExtension(filename: string) {
	const dotIndex = filename.lastIndexOf('.');
	return dotIndex > 0 ? filename.slice(dotIndex) : '';
}

function replaceFileExtension(filename: string, nextExtension: string) {
	const dotIndex = filename.lastIndexOf('.');
	const basename = dotIndex > 0 ? filename.slice(0, dotIndex) : filename;
	return `${basename}${nextExtension}`;
}

export type UploaderItem = {
	id: string;
	name: string;
	uploadName: string;
	suffix: string;
	progress: { max: number; value: number } | null;
	thumbnail: string | null;
	preprocessing: boolean;
	preprocessProgress: number | null;
	uploading: boolean;
	uploaded: Misskey.entities.DriveFile | null;
	uploadFailed: boolean;
	aborted: boolean;
	compressedSize?: number | null;
	preprocessedFile?: Blob | null;
	file: File;
	objectUrl: string;
	watermarkPreset: WatermarkPreset | null;
	watermarkLayers: WatermarkLayers | null;
	imageFrameParams: ImageFrameParams | null;
	isSensitive?: boolean;
	caption?: string | null;
	abort?: (() => void) | null;
	abortPreprocess?: (() => void) | null;
};

export function getUploadName({ name, suffix }: { name: string; suffix?: string }): string {
	return !suffix || name.endsWith(suffix) ? name : name + suffix;
}

export function getTransferName({ name: displayName, uploadName, suffix, file }: { name: string; uploadName?: string; suffix?: string; file?: File | Blob }): string {
	return getUploadName({ name: uploadName ?? (file && privateMediaName(file)) ?? displayName, suffix });
}

export function useUploader(options: {
	postMedia?: boolean;
	inlineUpload?: boolean;
	folderId?: string | null;
	multiple?: boolean;
	features?: UploaderFeatures;
	keepOriginalFilename?: boolean;
} = {}) {
	const $i = ensureSignin();

	const events = new EventEmitter<{
		'itemUploaded': (ctx: { item: UploaderItem; }) => void;
	}>();

	const uploaderFeatures = computed<Required<UploaderFeatures>>(() => {
		return {
			attachment: options.features?.attachment ?? false,
			imageEditing: options.features?.imageEditing ?? true,
			watermark: options.features?.watermark ?? true,
		};
	});

	const items = ref<UploaderItem[]>([]);
	const uploading = computed(() => items.value.some(item => item.uploading));
	const readyForUpload = computed(() => !uploading.value && items.value.some(item => !item.uploaded) && !items.value.some(item => item.preprocessing));

	function isSensitiveForced(): boolean {
		return $i.alwaysMarkNsfw === true || $i.policies.alwaysMarkNsfw === true;
	}

	function initializeFile(file: File) {
		const id = genId();
		const filename = file.name ?? 'untitled';
		const extension = getFileExtension(filename);
		const shouldKeepOriginalFilename = options.keepOriginalFilename ?? prefer.s.keepOriginalFilename;
		const watermarkPreset = uploaderFeatures.value.watermark && $i.policies.watermarkAvailable ? (prefer.s.watermarkPresets.find(p => p.id === prefer.s.defaultWatermarkPresetId) ?? null) : null;
		const objectUrl = window.URL.createObjectURL(file);
		items.value.push({
			id,
			name: filename,
			uploadName: privateMediaName(file) ?? (shouldKeepOriginalFilename ? filename : id + extension),
			suffix: '',
			progress: null,
			thumbnail: THUMBNAIL_SUPPORTED_TYPES.includes(file.type) ? objectUrl : null,
			preprocessing: false,
			preprocessProgress: null,
			uploading: false,
			aborted: false,
			uploaded: null,
			uploadFailed: false,
			watermarkPreset,
			watermarkLayers: watermarkPreset?.layers ?? null,
			imageFrameParams: null,
			isSensitive: isSensitiveForced(),
			file: markRaw(file),
			objectUrl,
		});
		void preprocess(items.value.at(-1)!);
	}

	function addFiles(newFiles: File[]) {
		for (const file of newFiles) {
			initializeFile(file);
		}
	}

	function revokeItemObjectUrls(item: UploaderItem) {
		if (item.thumbnail != null && item.thumbnail !== item.objectUrl) URL.revokeObjectURL(item.thumbnail);
		URL.revokeObjectURL(item.objectUrl);
	}

	function updateItemObjectUrls(item: UploaderItem, file: Blob | File) {
		if (!items.value.includes(item) || (item.preprocessedFile ?? item.file) === file) return;
		const newObjectUrl = window.URL.createObjectURL(file);
		revokeItemObjectUrls(item);
		item.objectUrl = newObjectUrl;
		item.thumbnail = THUMBNAIL_SUPPORTED_TYPES.includes(file.type) ? newObjectUrl : null;
	}

	function replaceImage(item: UploaderItem, file: File) {
		if (!items.value.includes(item) || item.uploading || item.uploaded || item.preprocessing) return;
		updateItemObjectUrls(item, file);
		item.file = markRaw(file);
		item.preprocessedFile = null;
		void preprocess(item);
	}

	function removeItem(item: UploaderItem) {
		const index = items.value.indexOf(item);
		if (index === -1) return;
		item.abortPreprocess?.();
		item.abort?.();
		revokeItemObjectUrls(item);
		items.value.splice(index, 1);
	}

	function getMenu(item: UploaderItem): MenuItem[] {
		const menu: MenuItem[] = [];
		const editable = !item.preprocessing && !item.uploading && !item.uploaded;
		const image = editable && IMAGE_EDITING_SUPPORTED_TYPES.includes(item.file.type);
		const canEditImage = image && uploaderFeatures.value.imageEditing;
		const canWatermark = image && uploaderFeatures.value.watermark && $i.policies.watermarkAvailable;

		if (editable) {
			menu.push({
				icon: 'ti ti-forms',
				text: i18n.ts.rename,
				action: async () => {
					const { result, canceled } = await os.inputText({
						type: 'text',
						title: i18n.ts.rename,
						placeholder: item.name,
						default: item.name,
					});
					// Confirming the suggested local name must not replace the private upload name.
					if (canceled || !result.trim() || result.trim() === item.name.trim()) return;

					item.name = result;
					item.uploadName = result;
				},
			}, {
				type: 'switch',
				text: i18n.ts.sensitive,
				icon: 'ti ti-eye-exclamation',
				disabled: isSensitiveForced(),
				ref: computed({
					get: () => isSensitiveForced() || (item.isSensitive ?? false),
					set: (value) => {
						if (isSensitiveForced()) return;
						item.isSensitive = value;
					},
				}),
			}, {
				text: i18n.ts.describeFile,
				icon: 'ti ti-text-caption',
				action: async () => {
					const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkFileCaptionEditWindow.vue').then(x => x.default), {
						default: item.caption ?? null,
						previewUrl: item.thumbnail,
					}, {
						done: caption => {
							if (caption != null) {
								item.caption = caption.trim().length === 0 ? null : caption;
							}
						},
						closed: () => dispose(),
					});
				},
			});

			// In the composer a failed tile's preview button is replaced by Retry.
			if ((!options.inlineUpload || item.uploadFailed) && isPreviewable(item.file.type)) {
				menu.push({
					text: i18n.ts.preview,
					icon: 'ti ti-photo-search',
					action: async () => {
						const contents = items.value
							.filter(item => isPreviewable(item.file.type))
							.map<Content>(item => ({
								id: item.id,
								type: getType(item.file.type),
								url: item.objectUrl,
								thumbnailUrl: item.thumbnail,
								filename: getUploadName(item),
							}));

						const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkLightbox.vue').then(x => x.default), {
							defaultIndex: contents.findIndex(x => x.id === item.id),
							contents,
						}, {
							closed: () => dispose(),
						});
					},
				});
			}

			if (canEditImage || canWatermark) menu.push({ type: 'divider' });
		}

		if (canEditImage) {
			menu.push({
				type: 'parent',
				icon: 'ti ti-photo-edit',
				text: i18n.ts._uploader.editImage,
				children: [{
					icon: 'ti ti-crop',
					text: i18n.ts.cropImage,
					action: async () => {
						const cropped = await os.cropImageFile(item.file, { aspectRatio: null });
						if (cropped) replaceImage(item, cropped);
					},
				}, /*{
					icon: 'ti ti-resize',
					text: i18n.ts.resize,
					action: async () => {
						// TODO
					},
				},*/ {
					icon: 'ti ti-sparkles',
					text: i18n.ts._imageEffector.title,
					action: async () => {
						const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkImageEffectorDialog.vue').then(x => x.default), {
							image: item.file,
						}, {
							ok: file => replaceImage(item, file),
							closed: () => dispose(),
						});
					},
				}],
			});
		}

		if (canWatermark) {
			function change(layers: WatermarkLayers | null, preset?: WatermarkPreset | null) {
				item.watermarkPreset = preset ?? null;
				item.watermarkLayers = layers;
				void preprocess(item);
			}

			menu.push({
				icon: 'ti ti-copyright',
				text: i18n.ts.watermark,
				caption: computed(() => item.watermarkPreset != null ? item.watermarkPreset.name : item.watermarkLayers != null ? i18n.ts.custom : null),
				type: 'parent',
				children: [{
					type: 'button' as const,
					icon: 'ti ti-pencil',
					text: i18n.ts.edit,
					action: async () => {
						const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkWatermarkEditorDialog.vue').then(x => x.default), {
							layers: item.watermarkLayers,
							image: item.file,
						}, {
							ok: (layers) => {
								change(layers);
							},
							closed: () => dispose(),
						});
					},
				}, {
					type: 'button' as const,
					icon: 'ti ti-x',
					text: i18n.ts.remove,
					action: () => change(null),
				}, {
					type: 'divider',
				}, {
					type: 'label',
					text: i18n.ts.presets,
				}, ...prefer.s.watermarkPresets.map(preset => ({
					type: 'radioOption' as const,
					text: preset.name,
					active: computed(() => item.watermarkPreset?.id === preset.id),
					action: () => change(preset.layers, preset),
				}))],
			});
		}

		if (canEditImage) {
			function change(params: ImageFrameParams | null) {
				item.imageFrameParams = params;
				void preprocess(item);
			}

			menu.push({
				icon: 'ti ti-device-ipad-horizontal',
				text: i18n.ts.frame,
				type: 'parent' as const,
				children: [{
					type: 'button' as const,
					icon: 'ti ti-pencil',
					text: i18n.ts.edit,
					action: async () => {
						const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkImageFrameEditorDialog.vue').then(x => x.default), {
							params: item.imageFrameParams,
							image: item.file,
							imageCaption: item.caption ?? null,
							imageFilename: item.uploadName ?? item.name,
						}, {
							ok: (params) => {
								change(params);
							},
							closed: () => dispose(),
						});
					},
				}, ...(item.imageFrameParams != null ? [{
					type: 'button' as const,
					icon: 'ti ti-x',
					text: i18n.ts.remove,
					action: () => change(null),
				}] : []), {
					type: 'divider' as const,
				}, {
					type: 'label' as const,
					text: i18n.ts.presets,
				}, ...prefer.s.imageFramePresets.map(preset => ({
					type: 'button' as const,
					text: preset.name,
					action: async () => {
						const { dispose } = await os.popupAsyncWithDialog(import('@/components/MkImageFrameEditorDialog.vue').then(x => x.default), {
							params: preset.params,
							image: item.file,
							imageCaption: item.caption ?? null,
							imageFilename: item.uploadName ?? item.name,
						}, {
							ok: (params) => {
								change(params);
							},
							closed: () => dispose(),
						});
					},
				}))],
			});
		}

		// Composer tiles already expose Remove. Only the standalone uploader
		// can start a single upload without changing the post's attachment order.
		if (!options.inlineUpload && editable) {
			menu.push({
				type: 'divider',
			});
			if (!uploading.value) {
				menu.push({
					icon: 'ti ti-upload',
					text: i18n.ts.upload,
					action: () => {
						void uploadOne(item);
					},
				});
			}
			menu.push({
				icon: 'ti ti-x',
				text: i18n.ts.remove,
				danger: true,
				action: () => {
					removeItem(item);
				},
			});
		} else if (item.preprocessing) {
			menu.push({
				icon: 'ti ti-x',
				text: i18n.ts.remove,
				danger: true,
				action: () => {
					if (item.preprocessing) removeItem(item);
				},
			});
		} else if (item.uploading) {
			menu.push({
				icon: 'ti ti-cloud-pause',
				text: i18n.ts.abort,
				danger: true,
				action: () => {
					if (item.abort != null) {
						item.abort();
					}
				},
			});
		}

		return menu;
	}

	async function uploadOne(item: UploaderItem): Promise<boolean> {
		if (uploading.value || item.preprocessing || item.uploaded || !items.value.includes(item)) return false;
		item.uploadFailed = false;
		item.aborted = false;
		item.uploading = true;
		item.progress = null;

		const { filePromise, abort } = uploadFile(item.preprocessedFile ?? item.file, {
			postMedia: options.postMedia || uploaderFeatures.value.attachment,
			inlineUpload: options.inlineUpload,
			name: getTransferName(item),
			folderId: options.folderId === undefined ? ($i.isAdmin ? prefer.s.uploadFolder : null) : options.folderId,
			isSensitive: isSensitiveForced() || (item.isSensitive ?? false),
			caption: item.caption ?? null,
			onProgress: (progress) => {
				if (item.abort !== cancel) return;
				if (item.progress == null) {
					item.progress = { max: progress.total, value: progress.loaded };
				} else {
					item.progress.value = progress.loaded;
					item.progress.max = progress.total;
				}
			},
		});

		// A cancelled request can settle after a retry has already started.
		function cancel() {
			if (item.abort !== cancel) return;
			item.abort = null;
			item.aborted = true;
			item.progress = null;
			item.uploading = false;
			item.uploadFailed = !options.inlineUpload;
			abort();
		}

		item.abort = cancel;

		try {
			const file = await filePromise;
			if (item.abort !== cancel) return false;
			item.uploaded = file;
		} catch (err) {
			if (item.abort !== cancel) return false;
			// uploadFile handles specific errors. Keep the failed item for retry.
			item.uploadFailed = !options.inlineUpload || !(err instanceof UploadAbortedError);
			item.progress = null;
			return false;
		} finally {
			if (item.abort === cancel) {
				item.abort = null;
				item.uploading = false;
			}
		}
		events.emit('itemUploaded', { item });
		return true;
	}

	async function upload() {
		if (!readyForUpload.value) return;
		// The composer removes each successful item synchronously. Keep the same
		// reactive objects so in-flight cancellation and menu actions stay valid.
		const pending = items.value.filter(item => !item.uploaded);
		for (const item of pending) {
			item.aborted = false;
			item.uploadFailed = false;
		}

		for (const item of pending) {
			if (item.aborted) break;
			if (!items.value.includes(item)) continue;
			if (!await uploadOne(item)) break;
		}
	}

	function abortAll() {
		for (const item of items.value) {
			if (item.uploaded != null) {
				continue;
			}

			if (item.abortPreprocess != null) {
				item.abortPreprocess();
			}

			if (item.abort != null) {
				item.abort();
			}
			item.aborted = true;
		}
	}

	async function preprocess(item: UploaderItem): Promise<void> {
		if (!items.value.includes(item) || item.uploading || item.uploaded || item.preprocessing) return;
		item.preprocessing = true;
		item.preprocessProgress = null;

		try {
			if (IMAGE_EDITING_SUPPORTED_TYPES.includes(item.file.type)) {
				const image = await window.createImageBitmap(item.file);
				try {
					if (items.value.includes(item)) await processImage(item, image);
				} finally {
					image.close();
				}
			} else if (VIDEO_COMPRESSION_SUPPORTED_TYPES.includes(item.file.type)) {
				await preprocessForVideo(item);
			}
		} catch (err) {
			if (items.value.includes(item) && !item.aborted) console.error('Failed to preprocess media', err);
		} finally {
			item.preprocessing = false;
			item.preprocessProgress = null;
		}
	}

	function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
		return new Promise((resolve, reject) => {
			canvas.toBlob(blob => {
				if (blob) resolve(blob);
				else reject(new Error('Failed to convert canvas to blob'));
			}, 'image/png');
		});
	}

	async function processImage(item: UploaderItem, imageBitmap: ImageBitmap) {
		let preprocessedFile: Blob | File = item.file;

		const needsWatermark = item.watermarkLayers != null && IMAGE_EDITING_SUPPORTED_TYPES.includes(preprocessedFile.type) && $i.policies.watermarkAvailable;
		if (needsWatermark && item.watermarkLayers != null) {
			const canvas = window.document.createElement('canvas');
			const WatermarkRenderer = await import('@/utility/watermark/WatermarkRenderer.js').then(x => x.WatermarkRenderer);
			const renderer = new WatermarkRenderer({
				canvas: canvas,
				renderWidth: imageBitmap.width,
				renderHeight: imageBitmap.height,
				image: imageBitmap,
			});

			try {
				await renderer.render(item.watermarkLayers);
				preprocessedFile = await canvasToPng(canvas);
			} finally {
				renderer.destroy();
			}
			if (!items.value.includes(item)) return;
		}

		const needsImageFrame = item.imageFrameParams != null && IMAGE_EDITING_SUPPORTED_TYPES.includes(preprocessedFile.type);
		if (needsImageFrame && item.imageFrameParams != null) {
			const canvas = window.document.createElement('canvas');
			const ExifReader = await import('exifreader');
			const exif = await ExifReader.load(await item.file.arrayBuffer());
			const ImageFrameRenderer = await import('@/utility/image-frame-renderer/ImageFrameRenderer.js').then(x => x.ImageFrameRenderer);
			const image = await window.createImageBitmap(preprocessedFile);
			const frameRenderer = new ImageFrameRenderer({
				canvas,
				image,
				exif,
				caption: item.caption ?? null,
				filename: item.uploadName ?? item.name,
			});

			try {
				await frameRenderer.render(item.imageFrameParams);
				preprocessedFile = await canvasToPng(canvas);
			} finally {
				image.close();
				frameRenderer.destroy();
			}
			if (!items.value.includes(item)) return;
		}

		item.compressedSize = null;
		item.suffix = '';

		const compressionSettings = imageCompression(imageBitmap.width, imageBitmap.height);
		const needsCompress = compressionSettings && IMAGE_EDITING_SUPPORTED_TYPES.includes(preprocessedFile.type) && !(await isAnimated(preprocessedFile));

		if (needsCompress && items.value.includes(item)) {
			const config = {
				mimeType: isWebpSupported() ? 'image/webp' as const : preprocessedFile.type === 'image/jpeg' ? 'image/jpeg' as const : 'image/png' as const,
				maxWidth: compressionSettings.maxWidth,
				maxHeight: compressionSettings.maxHeight,
				quality: compressionSettings.quality,
			};

			try {
				const result = await readAndCompressImage(preprocessedFile, config);
				if (result.size > 0 && result.size < preprocessedFile.size) {
					// Keep the original when encoding does not save space.
					preprocessedFile = result;
					item.compressedSize = result.size;
					const extension = mimeTypeMap[result.type as keyof typeof mimeTypeMap];
					const baseUploadName = item.uploadName ?? item.name;
					item.uploadName = extension ? replaceFileExtension(baseUploadName, `.${extension}`) : baseUploadName;
				}
			} catch (err) {
				console.error('Failed to resize image', err);
			}
		}

		updateItemObjectUrls(item, preprocessedFile);
		item.preprocessedFile = markRaw(preprocessedFile);
	}

	async function preprocessForVideo(item: UploaderItem): Promise<void> {
		const mediabunny = await import('mediabunny');
		if (!items.value.includes(item)) return;

		const input = new mediabunny.Input({
			source: new mediabunny.BlobSource(item.file),
			formats: mediabunny.ALL_FORMATS,
		});
		try {
			const output = new mediabunny.Output({
				target: new mediabunny.BufferTarget(),
				format: new mediabunny.Mp4OutputFormat(),
			});

			const track = await input.getPrimaryVideoTrack();
			if (!track || !items.value.includes(item)) return;
			const dimensions = videoDimensions(await track.getDisplayWidth(), await track.getDisplayHeight());
			const currentConversion = await mediabunny.Conversion.init({
				input,
				output,
				video: {
					...dimensions,
					bitrate: mediabunny.QUALITY_MEDIUM,
				},
				audio: {
					// Explicitly keep audio (don't discard) and copy it if possible
					// without re-encoding to avoid WebCodecs limitations on iOS Safari
					discard: false,
				},
			});

			if (!items.value.includes(item)) return;
			currentConversion.onProgress = newProgress => item.preprocessProgress = newProgress;

			item.abortPreprocess = () => {
				item.abortPreprocess = null;
				void currentConversion.cancel().catch(err => console.warn('Video conversion cancellation failed', err));
				item.preprocessing = false;
				item.preprocessProgress = null;
			};

			await currentConversion.execute();

			const buffer = output.target.buffer;
			if (!items.value.includes(item) || !item.abortPreprocess || !buffer?.byteLength || buffer.byteLength >= item.file.size) return;
			const compressed = new Blob([buffer], { type: output.format.mimeType });
			updateItemObjectUrls(item, compressed);
			item.preprocessedFile = markRaw(compressed);
			item.compressedSize = buffer.byteLength;
			item.uploadName = replaceFileExtension(item.uploadName ?? item.name, '.mp4');
		} finally {
			item.abortPreprocess = null;
			input.dispose();
		}
	}

	function reset() {
		for (const item of items.value) {
			revokeItemObjectUrls(item);
		}

		abortAll();
		items.value = [];
	}

	function dispose() {
		reset();
	}

	onUnmounted(() => {
		dispose();
	});

	return {
		items,
		addFiles,
		removeItem,
		abortAll,
		reset,
		dispose,
		upload,
		getMenu,
		uploading,
		readyForUpload,
		allItemsUploaded: computed(() => items.value.every(item => item.uploaded != null)),
		events,
	};
}
