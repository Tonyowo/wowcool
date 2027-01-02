/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { defaultMemoryStorage } from '@/memory-storage.js';
import { i18n } from '@/i18n.js';
import Users from '@/pages/admin/users.vue';
import { parseUserFilter } from '@/pages/admin/user-filter.js';

vi.mock('@/composables/use-reading-position.js', () => ({ useReadingPosition: vi.fn() }));
vi.mock('@/os.js', () => ({}));
vi.mock('@/i.js', () => ({ iAmAdmin: false }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/utility/autocomplete.js', () => ({}));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn() }));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button/>' } }));
vi.mock('@/components/MkUserCardMini.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/components/MkSelect.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/components/MkPagination.vue', () => ({
	default: { props: ['paginator'], template: '<output>{{ JSON.stringify(paginator.computedParams.value) }}</output>' },
}));

afterEach(() => {
	cleanup();
	defaultMemoryStorage.removeItem('admin-users-query');
	vi.useRealTimers();
});

function openRemoteFilters() {
	vi.useFakeTimers();
	defaultMemoryStorage.setItem('admin-users-query', JSON.stringify({ origin: 'remote' }));
	const view = render(Users, { global: { stubs: { MkA: true, PageWithHeader: { template: '<div><slot/></div>' } } } });
	return {
		...view,
		toggle: async () => {
			const expanded = view.queryByRole('button', { expanded: true }) != null;
			const button = view.getByRole('button', { name: expanded ? i18n.ts._communityPanel.collapseFilters : i18n.ts.filter, expanded });
			await fireEvent.click(button);
			expect(button.getAttribute('aria-expanded')).toBe(String(!expanded));
		},
		query: () => JSON.parse(view.container.querySelector('output')!.textContent!),
	};
}

test('collapsing filters keeps the latest domain while delaying the request', async () => {
	const view = openRemoteFilters();
	await view.toggle();
	const input = view.getByLabelText(i18n.ts.host);
	await fireEvent.update(input, 'first.example');
	await vi.advanceTimersByTimeAsync(150);
	await fireEvent.update(input, 'last.example');
	await view.toggle();
	await vi.advanceTimersByTimeAsync(200);
	expect(view.query().hostname).toBe('');
	await vi.advanceTimersByTimeAsync(50);
	expect(view.query()).toMatchObject({ origin: 'remote', hostname: 'last.example' });
	await view.toggle();
	expect((view.getByLabelText(i18n.ts.host) as HTMLInputElement).value).toBe('last.example');
});

test('reset cancels a pending username and domain even before the first search', async () => {
	const view = openRemoteFilters();
	await view.toggle();
	await fireEvent.update(view.getByLabelText(i18n.ts.host), 'last.example');
	await fireEvent.update(view.getByLabelText(i18n.ts.username), 'haru');
	await fireEvent.click(view.getByText(i18n.ts.reset));
	await vi.advanceTimersByTimeAsync(500);
	expect(view.query()).toMatchObject({ origin: 'local', hostname: '', username: '' });
	expect((view.getByLabelText(i18n.ts.username) as HTMLInputElement).value).toBe('');
});

test('searches a pasted federated account by username and exact server', () => {
	expect(parseUserFilter('  @Haru@Photo.Example  ', 'home.example')).toEqual({
		username: 'Haru', hostname: 'photo.example', origin: 'remote',
	});
});

test('uses the local index for an account with the current server name', () => {
	expect(parseUserFilter('Haru@HOME.example:3000', 'home.example:3000')).toEqual({
		username: 'Haru', hostname: '', origin: 'local',
	});
});

test.each(['', '@Haru', 'Haru', 'Haru@', '@@Haru@remote.example', 'haru@host/path', '@a@b@c', 'a@remote server'])('leaves incomplete handles or regular prefixes alone (%s)', input => {
	expect(parseUserFilter(input, 'home.example')).toBeNull();
});

test('user search advertises complete handles and accepts the pasted server without changing the saved filter', async () => {
	const view = openRemoteFilters();
	const input = view.getByLabelText(i18n.ts.username);
	expect(input.getAttribute('placeholder')).toBe(i18n.ts._communityPanel.usernameHint);
	await fireEvent.update(input, '@Haru@Photo.Example');
	await vi.advanceTimersByTimeAsync(250);
	expect(view.query()).toMatchObject({ origin: 'remote', username: 'Haru', hostname: 'photo.example' });
	await fireEvent.update(input, '');
	expect(view.query()).toMatchObject({ origin: 'remote', username: '', hostname: '' });
});
