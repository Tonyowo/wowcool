/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { host } from '@@/js/config.js';
import Accounts from '@/pages/settings/accounts.vue';
import { i18n } from '@/i18n.js';

const actions = vi.hoisted(() => ({
	signout: vi.fn(), current: vi.fn(() => true), confirm: vi.fn(), popupMenu: vi.fn(), alert: vi.fn(), getAccountWithSigninDialog: vi.fn(),
	getAccountWithSignupDialog: vi.fn(), removeAccount: vi.fn(), switchAccount: vi.fn(),
}));
vi.mock('@/signout.js', () => actions);
vi.mock('@/pages/settings/session.js', () => ({ settingsSession: () => actions.current }));
vi.mock('@/preferences.js', () => ({ prefer: { r: { devMode: { value: false } } } }));
vi.mock('@/pages/settings/migration.vue', () => ({ default: {} }));
vi.mock('@/components/MkButton.vue', () => ({ default: {} }));
vi.mock('@/components/MkInfo.vue', () => ({ default: {} }));
vi.mock('@/components/MkKeyValue.vue', () => ({ default: {} }));
vi.mock('@/pages/settings/reveal-search.js', () => ({ useRevealSearch: () => ({}) }));
vi.mock('@/components/MkRolePreview.vue', () => ({ default: {} }));
vi.mock('@/components/MkFolder.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/i.js', () => ({ ensureSignin: () => ({ id: 'me', username: 'alice' }) }));
vi.mock('@/instance.js', () => ({ instance: { disableRegistration: true } }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/os.js', () => actions);
vi.mock('@/accounts.js', () => ({
	...actions,
	accountList: () => [{ host, id: 'me', username: 'alice' }, { host, id: 'bob', username: 'bob', token: 'session' }],
}));
vi.mock('@/pages/settings/account-panel.vue', () => ({ default: { template: '<main><slot/></main>' } }));

const global = { stubs: {
	SearchMarker: { template: '<div><slot/></div>' },
	MkAvatar: true, MkUserName: true, MkTime: true, MkKeyValue: true,
	SearchLabel: { template: '<span><slot/></span>' },
} };

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('the current account is informational and adding a saved login does not repeat guest registration', async () => {
	actions.getAccountWithSigninDialog.mockResolvedValue(null);
	actions.getAccountWithSignupDialog.mockResolvedValue(null);
	const page = render(Accounts, { global });
	expect(page.getAllByText('@alice')).toHaveLength(1);
	expect(page.getByText('@alice').closest('button')).toBeNull();
	expect(page.queryByText(i18n.ts.invitationRequiredToRegister)).toBeNull();
	await fireEvent.click(page.getByText(i18n.ts._communityAccount.add));
	expect(actions.getAccountWithSigninDialog).toHaveBeenCalledOnce();
	expect(page.queryByText(i18n.ts._communityLayout.newAccount)).toBeNull();
	expect(actions.getAccountWithSignupDialog).not.toHaveBeenCalled();
	expect(actions.popupMenu).not.toHaveBeenCalled();
});

test('switching and removing another account are distinct, and removal confirms the device scope', async () => {
	const page = render(Accounts, { global });
	await fireEvent.click(page.getByText('@bob'));
	const [change, remove] = actions.popupMenu.mock.calls[0][0];
	change.action();
	expect(actions.switchAccount).toHaveBeenCalledWith(host, 'bob');
	expect(remove.text).toBe(i18n.ts._communityAccount.removeDevice);
	actions.confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false });
	await remove.action();
	expect(actions.confirm.mock.calls[0][0].text).toContain('@bob');
	expect(actions.removeAccount).not.toHaveBeenCalled();
	actions.removeAccount.mockResolvedValueOnce(false);
	await remove.action();
	expect(actions.removeAccount).toHaveBeenCalledWith(host, 'bob', 'session');
	expect(actions.alert).toHaveBeenCalledWith(expect.objectContaining({ text: i18n.ts._communityAccount.stale }));
});

test('sign out requires confirmation and the same active account', async () => {
	const page = render(Accounts, { global });
	const button = page.getByText(i18n.ts._communityPreferences.exitAccount);
	actions.confirm.mockResolvedValueOnce({ canceled: true }).mockResolvedValue({ canceled: false });
	await fireEvent.click(button);
	expect(actions.signout).not.toHaveBeenCalled();
	actions.current.mockReturnValueOnce(false);
	await fireEvent.click(button);
	expect(actions.signout).not.toHaveBeenCalled();
	await fireEvent.click(button);
	expect(actions.signout).toHaveBeenCalledOnce();
});

test('repeated activation opens only one sign-in dialog and cancel permits another attempt', async () => {
	let cancel!: () => void;
	actions.getAccountWithSigninDialog.mockReturnValueOnce(new Promise(resolve => {
		cancel = () => resolve(null);
	})).mockResolvedValue(null);
	const page = render(Accounts, { global });
	const add = page.getByText(i18n.ts._communityAccount.add);
	await fireEvent.click(add);
	await fireEvent.click(add);
	expect(actions.getAccountWithSigninDialog).toHaveBeenCalledOnce();
	cancel();
	await Promise.resolve();
	await fireEvent.click(add);
	expect(actions.getAccountWithSigninDialog).toHaveBeenCalledTimes(2);
});
