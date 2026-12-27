/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { createMfmRenderer } from '@@/js/mfm-renderer.js';

afterEach(cleanup);

test.each([true, false])('position keeps its text and respects advanced MFM = %s', advancedMfm => {
	const renderMfm = createMfmRenderer({
		components: () => ({ Url: {}, Link: {}, Mention: {}, A: {}, Time: {}, Emoji: {}, CustomEmoji: {} }),
		replyVisibleLabel: () => 'locked',
		getOptions: () => ({ advancedMfm, animatedMfm: false }),
	});
	const view = render({ render: () => renderMfm({ text: '$[position.x=2,y=1 你好]' }, { emit: vi.fn() }) });
	expect(view.container.textContent).toBe('你好');
	const text = view.getByText('你好');
	expect(text.style.transform).toBe(advancedMfm ? 'translateX(2em) translateY(1em)' : '');
});
