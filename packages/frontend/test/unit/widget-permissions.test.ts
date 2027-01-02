/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/vue';
import { createApp } from 'vue';
import MkWidgets from '@/components/MkWidgets.vue';
import register, { widgets } from '@/widgets/index.js';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';

const viewer = vi.hoisted(() => ({ isAdmin: false, isModerator: true }));
vi.mock('@/i.js', () => ({ $i: viewer, iAmAdmin: false, iAmModerator: true }));
vi.mock('@/instance.js', () => ({ instance: { federation: 'none' } }));
vi.mock('@/os.js', () => ({ contextMenu: vi.fn() }));
vi.mock('@/components/MkSelect.vue', () => ({
	default: {
		props: ['items', 'modelValue'],
		template: '<select><option v-for="item in items" :value="item.value">{{ item.label }}</option></select>',
	},
}));
vi.mock('@/components/MkButton.vue', () => ({ default: { template: '<button><slot/></button>' } }));

afterEach(() => {
	cleanup();
	viewer.isAdmin = false;
	instance.federation = 'none';
});

describe('widget permissions', () => {
	test('excludes both server widgets from registration and selection for non-admin moderators', () => {
		const app = createApp({});
		register(app);
		expect(app.component('WidgetServerMetric')).toBeUndefined();
		expect(app.component('WidgetJobQueue')).toBeUndefined();
		expect(widgets).not.toContain('serverMetric');
		expect(widgets).not.toContain('jobQueue');
		expect(app.component('WidgetOnlineUsers')).toBeDefined();
		expect(widgets).toContain('onlineUsers');
	});

	test('keeps inaccessible entries without mounting them in the sidebar or edit mode', async () => {
		const stored = [
			{ id: 'a', name: 'serverMetric', data: { view: 2 } },
			{ id: 'b', name: 'jobQueue', data: { sound: true } },
			{ id: 'c', name: 'federation', data: {} },
			{ id: 'd', name: 'memo', data: {} },
			{ id: 'e', name: '_userList', data: {} },
		];
		const restricted = { setup: vi.fn(() => () => null) };
		const view = render(MkWidgets, {
			props: { widgets: stored, edit: false },
			global: { components: {
				WidgetServerMetric: restricted,
				WidgetJobQueue: restricted,
				WidgetFederation: restricted,
				WidgetMemo: { template: '<div>My memo</div>' },
			} },
		});
		expect(view.getByText('My memo')).toBeDefined();
		expect(restricted.setup).not.toHaveBeenCalled();
		await view.rerender({ edit: true });
		expect(view.getByText('My memo')).toBeDefined();
		expect(view.getAllByTestId('customize-container')).toHaveLength(stored.length);
		expect(view.getByText(`${i18n.ts._widgets.serverMetric} · ${i18n.ts.unavailable}`)).toBeDefined();
		expect(view.getByText(`${i18n.ts.widgets} · ${i18n.ts.unavailable}`)).toBeDefined();
		expect(view.getAllByRole('button', { name: i18n.ts.settings })).toHaveLength(1);
		expect(view.queryByRole('option', { name: i18n.ts._widgets.serverMetric })).toBeNull();
		expect(view.queryByRole('option', { name: i18n.ts._widgets.jobQueue })).toBeNull();
		expect(view.queryByRole('option', { name: i18n.ts._widgets.federation })).toBeNull();
		expect(view.getByRole('option', { name: i18n.ts._widgets.memo })).toBeDefined();
		expect(restricted.setup).not.toHaveBeenCalled();
		expect(view.emitted('updateWidgets')).toBeUndefined();
		expect(view.emitted('removeWidget')).toBeUndefined();
		await fireEvent.click(view.getAllByTestId('customize-container-remove')[0]);
		expect(view.emitted('removeWidget')).toEqual([[stored[0]]]);
	});

	test.each([false, true])('limited federation widgets require admin access (admin: %s)', async isAdmin => {
		viewer.isAdmin = isAdmin;
		instance.federation = 'specified';
		const view = render(MkWidgets, {
			props: { widgets: [{ name: 'federation', id: 'f', data: {} }], edit: false },
			global: { components: { WidgetFederation: { template: '<div>Federation preview</div>' } } },
		});
		expect(view.queryByText('Federation preview') != null).toBe(isAdmin);
		await view.rerender({ edit: true });
		expect(view.queryByText('Federation preview') != null).toBe(isAdmin);
		expect(view.queryByRole('option', { name: i18n.ts._widgets.federation }) != null).toBe(isAdmin);
		expect(view.queryByRole('option', { name: i18n.ts._widgets.instanceCloud }) != null).toBe(isAdmin);
	});

	test('registers and lists both server widgets for admins', async () => {
		vi.resetModules();
		vi.doMock('@/i.js', () => ({ iAmAdmin: true, iAmModerator: true }));
		try {
			const { default: registerAdmin, widgets: available } = await import('@/widgets/index.js');
			const app = createApp({});
			registerAdmin(app);
			expect(app.component('WidgetServerMetric')).toBeDefined();
			expect(app.component('WidgetJobQueue')).toBeDefined();
			expect(available).toContain('serverMetric');
			expect(available).toContain('jobQueue');
		} finally {
			vi.doUnmock('@/i.js');
		}
	});
});
