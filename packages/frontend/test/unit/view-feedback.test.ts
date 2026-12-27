/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cleanup, fireEvent, render } from '@testing-library/vue';
import { afterEach, expect, test, vi } from 'vitest';
import { i18n } from '@/i18n.js';
import { toast } from '@/os.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import MkToast from '@/components/MkToast.vue';
import MkWaitingDialog from '@/components/MkWaitingDialog.vue';
import MkLoading from '@/components/global/MkLoading.vue';
import MkResult from '@/components/global/MkResult.vue';

vi.mock('@/os.js', () => ({ toast: vi.fn(), claimZIndex: () => 1 }));
vi.mock('@/instance.js', () => ({ instance: { infoImageUrl: '/broken' } }));
vi.mock('@/preferences.js', () => ({ prefer: { s: { animation: false } } }));
vi.mock('@/components/MkModal.vue', () => ({
	default: {
		template: '<div data-testid="modal"/>',
		methods: { close(this: { $emit: (name: string) => void }) { this.$emit('closed'); } },
	},
}));

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

test.each([true, false])('releases waiting state once, initially showing=%s', async showing => {
	const view = render(MkWaitingDialog, { props: { showing, success: false }, global: { stubs: { MkLoading: true } } });
	if (showing) await view.rerender({ showing: false });
	else expect(view.queryByTestId('modal')).toBeNull();
	expect(view.emitted('done')).toHaveLength(1);
	expect(view.emitted('closed')).toHaveLength(1);
});

test('reports clipboard denial without claiming success', async () => {
	const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error());
	await copyToClipboard('test');
	expect(write).toHaveBeenCalledOnce();
	expect(toast).toHaveBeenCalledExactlyOnceWith(i18n.ts._viewFeedback.clipboard);
});

test('uses offline advice only while disconnected and preserves custom messages', async () => {
	const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
	const view = render(MkResult, { props: { type: 'error' } });
	expect(view.getByRole('alert').textContent).toContain(i18n.ts._communityRecovery.offline);
	online.mockReturnValue(true);
	window.dispatchEvent(new Event('online'));
	await view.findByText(i18n.ts._viewFeedback.failed);
	await view.rerender({ text: 'specific' });
	expect(view.getByRole('alert').textContent).toContain('specific');
});

test('falls back to a decorative icon when the configured empty image fails', async () => {
	const view = render(MkResult, { props: { type: 'empty' } });
	await fireEvent.error(view.container.querySelector('img')!);
	expect(view.container.querySelector('img')).toBeNull();
	expect(view.getByRole('status').querySelector('.ti-inbox')).not.toBeNull();
});

test('reserves the loading space without flashing, except for explicit actions', async () => {
	const view = render(MkLoading);
	const root = view.container.firstElementChild!;
	const initial = root.className;
	await view.rerender({ delayed: true });
	expect(root.className).toBe(initial);
	await view.rerender({ delayed: false });
	expect(root.className).not.toBe(initial);

	const button = render(MkLoading, { props: { em: true } });
	const indicator = button.container.firstElementChild!;
	const immediate = indicator.className;
	await button.rerender({ delayed: false });
	expect(indicator.className).toBe(immediate);
	await button.rerender({ delayed: true });
	expect(indicator.className).not.toBe(immediate);
});

test('toast actions do not expire in the background or while the button has focus', async () => {
	vi.useFakeTimers();
	const hidden = vi.spyOn(window.document, 'hidden', 'get').mockReturnValue(false);
	const run = vi.fn();
	const view = render(MkToast, { props: { toastId: 1, paused: false, message: 'Saved', action: { label: 'Undo', run } } });
	hidden.mockReturnValue(true);
	window.document.dispatchEvent(new Event('visibilitychange'));
	await vi.advanceTimersByTimeAsync(10000);
	expect(view.getByRole('status').textContent).toBe('Saved');
	hidden.mockReturnValue(false);
	window.document.dispatchEvent(new Event('visibilitychange'));
	const button = view.getByRole('button', { name: 'Undo' });
	button.focus();
	await vi.advanceTimersByTimeAsync(10000);
	expect(view.getByRole('status').textContent).toBe('Saved');
	await fireEvent.click(button);
	expect(run).toHaveBeenCalledOnce();
	expect(view.queryByRole('status')).toBeNull();
});
