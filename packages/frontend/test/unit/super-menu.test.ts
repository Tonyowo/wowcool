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

test('lookup is a menu action, only while available, and generic searches skip unrelated fields', async () => {
	const action = vi.fn();
	const users = { text: '用户管理', to: '/admin/users' };
	const lookup = { type: 'button' as const, text: '查找用户或文件', search: { key: 'adminLookup', keywords: ['文件 ID'] }, action };
	const def = [{ items: [lookup, users, { text: '管理团队', to: '/admin/team' }] }];
	const page = render(MkSuperMenu, { global, props: { def, searchIndex: [
		{ id: 'name', path: '/admin/settings', label: '管理员名称', keywords: [], texts: [] },
		{ id: 'user', path: '/admin/email-settings', label: '用户名', keywords: [], texts: [] },
	] } });
	const input = page.getByRole('searchbox');
	await fireEvent.update(input, '用户');
	expect(page.getAllByRole('link')).toHaveLength(1);
	await fireEvent.keyDown(input, { key: 'Enter' });
	expect(navigate).toHaveBeenLastCalledWith('/admin/users');
	await fireEvent.keyDown(input, { key: 'ArrowUp' });
	await fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
	await fireEvent.keyDown(input, { key: 'Enter', repeat: true });
	expect(action).not.toHaveBeenCalled();
	await fireEvent.keyDown(input, { key: 'Enter' });
	expect(action).toHaveBeenCalledTimes(1);
	await fireEvent.update(input, '管理员');
	expect(page.getByRole('link').getAttribute('href')).toBe('/admin/team');
	await fireEvent.update(input, '管理员名称');
	expect(page.getByRole('link').getAttribute('href')).toBe('/admin/settings#name');
	await fireEvent.update(input, '查找');
	await fireEvent.click(page.getByRole('button', { name: lookup.text }));
	expect(action).toHaveBeenCalledTimes(2);
	await page.rerender({ def: [{ items: [users] }], searchIndex: [] });
	await fireEvent.keyDown(input, { key: 'Enter' });
	expect(action).toHaveBeenCalledTimes(2);
	expect(navigate).toHaveBeenCalledTimes(1);
});

test.each(['黑名单', '黑名單', 'Blocked users', 'ブロックしたユーザー'])('search opens the active list, not the export field (%s)', async label => {
	const base = { keywords: [], texts: [] };
	const page = render(MkSuperMenu, { global, props: { def: [{ items: [{ text: '屏蔽与拉黑', to: '/settings/mute-block' }] }], searchIndex: [
		{ ...base, id: 'archive', path: '/settings/account-data', label: '导出' },
		{ ...base, id: 'export', parentId: 'archive', label },
		{ ...base, id: 'privacy', path: '/settings/mute-block', label: '屏蔽与拉黑' },
		{ ...base, id: 'blocked', parentId: 'privacy', label },
		{ ...base, id: 'muted', parentId: 'privacy', label: '已屏蔽的用户' },
	] } });
	const input = page.getByRole('searchbox');
	for (const [q, target] of [[label, '/settings/mute-block#blocked'], ['取消屏蔽', '/settings/mute-block#muted'], ['导出黑名单', '/settings/account-data#archive']]) {
		await fireEvent.update(input, q);
		expect(page.getByRole('link').getAttribute('href')).toBe(target);
	}
});

test('a task shortcut still opens its page when a child field contains the same word', async () => {
	const path = '/settings/notifications';
	const page = render(MkSuperMenu, { global, props: { def: [{ items: [{ text: '通知与提示音', to: path }] }], searchIndex: [
		{ id: 'notifications', path, label: '通知与提示音', keywords: [], texts: [] },
		{ id: 'merge', parentId: 'notifications', label: '合并提醒', keywords: [], texts: [] },
	] } });
	const input = page.getByRole('searchbox');
	await fireEvent.update(input, '提醒');
	expect(page.getByRole('link').getAttribute('href')).toBe(path);
	await fireEvent.update(input, '合并提醒');
	expect(page.getByRole('link').getAttribute('href')).toBe(path + '#merge');
});

test('everyday Chinese queries go directly to the matching control, including a nested account section', async () => {
	const base = { texts: [], keywords: [] };
	const page = render(MkSuperMenu, { global, props: {
		def: [{ items: [{ text: '导航与布局', to: '/settings/navbar' }] }],
		searchIndex: [
			{ ...base, path: '/settings/security', id: 'security', label: '账号安全' },
			{ ...base, parentId: 'security', id: 'password', label: '修改密码' },
			{ ...base, path: '/settings/accounts', id: 'accounts', label: '账号管理' },
			{ ...base, parentId: 'accounts', id: 'info', label: '账号信息与注销' },
			{ ...base, parentId: 'info', id: 'closeAccount', label: '永久注销账号' },
			{ ...base, path: '/settings/privacy', id: 'privacy', label: '隐私与私聊' },
			{ ...base, parentId: 'privacy', id: 'chatScope', label: '谁能私聊我' },
		],
	} });
	const input = page.getByRole('searchbox');
	for (const [query, target] of [
		['换密码', '/settings/security#password'],
		['谁可以私信我', '/settings/privacy#chatScope'],
		['设置首页', '/settings/navbar'],
		['注销', '/settings/accounts#closeAccount'],
		['删除账号', '/settings/accounts#closeAccount'],
	]) {
		await fireEvent.update(input, query);
		expect(page.getByRole('link').getAttribute('href')).toBe(target);
	}
	expect(navigate).not.toHaveBeenCalled();
});

test('task phrases cannot create admin destinations that disappear after a role change', async () => {
	const items = [
		{ text: '账号认证', to: '/admin/verification' },
		{ text: '管理团队', to: '/admin/team' },
		{ text: '举报处理', to: '/admin/abuses' },
	];
	const page = render(MkSuperMenu, { global, props: { def: [{ items }], searchIndex: [] } });
	const input = page.getByRole('searchbox');
	for (const [query, target] of [['查举报', '/admin/abuses'], ['加v', '/admin/verification'], ['任命站务', '/admin/team']]) {
		await fireEvent.update(input, query);
		expect(page.getByRole('link').getAttribute('href')).toBe(target);
	}
	await page.rerender({ def: [{ items: items.slice(2) }] });
	expect(page.queryByRole('link')).toBeNull();
	await fireEvent.update(input, '加V');
	expect(page.queryByRole('link')).toBeNull();
	await fireEvent.update(input, '查举报');
	expect(page.getByRole('link').getAttribute('href')).toBe('/admin/abuses');
});
