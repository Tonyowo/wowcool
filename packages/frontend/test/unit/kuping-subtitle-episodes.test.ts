/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { defineComponent } from 'vue';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { i18n } from '@/i18n.js';
import Subtitles from '@/pages/kuping-subtitles.vue';

const { api, post, write, replace, confirm } = vi.hoisted(() => ({
	api: vi.fn(), post: vi.fn(), write: vi.fn(), replace: vi.fn(), confirm: vi.fn(),
}));
vi.mock('@/i.js', () => ({ $i: { id: 'group', canPublishSubtitles: true } }));
vi.mock('@/router.js', () => ({ mainRouter: {}, useRouter: () => ({ replace }) }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/os.js', () => ({ post, apiWithDialog: write, confirm }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/pages/kuping-cover.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/components/MkSwitch.vue', () => ({ default: {
	props: ['modelValue'],
	template: `<input type="checkbox" :checked="modelValue" @change="$emit('update:modelValue', $event.target.checked)">`,
} }));

const labels = i18n.ts._subtitles;
const row = {
	user: { id: 'group' }, id: 'edition', work: { title: 'Series', id: 'series', total: 4 },
	revision: 'rev', language: 'ZH', format: 'ASS', source: 'WEB-DL', state: 'public', latest: 0,
	entries: [3, 1, 0].map(episode => ({ episode, url: 'https://example.org/' + episode, note: '', version: 'v1' })),
};

function openPage(props: { workId?: string; subtitleId?: string; editionId?: string; selected?: string }, data = row) {
	api.mockResolvedValue(props.workId ? data.work : [data]);
	return render(defineComponent({
		components: { Subtitles },
		props: ['active', 'route'],
		template: '<KeepAlive><Subtitles v-if="active" v-bind="route"/></KeepAlive>',
	}), { props: { active: true, route: props }, global: { stubs: {
		PageWithHeader: { template: '<main><slot/></main>' },
		MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
		MkUserName: true, MkAvatar: true, MkTime: true, MkLoading: true, MkError: true,
	} } });
}

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('detail, edit and share all target the selected episode, including a batch', async () => {
	const view = openPage({ subtitleId: row.id, selected: '1' });
	const edit = await view.findByText(i18n.ts.edit);
	expect(edit.getAttribute('href')).toBe('/works/subtitles/edit/edition?episode=1');
	await fireEvent.click(view.getByText(labels.batch));
	expect(edit.getAttribute('href')).toBe('/works/subtitles/edit/edition?episode=0');
	await fireEvent.click(view.getByText(labels.share));
	expect(post).toHaveBeenCalledWith({ initialText: expect.stringContaining('/works/subtitles/edition?episode=0') });
	expect(write).not.toHaveBeenCalled();
});

test('a missing episode never silently opens the last edited entry', async () => {
	const view = openPage({ editionId: row.id, selected: '2' });
	expect(await view.findByText(labels.missing)).toBeTruthy();
	expect(view.container.querySelector('form')).toBeNull();
});

test('reopening a clean editor reloads the requested episode and current edition revision', async () => {
	const view = openPage({ editionId: row.id, selected: '1' });
	await view.findByDisplayValue('https://example.org/1');
	await fireEvent.update(view.getByRole('combobox'), '3');
	expect(view.getByDisplayValue('https://example.org/3')).toBeTruthy();
	await view.rerender({ active: false });
	api.mockResolvedValue([{ ...row, revision: 'newer' }]);
	await view.rerender({ active: true });
	await view.findByDisplayValue('https://example.org/1');
	expect(confirm).not.toHaveBeenCalled();
	await fireEvent.click(view.getByRole('checkbox'));
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({ episode: 1, revision: 'newer' });
});

test('reopening the editor asks before leaving another episode with an unfinished edit', async () => {
	const view = openPage({ editionId: row.id, selected: '1' });
	const link = await view.findByDisplayValue('https://example.org/1') as HTMLInputElement;
	await fireEvent.update(view.getByRole('combobox'), '3');
	await fireEvent.update(link, 'https://example.org/revised');
	confirm.mockResolvedValueOnce({ canceled: true });
	await view.rerender({ active: false });
	await view.rerender({ active: true });
	expect(confirm).toHaveBeenCalledOnce();
	expect(link.value).toBe('https://example.org/revised');
	expect((view.getByRole('combobox') as HTMLSelectElement).value).toBe('3');
	expect(api).toHaveBeenCalledOnce();
	confirm.mockResolvedValueOnce({ canceled: false });
	await view.rerender({ active: false });
	await view.rerender({ active: true });
	await view.findByDisplayValue('https://example.org/1');
	expect(write).not.toHaveBeenCalled();
});

test('each episode appears once and canceling a switch keeps the pending edit', async () => {
	const view = openPage({ editionId: row.id, selected: '1' });
	const link = await view.findByDisplayValue('https://example.org/1') as HTMLInputElement;
	const picker = view.container.querySelector('optgroup')!.parentElement as HTMLSelectElement;
	expect(picker.value).toBe('1');
	expect(Array.from(picker.options, option => option.value)).toEqual(['0', '1', '3', '2', '4']);
	await fireEvent.update(link, 'https://example.org/revised');
	confirm.mockResolvedValueOnce({ canceled: true });
	await fireEvent.update(picker, '2');
	expect(picker.value).toBe('1');
	expect(link.value).toBe('https://example.org/revised');
	confirm.mockResolvedValueOnce({ canceled: false });
	await fireEvent.update(picker, '2');
	await waitFor(() => expect(link.value).toBe(''));
	await fireEvent.update(picker, '0');
	expect(link.value).toBe('https://example.org/0');
	await fireEvent.click(view.getByRole('checkbox'));
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	await waitFor(() => expect(replace).toHaveBeenCalledWith('/works/subtitles/:subtitleId', {
		params: { subtitleId: row.id }, query: { episode: '0' },
	}));
	expect(write.mock.calls[0][1]).toMatchObject({ episode: 0, id: row.id, revision: row.revision });
});

test.each(['Video/Hardsub', 'Video/Softsub'])('edits a %s draft without sending file fields or stale authorization', async format => {
	const view = openPage({ editionId: row.id }, { ...row, format, source: '1080p', state: 'draft' });
	const link = await view.findByDisplayValue('https://example.org/3') as HTMLInputElement;
	const checkbox = view.getByRole('checkbox') as HTMLInputElement;
	expect(view.getByText(labels.videoLink)).toBeTruthy();
	expect(view.queryByDisplayValue('ASS')).toBeNull();
	await fireEvent.click(checkbox);
	await fireEvent.click(view.getByText(labels.file));
	expect(link.value).toBe('');
	expect(checkbox.checked).toBe(false);
	await fireEvent.update(link, 'https://example.org/3.ass');
	await fireEvent.update(view.getByDisplayValue('ASS'), 'SRT');
	await fireEvent.click(checkbox);
	await fireEvent.click(view.getByText(labels.video));
	expect(checkbox.checked).toBe(false);
	expect(link.value).toBe('https://example.org/3');
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write).not.toHaveBeenCalled();
	await fireEvent.click(checkbox);
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({ format, source: '1080p', url: 'https://example.org/3', episode: 3 });
	await waitFor(() => expect(checkbox.checked).toBe(false));
});

test.each([
	['Video/Hardsub', labels.burned],
	['Video/Softsub', labels.selectable],
	['SRT', 'SRT'],
])('shows the %s edition and opens its original external link', async (format, name) => {
	const view = openPage({ subtitleId: row.id }, { ...row, format });
	const action = await view.findByText(format === 'SRT' ? labels.get : labels.openVideo);
	expect(action.getAttribute('href')).toBe(row.entries[0].url);
	expect(action.getAttribute('rel')).toContain('noreferrer');
	await fireEvent.click(view.getByText(labels.share));
	expect(post).toHaveBeenCalledWith({ initialText: expect.stringContaining(name) });
	expect(write).not.toHaveBeenCalled();
});

test('file and video retain separate URLs, version notes and sources during composition', async () => {
	const view = openPage({ editionId: row.id }, { ...row, state: 'draft' });
	const link = await view.findByDisplayValue('https://example.org/3') as HTMLInputElement;
	const note = view.container.querySelector('textarea')!;
	await fireEvent.update(note, 'ASS timing fixes');
	await fireEvent.update(view.getByDisplayValue('v1'), 'v2');
	await fireEvent.click(view.getByText(labels.video));
	expect(note.value).toBe('');
	expect(link.value).toBe('');
	expect(view.getByDisplayValue('v1')).toBeTruthy();
	await fireEvent.update(note, 'New video encode');
	await fireEvent.click(view.getByText(labels.file));
	expect(note.value).toBe('ASS timing fixes');
	expect(view.getByDisplayValue('v2')).toBeTruthy();
	expect(view.getByDisplayValue('WEB-DL')).toBeTruthy();
	expect(link.value).toBe('https://example.org/3');
});

test('new file and video editions share the initial selection but keep their own language and episode', async () => {
	const view = openPage({ workId: row.work.id });
	const language = await view.findByPlaceholderText('ZH / JA');
	const link = view.getByPlaceholderText('https://');
	const picker = view.getByRole('combobox') as HTMLSelectElement;
	await fireEvent.update(language, 'ZH');
	await fireEvent.update(picker, '3');
	await fireEvent.update(link, 'https://example.org/3.ass');
	await fireEvent.click(view.getByText(labels.video));
	expect(picker.value).toBe('3');
	expect(view.getByDisplayValue('ZH')).toBeTruthy();
	await fireEvent.update(language, 'JA');
	await fireEvent.update(picker, '0');
	await fireEvent.update(link, 'https://example.org/batch.mp4');
	await fireEvent.update(view.getByPlaceholderText('1080p MP4'), '720p');
	await fireEvent.click(view.getByText(labels.file));
	expect(picker.value).toBe('3');
	expect(view.getByDisplayValue('ZH')).toBeTruthy();
	expect(view.getByDisplayValue('https://example.org/3.ass')).toBeTruthy();
	await fireEvent.click(view.getByText(labels.video));
	expect(picker.value).toBe('0');
	expect(view.getByDisplayValue('JA')).toBeTruthy();
	await fireEvent.click(view.getByRole('checkbox'));
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({ format: 'Video/Hardsub', episode: 0, language: 'JA', url: 'https://example.org/batch.mp4' });
});
