/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import MkSuperMenu from '@/components/MkSuperMenu.vue';
import { i18n } from '@/i18n.js';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('@/router.js', () => ({ useRouter: () => ({ pushByPath: navigate }) }));
vi.mock('@/components/MkInput.vue', () => ({
	default: {
		props: ['modelValue'], emits: ['update:modelValue', 'keydown'], methods: { focus: vi.fn() },
		template: `<div><input type="search" :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" @keydown="$emit('keydown', $event)"/><slot name="suffix"/></div>`,
	},
}));

const groups = (active = '') => [{
	title: 'System', collapsible: true, items: [
		{ to: '/admin/settings', text: 'General', active: active === 'general' },
		{ to: '/admin/email-settings', text: 'Mail', active: active === 'mail' },
	],
}];
const searchIndex = [
	{ id: 'mail', path: '/admin/email-settings', label: 'Mail', keywords: [], texts: [] },
	{ id: 'child', parentId: 'mail', label: 'Mail host', keywords: [], texts: [] },
];
const global = { stubs: {
	MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
	MkResult: { template: '<p>empty</p>' },
} };

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

test('search keeps only visible destinations, including child anchors, and ignores unfinished IME input', async () => {
	const page = render(MkSuperMenu, { global, props: { def: groups(), searchIndex } });
	const input = page.getByRole('searchbox');
	await fireEvent.update(input, '  Mail  ');
	expect(page.getAllByRole('link')).toHaveLength(2);
	await fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
	expect(navigate).not.toHaveBeenCalled();
	expect(page.getByRole('status').textContent).toContain('2');
	await fireEvent.keyDown(input, { key: 'ArrowUp' });
	expect(page.getByRole('status').textContent).toContain('Mail host · 2 / 2');
	await fireEvent.keyDown(input, { key: 'Enter' });
	expect(navigate).toHaveBeenCalledWith('/admin/email-settings#child');
	await fireEvent.update(input, 'General');
	await fireEvent.keyDown(input, { key: 'Enter' });
	expect(navigate).toHaveBeenLastCalledWith('/admin/settings');
	await fireEvent.update(input, 'Mail');
	await page.rerender({ def: [], searchIndex: [] });
	expect(page.queryByRole('link')).toBeNull();
	await fireEvent.keyDown(input, { key: 'Enter' });
	expect(navigate).toHaveBeenCalledTimes(2);
});

test('clearing search preserves expanded groups and follows a changed destination within one group', async () => {
	const page = render(MkSuperMenu, { global, props: { def: groups('general'), searchIndex } });
	const input = page.getByRole('searchbox');
	expect(page.getByRole('button', { name: 'System' }).getAttribute('aria-expanded')).toBe('true');
	await fireEvent.click(page.getByRole('button', { name: 'System' }));
	await fireEvent.update(input, 'Mail');
	await page.rerender({ def: groups('mail') });
	await fireEvent.keyDown(input, { key: 'Escape' });
	expect(page.getByRole('link', { name: 'Mail' }).getAttribute('aria-current')).toBe('page');
	await fireEvent.update(input, 'missing');
	await fireEvent.click(page.getByRole('button', { name: i18n.ts.clear }));
	expect(page.getByRole('button', { name: 'System' }).getAttribute('aria-expanded')).toBe('true');
});

test('Chinese settings shortcuts lead to available destinations only', async () => {
	const def = [{ title: 'Settings', items: [
		{ to: '/settings/privacy', text: 'Privacy', active: false },
		{ to: '/settings/accounts', text: 'Accounts', active: false },
		{ to: '/settings/notifications', text: 'Notifications', active: false },
	] }];
	const page = render(MkSuperMenu, { global, props: { def, searchIndex: [] } });
	const input = page.getByRole('searchbox');
	for (const [query, label] of [['谁能看我的关注', 'Privacy'], ['多账号', 'Accounts'], ['消息合并', 'Notifications']]) {
		await fireEvent.input(input, { target: { value: query } });
		expect(page.getByText(label)).toBeTruthy();
	}
	await fireEvent.input(input, { target: { value: '管理员' } });
	expect(page.queryByText('Accounts')).toBeNull();
	expect(page.queryByText('Notifications')).toBeNull();
});

test('admin task search respects the available destinations', async () => {
	const items = [
		{ to: '/admin/chat-rooms', text: 'Rooms', active: false },
		{ to: '/admin/verification', text: 'Verification', active: false },
		{ to: '/admin/interests', text: 'Categories', active: false },
	];
	const page = render(MkSuperMenu, { global, props: { def: [{ title: 'Admin', items }], searchIndex: [] } });
	const input = page.getByRole('searchbox');
	for (const [query, label] of [['管理字幕组', 'Verification'], ['兴趣群', 'Rooms'], ['历史补录', 'Categories'], ['字幕管理', 'Verification']]) {
		await fireEvent.input(input, { target: { value: query } });
		expect(page.getByText(label)).toBeTruthy();
	}
	await page.rerender({ def: [{ title: 'Staff', items: items.slice(0, 1) }], searchIndex: [] });
	expect(page.queryByText('Verification')).toBeNull();
});

test('repeated anchors with the same path and breadcrumb get one menu result', async () => {
	const page = render(MkSuperMenu, { global, props: {
		def: groups(), searchIndex: [...searchIndex, { ...searchIndex[1], id: 'copy' }],
	} });
	const input = page.getByRole('searchbox');
	await fireEvent.input(input, { target: { value: 'Mail host' } });
	expect(page.getAllByText('Mail host', { exact: false }).filter(item => !item.closest('[role=status]'))).toHaveLength(1);
});

test('an exact field is reached before a page alias and duplicate nested labels collapse', async () => {
	const def = [{ title: 'Settings', items: [
		{ to: '/settings/other', text: '数据与备份', active: false },
		{ to: '/settings/security', text: '账号安全', active: false },
	] }];
	const base = { keywords: [], texts: [] };
	const page = render(MkSuperMenu, { global, props: { def, searchIndex: [
		{ ...base, id: 'security', path: '/settings/security', label: '账号安全' },
		{ ...base, id: 'password', parentId: 'security', label: '修改密码' },
		{ ...base, id: 'repeat', parentId: 'password', label: '修改密码' },
		{ ...base, id: 'profiles', path: '/settings/profiles', label: '设置备份与恢复' },
	] } });
	const input = page.getByRole('searchbox');
	for (const [query, target] of [['密码', '/settings/security#password'], ['恢复设置', '/settings/profiles#profiles']]) {
		await fireEvent.update(input, query);
		expect(page.getAllByRole('link')).toHaveLength(1);
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(navigate).toHaveBeenLastCalledWith(target);
	}
});
