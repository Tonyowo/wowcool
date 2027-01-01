/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { defineComponent, h, nextTick, reactive, ref, Suspense } from 'vue';
import { refreshCurrentAccount, updateCurrentAccount } from '@/accounts.js';
import { useForm } from '@/composables/use-form.js';
import Email from '@/pages/settings/email.vue';
import Notifications from '@/pages/settings/notifications.vue';
import { i18n } from '@/i18n.js';
import Privacy from '@/pages/settings/privacy.vue';
import Profile from '@/pages/settings/profile.vue';
import Security from '@/pages/settings/security.vue';
import { misskeyApi } from '@/utility/misskey-api.js';

const { save, confirm, session } = vi.hoisted(() => ({
	save: vi.fn(),
	confirm: vi.fn(),
	session: vi.fn(() => true),
}));

function makeAccount() {
	return reactive({
		name: null, description: null, location: null, birthday: null,
		isLocked: true, hideOnlineStatus: false,
		noCrawle: false, preventAiLearning: false, followApprovalLocalSeconds: 86400,
		makeNotesFollowersOnlyBefore: null as number | null, makeNotesHiddenBefore: null as number | null,
		fields: [], followedMessage: 'previous', lang: 'en', isCat: false, isBot: false,
		followingVisibility: 'public', followersVisibility: 'private',
		policies: { chatAvailability: 'unavailable' },
		notificationRecieveConfig: { chatRoomInvitationReceived: { type: 'never' }, workReply: { type: 'list', userListId: 'old' }, mention: { type: 'all' } },
	});
}

let account: ReturnType<typeof makeAccount>;
beforeEach(() => {
	account = makeAccount();
});

vi.mock('@/accounts.js', () => ({ refreshCurrentAccount: vi.fn(), updateCurrentAccount: vi.fn(patch => Object.assign(account, patch)) }));
vi.mock('@/i.js', () => ({ $i: null, iAmModerator: false, iAmAdmin: false, ensureSignin: () => account }));
vi.mock('@/os.js', () => ({ apiWithDialog: save, confirm, alert: vi.fn(), authenticateDialog: async () => ({ canceled: false, result: {} }) }));
vi.mock('@/store.js', () => ({ store: { model: () => ref(null), s: {} } }));
vi.mock('@/utility/achievements.js', () => ({ claimAchievement: vi.fn() }));
vi.mock('@/utility/drive.js', () => ({ chooseDriveFile: vi.fn() }));
vi.mock('@/instance.js', () => ({ instance: { federation: 'none', enableEmail: true } }));
const historyItems = ref<string[]>([]);
vi.mock('@/utility/paginator.js', () => ({ Paginator: class {
	items = historyItems;
	order = ref('newest');
	searchQuery = ref('');
} }));
vi.mock('@/pages/settings/2fa.vue', () => ({ default: { template: '<div/>' } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: vi.fn().mockResolvedValue([]) }));
vi.mock('@/preferences.js', () => ({ prefer: { s: {}, r: { devMode: { value: false } }, model: () => false } }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/pages/settings/session.js', () => ({ settingsSession: () => session }));
vi.mock('@/pages/user/relationship-cache.js', () => ({ invalidateRelationships: vi.fn() }));
vi.mock('@/pages/settings/account-panel.vue', () => ({ default: { template: '<main><slot/></main>' } }));

const global = {
	stubs: {
		SearchMarker: { inheritAttrs: false, template: '<div><slot :isParentOfTarget="false"/></div>' },
		SearchLabel: { template: '<span><slot/></span>' },
		MkPreferenceContainer: true, MkButton: true, MkA: true, MkPagination: true, MkTime: true,
		SearchText: true, MkInfo: true, FormSlot: true, FormSection: true, MkSwitch: true,
	},
} as const;

const controls = {
	...global.stubs,
	MkFolder: { template: '<div><slot/></div>' },
	MkSwitch: {
		props: ['modelValue'],
		template: '<button :aria-pressed="modelValue" @click="$emit(\'update:modelValue\', !modelValue)"><slot name="label"/></button>',
	},
	MkSelect: { props: ['modelValue'], template: '<output><slot name="label"/>{{ modelValue }}</output>' },
	MkInput: { props: ['modelValue'], template: `<label><slot name="label"/><input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)"/></label>` },
	MkAvatar: true, MkTextarea: true, MkDraggable: true,
};

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

test('privacy settings show save only while modified, keep a failed draft and submit changed fields only', async () => {
	const view = render(Privacy, { global });
	const toggle = view.getByRole('switch', { name: i18n.ts.hideOnlineStatus });
	const action = () => view.queryByRole('button', { name: i18n.ts._communityAccount.save });
	expect(action()).toBeNull();
	await fireEvent.click(toggle);
	expect(action()).toBeTruthy();
	await fireEvent.click(toggle);
	expect(action()).toBeNull();
	expect(save).not.toHaveBeenCalled();
	await fireEvent.click(toggle);
	save.mockRejectedValueOnce(new Error('offline'));
	await fireEvent.click(action()!);
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { hideOnlineStatus: true, expectedPrivacy: { hideOnlineStatus: false } });
	expect(action()).toBeTruthy();
	await fireEvent.click(action()!);
	await waitFor(() => expect(action()).toBeNull());
	expect(save).toHaveBeenCalledTimes(2);
	expect(updateCurrentAccount).toHaveBeenCalledExactlyOnceWith({ hideOnlineStatus: true });
});

test('confirming an obsolete unlock cannot undo a newer approval requirement', async () => {
	const view = render(Privacy, { global });
	const toggle = view.getByRole('switch', { name: i18n.ts._communityAccount.approve }) as HTMLInputElement;
	const pending = Promise.withResolvers<{ canceled: boolean }>();
	confirm.mockReturnValueOnce(pending.promise);
	await fireEvent.click(toggle);
	await fireEvent.click(view.getByText(i18n.ts._communityAccount.save));
	expect(confirm).toHaveBeenCalledOnce();
	account.isLocked = false;
	await nextTick();
	account.isLocked = true;
	await nextTick();
	pending.resolve({ canceled: false });
	await waitFor(() => expect(toggle.disabled).toBe(false));
	expect(toggle.checked).toBe(true);
	expect(save).not.toHaveBeenCalled();
});

test('late privacy success cannot overwrite an account update received during the save', async () => {
	const view = render(Privacy, { global });
	const scope = view.getByRole('combobox', { name: i18n.ts._communityAccount.following }) as HTMLSelectElement;
	const pending = Promise.withResolvers<void>();
	save.mockReturnValueOnce(pending.promise);
	await fireEvent.change(scope, { target: { value: 'followers' } });
	await fireEvent.click(view.getByText(i18n.ts._communityAccount.save));
	expect(save).toHaveBeenCalledOnce();
	account.followingVisibility = 'followers';
	await nextTick();
	account.followingVisibility = 'private';
	await nextTick();
	pending.resolve();
	await waitFor(() => expect(refreshCurrentAccount).toHaveBeenCalledWith(true));
	expect(scope.value).toBe('private');
	expect(updateCurrentAccount).not.toHaveBeenCalled();
});

test('a conflicting visibility rule cannot silently overwrite a remote edit or discard other fields', async () => {
	const view = render(Privacy, { global });
	const hide = view.getByRole('switch', { name: i18n.ts.hideOnlineStatus }) as HTMLInputElement;
	const scope = view.getByRole('combobox', { name: i18n.ts.followersVisibility }) as HTMLSelectElement;
	const action = () => view.queryByRole('button', { name: i18n.ts._communityAccount.save });
	await fireEvent.change(scope, { target: { value: 'followers' } });
	await fireEvent.click(hide);
	account.followersVisibility = 'public';
	await nextTick();
	expect(scope.value).toBe('followers');
	expect(action()).toBeNull();
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(save).not.toHaveBeenCalled();
	expect(view.getByRole('status').textContent).toContain(i18n.ts.followersVisibility + ' · ' + i18n.ts.public);
	await fireEvent.click(view.getByText(i18n.ts._communityAccount.useLatest));
	expect(scope.value).toBe('public');
	expect(hide.checked).toBe(true);
	await fireEvent.click(action()!);
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { hideOnlineStatus: true, expectedPrivacy: { hideOnlineStatus: false } });
	await waitFor(() => expect(action()).toBeNull());
});

test('a server conflict refreshes stale settings and accepts a matching remote edit', async () => {
	const view = render(Privacy, { global });
	const scope = view.getByRole('combobox', { name: i18n.ts.followersVisibility }) as HTMLSelectElement;
	account.hideOnlineStatus = true;
	await nextTick();
	expect((view.getByRole('switch', { name: i18n.ts.hideOnlineStatus }) as HTMLInputElement).checked).toBe(true);
	await fireEvent.change(scope, { target: { value: 'followers' } });
	save.mockRejectedValueOnce({ code: 'PRIVACY_CHANGED' });
	await fireEvent.click(view.getByText(i18n.ts._communityAccount.save));
	await waitFor(() => expect(refreshCurrentAccount).toHaveBeenCalledWith(true));
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { followersVisibility: 'followers', expectedPrivacy: { followersVisibility: 'private' } });
	expect(scope.value).toBe('followers');
	account.followersVisibility = 'followers';
	await nextTick();
	expect(view.queryByText(i18n.ts._communityAccount.save)).toBeNull();
	expect(view.queryByText(i18n.ts._communityAccount.useLatest)).toBeNull();
});

test('a timed-out privacy save checks the server without replaying an already applied change', async () => {
	const view = render(Privacy, { global });
	const scope = view.getByRole('combobox', { name: i18n.ts.followersVisibility });
	await fireEvent.change(scope, { target: { value: 'followers' } });
	save.mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));
	vi.mocked(refreshCurrentAccount).mockImplementationOnce(async () => {
		account.followersVisibility = 'followers';
	});
	await fireEvent.click(view.getByText(i18n.ts._communityAccount.save));
	await waitFor(() => expect(view.queryByText(i18n.ts._communityAccount.save)).toBeNull());
	expect(refreshCurrentAccount).toHaveBeenCalledExactlyOnceWith(true);
	expect(save).toHaveBeenCalledOnce();
	expect(updateCurrentAccount).not.toHaveBeenCalled();
});

test('a profile toggle submits only its key and serializes rapid edits after a remote change', async () => {
	const view = render(Profile, { global: { stubs: controls } });
	account.followedMessage = 'remote';
	account.isBot = true;
	await nextTick();
	expect((view.getByLabelText(i18n.ts._profile.followedMessage) as HTMLInputElement).value).toBe('remote');
	expect(save).not.toHaveBeenCalled();
	const toggle = view.getByText(i18n.ts.flagAsBot).closest('button')!;
	expect(toggle.getAttribute('aria-pressed')).toBe('true');
	const pending = Promise.withResolvers<void>();
	save.mockReturnValueOnce(pending.promise);
	await fireEvent.click(toggle);
	await fireEvent.click(toggle);
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { isBot: false });
	pending.resolve();
	await waitFor(() => expect(save).toHaveBeenLastCalledWith('i/update', { isBot: true }));
	expect(account.followedMessage).toBe('remote');
	expect(account.isBot).toBe(true);
});

function renderHistory() {
	return render(Privacy, { global: { stubs: {
		...controls,
		FormSlot: { template: '<div><slot/></div>' },
		FormSection: { template: '<div><slot/></div>' },
		MkDisableSection: { template: '<div><slot/></div>' },
		MkSelect: {
			props: ['modelValue', 'ariaLabel', 'items'],
			template: `<select :aria-label="ariaLabel" :value="modelValue" @change="$emit('update:modelValue', $event.target.value)"><option v-for="item in items" :value="item.value">{{ item.label }}</option></select>`,
		},
	} } });
}

test.each(['makeNotesHiddenBefore', 'makeNotesFollowersOnlyBefore'] as const)('clearing %s never removes the saved limit, even on another setting change', async key => {
	account[key] = 1700000000;
	const view = renderHistory();
	const date = view.container.querySelector('input[type=date]')!;
	await fireEvent.update(date, '');
	expect(view.getByText(i18n.ts._communityAccount.historyDateRequired)).toBeTruthy();
	expect(view.getByText(i18n.ts.save).hasAttribute('disabled')).toBe(true);
	await fireEvent.click(view.getByText(i18n.ts.preventAiLearning).closest('button')!);
	expect(misskeyApi).toHaveBeenCalledExactlyOnceWith('i/update', { preventAiLearning: true });
	expect(save).not.toHaveBeenCalled();
	expect(account[key]).toBe(1700000000);
	await fireEvent.update(view.getByRole('combobox', { name: i18n.ts._accountSettings[key] }), 'off');
	await fireEvent.click(view.getByText(i18n.ts.save));
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { [key]: null, expectedPrivacy: { [key]: 1700000000 } });
	expect(account[key]).toBeNull();
});

test('a failed date edit can retry once and saves only the local midnight cutoff', async () => {
	account.makeNotesHiddenBefore = 1700000000;
	const view = renderHistory();
	const date = view.container.querySelector('input[type=date]')!;
	for (const value of ['1969-12-31', '2039-01-01']) {
		await fireEvent.update(date, value);
		expect(view.getByText(i18n.ts.save).hasAttribute('disabled')).toBe(true);
	}
	await fireEvent.update(date, '2025-05-10');
	save.mockRejectedValueOnce(new Error('offline'));
	await fireEvent.click(view.getByText(i18n.ts.save));
	expect(account.makeNotesHiddenBefore).toBe(1700000000);
	const pending = Promise.withResolvers<void>();
	save.mockReturnValueOnce(pending.promise);
	await fireEvent.click(view.getByText(i18n.ts.save));
	await fireEvent.click(view.getByText(i18n.ts.save));
	expect(save).toHaveBeenCalledTimes(2);
	expect(save).toHaveBeenLastCalledWith('i/update', { makeNotesHiddenBefore: new Date(2025, 4, 10).getTime() / 1000, expectedPrivacy: { makeNotesHiddenBefore: 1700000000 } });
	pending.resolve();
	await waitFor(() => expect(view.queryByText(i18n.ts.save)).toBeNull());
});

test('custom periods reject fractional and out-of-range months and respect a competing device edit', async () => {
	account.makeNotesHiddenBefore = -5184000;
	const view = renderHistory();
	const input = view.container.querySelector('input[type=number]')!;
	for (const value of ['0.5', '0', '-3', '829', '']) {
		await fireEvent.update(input, value);
		expect(view.getByText(i18n.ts.save).hasAttribute('disabled')).toBe(true);
	}
	await fireEvent.update(input, '5');
	account.makeNotesHiddenBefore = -86400;
	await nextTick();
	expect(view.getByText(i18n.ts._communityAccount.historyConflict)).toBeTruthy();
	expect(view.getByText(i18n.ts.save).hasAttribute('disabled')).toBe(true);
	await fireEvent.update(input, '2');
	expect(view.container.querySelector('input[type=number]')).toBeNull();
	expect(save).not.toHaveBeenCalled();
	account.makeNotesHiddenBefore = -5184000;
	await nextTick();
	await fireEvent.update(view.container.querySelector('input[type=number]')!, '4');
	await fireEvent.click(view.getByText(i18n.ts.save));
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { makeNotesHiddenBefore: -10368000, expectedPrivacy: { makeNotesHiddenBefore: -5184000 } });
});

test.each(['makeNotesHiddenBefore', 'makeNotesFollowersOnlyBefore'] as const)('matching remote and local %s limits are not conflicts', async key => {
	account[key] = -5184000;
	const view = renderHistory();
	const input = view.container.querySelector('input[type=number]')!;
	await fireEvent.update(input, '4');
	account[key] = -10368000;
	await nextTick();
	expect(view.queryByText(i18n.ts._communityAccount.historyConflict)).toBeNull();
	expect(view.queryByText(i18n.ts.save)).toBeNull();
	await fireEvent.update(input, '5');
	account[key] = -15552000;
	await nextTick();
	expect(view.getByText(i18n.ts._communityAccount.historyConflict)).toBeTruthy();
	await fireEvent.update(input, '6');
	expect(view.queryByText(i18n.ts._communityAccount.historyConflict)).toBeNull();
	expect(view.queryByText(i18n.ts.save)).toBeNull();
	expect(save).not.toHaveBeenCalled();
});

test('a lost confirmation when disabling a cutoff accepts the omitted value from the refreshed account', async () => {
	account.makeNotesHiddenBefore = -86400;
	const view = renderHistory();
	await fireEvent.update(view.getByRole('combobox', { name: i18n.ts._accountSettings.makeNotesHiddenBefore }), 'off');
	save.mockRejectedValueOnce(new Error('lost response'));
	vi.mocked(refreshCurrentAccount).mockImplementationOnce(async () => {
		Reflect.deleteProperty(account, 'makeNotesHiddenBefore');
	});
	await fireEvent.click(view.getByText(i18n.ts.save));
	await waitFor(() => expect(view.queryByText(i18n.ts.save)).toBeNull());
	expect(refreshCurrentAccount).toHaveBeenCalledExactlyOnceWith(true);
	expect(view.queryByText(i18n.ts._communityAccount.historyConflict)).toBeNull();
	expect(save).toHaveBeenCalledOnce();
});

test('a late network error cannot undo an advanced privacy update received on the account stream', async () => {
	const view = renderHistory();
	const pending = Promise.withResolvers<never>();
	vi.mocked(misskeyApi).mockReturnValueOnce(pending.promise);
	const toggle = view.getByText(i18n.ts.preventAiLearning).closest('button')!;
	await fireEvent.click(toggle);
	account.preventAiLearning = true;
	await nextTick();
	pending.reject(new Error('network'));
	await waitFor(() => expect(refreshCurrentAccount).toHaveBeenCalledWith(true));
	expect(toggle.getAttribute('aria-pressed')).toBe('true');
	expect(misskeyApi).toHaveBeenCalledExactlyOnceWith('i/update', { preventAiLearning: true });
});

test('advanced privacy and approval periods follow remote changes without writing them back', async () => {
	account.isLocked = false;
	const view = render(Privacy, { global: { stubs: {
		...controls, FormSlot: { template: '<div><slot/></div>' }, MkDisableSection: { template: '<div><slot/></div>' },
	} } });
	account.preventAiLearning = true;
	account.followApprovalLocalSeconds = 3 * 86400;
	account.makeNotesFollowersOnlyBefore = -86400;
	await nextTick();
	await nextTick();
	expect(view.getByText(i18n.ts.preventAiLearning).closest('button')!.getAttribute('aria-pressed')).toBe('true');
	expect((view.getByLabelText(i18n.ts._followApproval.period) as HTMLInputElement).value).toBe('3');
	expect(save).not.toHaveBeenCalled();
	expect(misskeyApi).not.toHaveBeenCalledWith('i/update', expect.anything());
	await fireEvent.click(view.getByText(i18n.ts._communityPreferences.searchEngine));
	expect(misskeyApi).toHaveBeenCalledWith('i/update', { noCrawle: true });
});

test('canceling account unlock and a stale session both prevent saving', async () => {
	const view = render(Privacy, { global });
	const name = i18n.ts._communityAccount.save;
	await fireEvent.click(view.getByRole('switch', { name: i18n.ts._communityAccount.approve }));
	confirm.mockResolvedValueOnce({ canceled: true });
	await fireEvent.click(view.getByRole('button', { name }));
	expect(save).not.toHaveBeenCalled();
	confirm.mockResolvedValueOnce({ canceled: false });
	session.mockReturnValueOnce(false);
	await fireEvent.click(view.getByRole('button', { name }));
	expect(confirm).toHaveBeenCalledTimes(2);
	expect(session).toHaveBeenCalledOnce();
	expect(save).not.toHaveBeenCalled();
	expect(view.getByRole('button', { name })).toBeTruthy();
});

test('notification edits survive a failed save and a late response cannot update a different session', async () => {
	const view = render(defineComponent({
		setup: () => () => h('main', [h(Suspense, null, { default: () => h(Notifications) })]),
	}), { global });
	const reply = await view.findByRole('combobox', { name: i18n.ts._communityPreferences.reply });
	await fireEvent.change(reply, { target: { selectedIndex: 1 } });
	const action = () => view.getByRole('button', { name: i18n.ts._communityAccount.save });
	save.mockRejectedValueOnce(new Error('offline'));
	await fireEvent.click(action());
	await waitFor(() => expect(action().hasAttribute('disabled')).toBe(false));
	session.mockReturnValueOnce(true).mockReturnValueOnce(false);
	save.mockResolvedValueOnce({ notificationRecieveConfig: { reply: { type: 'following' } } });
	await fireEvent.click(action());
	await waitFor(() => expect(session).toHaveBeenCalledTimes(3));
	expect(updateCurrentAccount).not.toHaveBeenCalled();
	expect(action()).toBeTruthy();
});

test('notification changes preserve unavailable lists and hidden chat settings', async () => {
	const view = render(defineComponent({
		setup: () => () => h('main', [h(Suspense, null, { default: () => h(Notifications) })]),
	}), { global });
	const reply = await view.findByRole('combobox', { name: i18n.ts._communityPreferences.reply });
	const name = i18n.ts._communityAccount.save;
	expect(view.queryByRole('button', { name })).toBeNull();
	await fireEvent.change(reply, { target: { selectedIndex: 1 } });
	account.notificationRecieveConfig = { ...account.notificationRecieveConfig, mention: { type: 'never' } };
	await nextTick();
	const mention = view.getByRole('combobox', { name: i18n.ts._communityPreferences.mention }) as HTMLSelectElement;
	expect(mention.selectedOptions[0].textContent).toBe(i18n.ts._communityPreferences.never);
	const next = {
		mention: { type: 'never' },
		reply: { type: 'following' },
		chatRoomInvitationReceived: { type: 'never' },
		workReply: { type: 'list', userListId: 'old' },
	};
	save.mockResolvedValueOnce({ notificationRecieveConfig: next });
	await fireEvent.click(view.getByRole('button', { name }));
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { notificationConfigPatch: { reply: next.reply }, expectedNotifications: { reply: { type: 'all' } } });
	await waitFor(() => expect(view.queryByRole('button', { name })).toBeNull());
	expect(updateCurrentAccount).toHaveBeenCalledExactlyOnceWith({ notificationRecieveConfig: next });
});

test('sign-in history hides empty actions but still allows closing a filter with no matches', async () => {
	const view = render(Security, { global });
	const filter = () => view.queryByRole('button', { name: i18n.ts.filter });
	const showIp = () => view.queryByRole('button', { name: i18n.ts._communityProtection.showIp });
	expect(filter()).toBeNull();
	expect(showIp()).toBeNull();
	historyItems.value = ['entry'];
	await nextTick();
	expect(showIp()).toBeTruthy();
	await fireEvent.click(showIp()!);
	expect(showIp()).toBeNull();
	window.dispatchEvent(new Event('pagehide'));
	await nextTick();
	expect(showIp()).toBeTruthy();
	await fireEvent.click(filter()!);
	historyItems.value = [];
	await nextTick();
	expect(showIp()).toBeNull();
	expect(filter()?.getAttribute('aria-expanded')).toBe('true');
	await fireEvent.click(filter()!);
	expect(filter()).toBeNull();
});

test('admin saves are single-flight and acknowledge only the submitted snapshot', async () => {
	let finish!: () => void;
	const submit = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
	const form = useForm({ name: 'old', description: 'untouched' }, submit);
	form.state.name = 'first';
	const pending = form.save();
	form.state.name = 'second';
	await form.save();
	form.discard();
	expect(form.saving.value).toBe(true);
	expect(submit).toHaveBeenCalledExactlyOnceWith({ name: 'first', description: 'untouched' }, { name: 'first' });
	finish();
	await pending;
	expect(form.savedState.name).toBe('first');
	expect(form.state.name).toBe('second');
	expect(form.modifiedCount.value).toBe(1);
	expect(form.saving.value).toBe(false);
});

test('failed admin saves retain changes and can be retried', async () => {
	const submit = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
	const form = useForm({ name: 'old' }, submit);
	form.state.name = 'new';
	await expect(form.save()).rejects.toThrow('offline');
	expect(form.savedState.name).toBe('old');
	expect(form.modified.value).toBe(true);
	expect(form.saving.value).toBe(false);
	await form.save();
	expect(form.savedState.name).toBe('new');
	expect(form.modified.value).toBe(false);
});

test('the profile keeps empty optional details collapsed and reveals existing values', () => {
	const blank = render(Profile, { global: { stubs: controls } });
	expect(blank.container.querySelector('details')?.open).toBe(false);
	blank.unmount();
	Object.assign(account, { location: '杭州' });
	const filled = render(Profile, { global: { stubs: controls } });
	expect(filled.container.querySelector('details')?.open).toBe(true);
	expect(filled.getByDisplayValue('杭州')).toBeTruthy();
	expect(save).not.toHaveBeenCalled();
});

test('profile retries a failed edit and accepts the normalized name without resubmitting it', async () => {
	const view = render(Profile, { global: { stubs: controls } });
	const name = view.getByLabelText(i18n.ts._profile.name) as HTMLInputElement;
	const submit = view.getByRole('button', { name: i18n.ts.save }) as HTMLButtonElement;
	expect(submit.disabled).toBe(true);
	await fireEvent.update(name, ' Alice ');
	save.mockRejectedValueOnce(new Error('offline'));
	await fireEvent.click(submit);
	await waitFor(() => expect(submit.disabled).toBe(false));
	expect(name.value).toBe(' Alice ');
	save.mockResolvedValueOnce({ name: 'Alice' });
	await fireEvent.click(submit);
	await waitFor(() => expect(name.value).toBe('Alice'));
	expect(submit.disabled).toBe(true);
	expect(updateCurrentAccount).toHaveBeenCalledExactlyOnceWith({ name: 'Alice' });
});

test('profile ignores a save response after changing accounts', async () => {
	const view = render(Profile, { global: { stubs: controls } });
	await fireEvent.update(view.getByLabelText(i18n.ts._profile.name), 'Alice');
	session.mockReturnValueOnce(true).mockReturnValueOnce(false);
	save.mockResolvedValueOnce({ name: 'Alice' });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.save }));
	await waitFor(() => expect(session).toHaveBeenCalledTimes(2));
	expect(updateCurrentAccount).not.toHaveBeenCalled();
});

test('account email keeps verification separate from social notifications and preserves failed edits', async () => {
	const view = render(Email, { global });
	expect(view.queryByText(i18n.ts._communityPreferences.noticeSounds)).toBeNull();
	expect(view.queryByText(i18n.ts._communityAccount.socialMailHint)).toBeNull();
	const field = view.getByRole('textbox') as HTMLInputElement;
	const email = 'alice@example.test';
	await fireEvent.input(field, { target: { value: email } });
	const action = view.getByRole('button', { name: i18n.ts._communityAccount.save });
	save.mockRejectedValueOnce(new Error('offline'));
	await fireEvent.click(action);
	await waitFor(() => expect(save).toHaveBeenCalledOnce());
	expect(field.value).toBe(email);
	expect(updateCurrentAccount).not.toHaveBeenCalled();
	save.mockResolvedValueOnce({ email, emailVerified: false });
	await fireEvent.click(action);
	await waitFor(() => expect(updateCurrentAccount).toHaveBeenCalledWith({ email, emailVerified: false }));
	expect(view.getByText(i18n.ts.verificationEmailSent)).toBeTruthy();
});

test('follow welcome text survives a failed save, a server refresh and changing settings panels', async () => {
	const options = { global: { stubs: { ...controls, MkButton: { template: '<button><slot/></button>' } } } };
	const view = render(Profile, options);
	const field = view.getByLabelText(i18n.ts._profile.followedMessage) as HTMLInputElement;
	await fireEvent.update(field, 'Hello!');
	const submit = field.closest('details')!.querySelector('button')!;
	save.mockRejectedValueOnce(new TypeError('failed'));
	await fireEvent.click(submit);
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { followedMessage: 'Hello!', expectedProfile: { followedMessage: 'previous' } });
	account.followedMessage = 'other device';
	await nextTick();
	expect(field.value).toBe('Hello!');
	view.unmount();
	const restored = render(Profile, options);
	const next = restored.getByLabelText(i18n.ts._profile.followedMessage) as HTMLInputElement;
	expect(next.value).toBe('Hello!');
	await fireEvent.click(restored.getByText(i18n.ts._communityAccount.keepDraft));
	save.mockResolvedValueOnce({ followedMessage: 'Hello!' });
	await fireEvent.click(next.closest('details')!.querySelector('button')!);
	await waitFor(() => expect(updateCurrentAccount).toHaveBeenCalledWith({ followedMessage: 'Hello!' }));
});

const fieldControls = {
	...controls,
	MkInput: { props: ['modelValue', 'ariaLabel'], template: `<input :aria-label="ariaLabel" :value="modelValue" @input="$emit('update:modelValue', $event.target.value)"/>` },
	MkDraggable: { props: ['modelValue'], template: '<div><slot v-for="(row, index) in modelValue" :item="row" :index="index"/></div>' },
	FormSplit: { template: '<div><slot/></div>' },
};

test('profile submits public edits together and keeps incomplete or failed fields for retry', async () => {
	const options = { global: { stubs: fieldControls, directives: { panel: {} } } };
	const view = render(Profile, options);
	const name = view.getByLabelText(i18n.ts._profile.name);
	const submit = view.getByRole('button', { name: i18n.ts.save }) as HTMLButtonElement;
	const label = view.getByPlaceholderText(i18n.ts._profile.metadataLabel);
	label.closest('details')!.open = true;
	await fireEvent.update(name, 'Alice');
	await fireEvent.update(label, '本命');
	expect(submit.disabled).toBe(true);
	expect(save).not.toHaveBeenCalled();
	await fireEvent.update(view.getByPlaceholderText(i18n.ts._profile.metadataContent), ' 千寻 ');
	const patch = { name: 'Alice', fields: [{ name: '本命', value: '千寻' }] };
	save.mockRejectedValueOnce(new Error('offline'));
	await fireEvent.click(submit);
	await waitFor(() => expect(submit.disabled).toBe(false));
	expect(save.mock.calls[0][1]).toEqual({ ...patch, expectedProfile: { name: null, fields: [] } });
	view.unmount();
	const restored = render(Profile, options);
	expect(restored.getByDisplayValue('本命').closest('details')!.open).toBe(true);
	save.mockResolvedValueOnce(patch);
	await fireEvent.click(restored.getByRole('button', { name: i18n.ts.save }));
	await waitFor(() => expect(updateCurrentAccount).toHaveBeenCalledExactlyOnceWith(patch));
	expect(save.mock.calls[1][1]).toEqual({ ...patch, expectedProfile: { name: null, fields: [] } });
});

test('deleting the last field clears only fields and leaves remote basic changes intact', async () => {
	Object.assign(account, { fields: [{ name: '游戏', value: '星露谷物语' }] });
	const view = render(Profile, { global: { stubs: fieldControls, directives: { panel: {} } } });
	const field = view.getByDisplayValue('游戏');
	field.closest('details')!.open = true;
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.delete + ' 游戏' }));
	Object.assign(account, { name: 'New name' });
	await nextTick();
	save.mockResolvedValueOnce({ fields: [] });
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.save }));
	await waitFor(() => expect(updateCurrentAccount).toHaveBeenCalledExactlyOnceWith({ fields: [] }));
	expect(save.mock.calls[0][1]).toEqual({ fields: [], expectedProfile: { fields: [{ name: '游戏', value: '星露谷物语' }] } });
	expect(account.name).toBe('New name');
});

test('reopening profile reveals a pending deletion of location before saving other edits', async () => {
	Object.assign(account, { location: '杭州' });
	const view = render(Profile, { global: { stubs: controls } });
	await fireEvent.update(view.getByDisplayValue('杭州'), '');
	await nextTick();
	view.unmount();
	const restored = render(Profile, { global: { stubs: controls } });
	expect(restored.getByText(i18n.ts.modified).closest('details')?.open).toBe(true);
	expect(save).not.toHaveBeenCalled();
});

test('accepting a remote nickname keeps unrelated profile drafts across panels', async () => {
	const options = { global: { stubs: controls } };
	const view = render(Profile, options);
	await fireEvent.update(view.getByLabelText(i18n.ts._profile.name), 'Local');
	await fireEvent.update(view.getByLabelText(i18n.ts._communityProfile.location), '杭州');
	view.unmount();
	Object.assign(account, { name: 'Remote' });
	const restored = render(Profile, options);
	await fireEvent.click(restored.getByText(i18n.ts._communityAccount.useLatest));
	expect(restored.getByDisplayValue('Remote')).toBeTruthy();
	expect(restored.getByDisplayValue('杭州')).toBeTruthy();
	expect(save).not.toHaveBeenCalled();
	save.mockResolvedValueOnce({ location: '杭州' });
	await fireEvent.click(restored.getByRole('button', { name: i18n.ts.save }));
	expect(save.mock.calls[0][1]).toEqual({ location: '杭州', expectedProfile: { location: null } });
});

test('notifications require an explicit choice before resubmitting a concurrent edit', async () => {
	const view = render(defineComponent({
		setup: () => () => h('main', [h(Suspense, null, { default: () => h(Notifications) })]),
	}), { global });
	const reply = await view.findByRole('combobox', { name: i18n.ts._communityPreferences.reply });
	await fireEvent.change(reply, { target: { selectedIndex: 1 } });
	Object.assign(account.notificationRecieveConfig, { reply: { type: 'never' } });
	await nextTick();
	await fireEvent.submit(reply.closest('form')!);
	expect(save).not.toHaveBeenCalled();
	await fireEvent.click(view.getByText(i18n.ts._communityAccount.keepDraft));
	expect(save).not.toHaveBeenCalled();
	const patch = { reply: { type: 'following' } };
	save.mockResolvedValueOnce({ notificationRecieveConfig: patch });
	await fireEvent.submit(reply.closest('form')!);
	expect(save).toHaveBeenCalledExactlyOnceWith('i/update', { notificationConfigPatch: patch, expectedNotifications: { reply: { type: 'never' } } });
});

test('a normalized nickname received before a lost response does not trigger a device conflict', async () => {
	const view = render(Profile, { global: { stubs: controls } });
	await fireEvent.update(view.getByLabelText(i18n.ts._profile.name), ' 小夏 ');
	const pending = Promise.withResolvers<never>();
	save.mockReturnValueOnce(pending.promise);
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.save }));
	expect(save.mock.calls[0][1].name).toBe('小夏');
	Object.assign(account, { name: '小夏' });
	await nextTick();
	pending.reject(new TypeError('offline'));
	await nextTick();
	await nextTick();
	expect(view.queryByText(i18n.ts._communityAccount.useLatest)).toBeNull();
	expect(view.getByDisplayValue('小夏')).toBeTruthy();
});

test('a late profile save cannot roll back a newer name from the live session', async () => {
	const view = render(Profile, { global: { stubs: controls } });
	await fireEvent.update(view.getByLabelText(i18n.ts._profile.name), 'First');
	const pending = Promise.withResolvers<{ name: string }>();
	save.mockReturnValueOnce(pending.promise);
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.save }));
	Object.assign(account, { name: 'Latest' });
	await nextTick();
	pending.resolve({ name: 'First' });
	await nextTick();
	await nextTick();
	expect(account.name).toBe('Latest');
	await fireEvent.click(view.getByText(i18n.ts._communityAccount.useLatest));
	expect(view.getByDisplayValue('Latest')).toBeTruthy();
});
