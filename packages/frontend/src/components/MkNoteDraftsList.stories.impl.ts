/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { StoryObj } from '@storybook/vue3';
import { http, HttpResponse } from 'msw';
import { commonHandlers } from '../../.storybook/mocks.js';
import MkNoteDraftsList from '@/components/MkNoteDraftsList.vue';

export const Default = {
	render: args => ({
		components: { MkNoteDraftsList },
		setup: () => ({ args }),
		template: '<MkNoteDraftsList v-bind="args"/>',
	}),
	args: { scheduled: false },
	parameters: {
		msw: {
			handlers: [
				...commonHandlers,
				http.post('/api/notes/drafts/list', () => HttpResponse.json([])),
			],
		},
	},
} satisfies StoryObj<typeof MkNoteDraftsList>;
