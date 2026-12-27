/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import Registry from '@/pages/registry.vue';
import Keys from '@/pages/registry.keys.vue';
import Value from '@/pages/registry.value.vue';
import { i18n } from '@/i18n.js';

const { api, write, form, confirm, alert } = vi.hoisted(() => ({
	api: vi.fn(), write: vi.fn(), form: vi.fn(), confirm: vi.fn(), alert: vi.fn(),
}));

vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/os.js', () => ({ form, confirm, alert, apiWithDialog: write }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/components/MkInfo.vue', () => ({ default: { template: '<section/>' } }));
vi.mock('@/components/MkKeyValue.vue', () => ({ default: { template: '<section/>' } }));
vi.mock('@/components/form/split.vue', () => ({ default: { template: '<section/>' } }));
vi.mock('@/components/form/section.vue', () => ({ default: { template: '<section/>' } }));
vi.mock('@/components/form/link.vue', () => ({ default: { template: '<section/>' } }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));
vi.mock('@/components/MkCodeEditor.vue', () => ({ default: {
	props: ['modelValue'], emits: ['update:modelValue'],
	template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"/>',
} }));

const global = { stubs: { PageWithHeader: { template: '<main><slot/></main>' }, MkTime: true } };
const path = 'client/preferences/backups';

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test.each(['root', 'scope'])('registry %s creation is create-only for backups and unchanged for other scopes', async location => {
	api.mockResolvedValue([]);
	write.mockResolvedValue(undefined);
	const page = location === 'root' ? render(Registry, { global }) : render(Keys, { global, props: { path, domain: '@' } });
	for (const scope of [path, 'client/preferences/sync']) {
		form.mockResolvedValueOnce({ canceled: false, result: { scope, key: 'desktop', value: '{}' } });
		await fireEvent.click(page.getByRole('button', { name: i18n.ts._registry.createKey }));
		await waitFor(() => expect(write.mock.lastCall?.[1].scope).toEqual(scope.split('/')));
		expect(write.mock.lastCall?.[1].expectedBackupVersion).toBe(scope === path ? null : undefined);
	}
});

test('third-party registry scopes never write into the system backup namespace', async () => {
	api.mockResolvedValue({});
	write.mockResolvedValue(undefined);
	const page = render(Keys, { global, props: { path, domain: 'application' } });
	form.mockResolvedValueOnce({ canceled: false, result: { scope: path, key: 'desktop', value: '{}' } });
	await fireEvent.click(page.getByRole('button', { name: i18n.ts._registry.createKey }));
	await waitFor(() => expect(write).toHaveBeenCalledOnce());
	expect(write.mock.lastCall?.[1].domain).toBe('application');
	expect(write.mock.lastCall?.[1].expectedBackupVersion).toBeUndefined();
});

test('refreshing the saved version preserves subsequent edits and uses the new version for deletion', async () => {
	const refreshed = Promise.withResolvers<unknown>();
	api.mockResolvedValueOnce({ value: 1, backupVersion: 'old' }).mockReturnValueOnce(refreshed.promise);
	confirm.mockResolvedValue({ canceled: false });
	write.mockResolvedValue(undefined);
	const page = render(Value, { global, props: { path: path + '/desktop', domain: '@' } });
	const text = await page.findByRole('textbox') as HTMLTextAreaElement;
	await fireEvent.update(text, '2');
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.save }));
	await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
	expect(write.mock.lastCall?.[1]).toMatchObject({ value: 2, expectedBackupVersion: 'old' });
	await fireEvent.update(text, '3');
	refreshed.resolve({ value: 2, backupVersion: 'new' });
	await refreshed.promise;
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.delete }));
	await waitFor(() => expect(write.mock.lastCall?.[1].expectedBackupVersion).toBe('new'));
	expect(text.value).toBe('3');
});
