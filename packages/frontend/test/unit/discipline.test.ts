/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import Discipline from '@/components/MkDiscipline.vue';
import { i18n } from '@/i18n.js';

const { api, confirm } = vi.hoisted(() => ({ api: vi.fn(), confirm: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/os.js', () => ({ confirm, success: vi.fn() }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<aside><slot/></aside>' } }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

function view(reportId?: string) {
	return render(Discipline, {
		props: { userId: 'target', reportId },
		global: { stubs: { MkLoading: true, MkTime: true, MkResult: true, MkA: true } },
	});
}

test('starts with history, preserves a reason on collapse and requires confirmation before issuing', async () => {
	api.mockResolvedValue([]);
	confirm.mockResolvedValue({ canceled: true });
	const page = view();
	await page.findByText(i18n.ts._discipline.empty);
	expect(page.queryByRole('textbox')).toBeNull();
	await fireEvent.click(page.getByText(i18n.ts.createNew));
	await fireEvent.update(page.getByRole('textbox'), 'reason');
	await fireEvent.click(page.getByText(i18n.ts.close));
	expect(page.queryByRole('textbox')).toBeNull();
	await fireEvent.click(page.getByText(i18n.ts.createNew));
	expect(page.getByDisplayValue('reason')).toBeTruthy();
	await fireEvent.click(page.getByText(i18n.ts._discipline.issue));
	await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
	expect(api).toHaveBeenCalledOnce();
	expect(page.getByDisplayValue('reason')).toBeTruthy();
});

test('active restrictions and report history do not offer a second action', async () => {
	api.mockResolvedValueOnce([{ id: 'r', reason: 'active restriction', kind: 'freeze', active: true, expiresAt: new Date(Date.now() + 60000).toISOString() }]);
	const account = view();
	await account.findByText('active restriction');
	expect(account.queryByText(i18n.ts.createNew)).toBeNull();
	account.unmount();
	api.mockResolvedValueOnce([]);
	const report = view('report');
	await report.findByText(i18n.ts._discipline.empty);
	expect(report.queryByText(i18n.ts.createNew)).toBeNull();
});

test('retry after a failed history page keeps existing records and the same cursor', async () => {
	const first = Array.from({ length: 20 }, (_, i) => ({ id: String(i), reason: 'entry ' + i, kind: 'warn' }));
	api.mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([{ id: '20', reason: 'older entry', kind: 'warn' }]);
	const page = view();
	await fireEvent.click(await page.findByText(i18n.ts.loadMore));
	await page.findByText(i18n.ts.retry);
	expect(page.queryByText(i18n.ts.loadMore)).toBeNull();
	await fireEvent.click(page.getByText(i18n.ts.retry));
	await page.findByText('older entry');
	expect(page.getByText('entry 0')).toBeTruthy();
	expect(api.mock.calls[2][1]).toMatchObject({ untilId: '19' });
});

test('a notification opens one personal record and live review replaces the appeal form', async () => {
	const { globalEvents } = await import('@/events.js');
	const row = { id: 'mine', kind: 'warn', reason: 'notice' };
	api.mockResolvedValueOnce([row]).mockResolvedValueOnce([{ ...row, appeal: 'please review', decision: 'accept', reply: 'checked', revokedAt: new Date().toISOString() }]);
	const page = render(Discipline, {
		props: { recordId: 'mine' },
		global: { stubs: { MkLoading: true, MkTime: true, MkResult: true, MkA: true } },
	});
	await fireEvent.click(await page.findByText(i18n.ts._discipline.appeal));
	expect(api).toHaveBeenCalledWith('i/discipline', expect.objectContaining({ action: 'list', recordId: 'mine' }));
	globalEvents.emit('disciplineUpdated', 'other');
	expect(api).toHaveBeenCalledOnce();
	globalEvents.emit('disciplineUpdated', 'mine');
	await page.findByText(i18n.ts._discipline.accepted);
	expect(page.queryByRole('textbox')).toBeNull();
	expect(page.queryByText(i18n.ts._discipline.accept)).toBeNull();
});

test('appeals load only the linked report on demand and render its text literally', async () => {
	api.mockResolvedValueOnce([{ id: 'case', kind: 'warn', reason: 'notice', reportId: 'report' }])
		.mockResolvedValueOnce([{ id: 'report', comment: '<b>original</b>', resolutionReason: 'internal' }]);
	const page = render(Discipline, {
		props: { queue: true },
		global: { stubs: { MkLoading: true, MkTime: true, MkResult: true, MkA: true } },
	});
	const summary = await page.findByText(i18n.ts._discipline.originalReport);
	expect(api).toHaveBeenCalledOnce();
	const details = summary.closest('details')!;
	details.open = true;
	await fireEvent(details, new Event('toggle'));
	await page.findByText('<b>original</b>');
	expect(api).toHaveBeenLastCalledWith('admin/abuse-user-reports', { reportId: 'report' });
	expect(page.getByText('internal')).toBeTruthy();
});
