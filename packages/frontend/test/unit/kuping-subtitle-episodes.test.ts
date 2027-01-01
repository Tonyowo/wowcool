/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { defineComponent } from 'vue';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import { i18n } from '@/i18n.js';
import { parseSubtitleShare } from '@/utility/subtitle-format.js';
import MkResult from '@/components/global/MkResult.vue';
import SubtitleList from '@/pages/kuping-subtitle-list.vue';
import Subtitles from '@/pages/kuping-subtitles.vue';

const { api, post, write, replace, confirm } = vi.hoisted(() => ({
	api: vi.fn(), post: vi.fn(), write: vi.fn(), replace: vi.fn(), confirm: vi.fn(),
}));
const account = vi.hoisted(() => ({ id: 'group', token: 'session', canPublishSubtitles: true }));
const stored = vi.hoisted(() => ({ ...account }));
vi.mock('@/local-storage.js', async importOriginal => {
	const { miLocalStorage } = await importOriginal<typeof import('@/local-storage.js')>();
	return { miLocalStorage: { ...miLocalStorage, getItemAsJson: (key: string) => key === 'account' ? stored : undefined } };
});
vi.mock('@/i.js', () => ({ $i: account }));
vi.mock('@/router.js', () => ({ mainRouter: {}, useRouter: () => ({ replace }) }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/os.js', () => ({ post, apiWithDialog: write, confirm, alert: vi.fn() }));
vi.mock('@/page.js', () => ({ definePage: vi.fn() }));
vi.mock('@/pages/kuping-cover.vue', () => ({ default: { template: '<span/>' } }));
const labels = i18n.ts._subtitles;
const row = {
	user: { id: 'group' }, id: 'edition', work: { title: 'Series', id: 'series', total: 4 },
	revision: 'rev', language: 'ZH', format: 'ASS', source: 'WEB-DL', state: 'public', latest: 0,
	entries: [3, 1, 0].map(episode => ({ episode, url: 'https://example.org/' + episode, note: '', version: 'v1' })),
};

function openPage(props: { workId?: string; subtitleId?: string; editionId?: string; selected?: string; mode?: string }, data = row) {
	api.mockResolvedValue(props.workId ? data.work : [data]);
	return render(defineComponent({
		components: { Subtitles },
		props: ['active', 'route'],
		template: '<KeepAlive><Subtitles v-if="active" v-bind="route"/></KeepAlive>',
	}), { props: { active: true, route: props }, global: { components: { MkResult }, stubs: {
		PageWithHeader: { template: '<main><slot/></main>' },
		MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
		MkUserName: true, MkAvatar: true, MkTime: true, MkLoading: true, MkError: true,
	} } });
}

afterEach(() => {
	account.canPublishSubtitles = true;
	Object.assign(stored, account);
	cleanup();
	vi.resetAllMocks();
});

function subtitleTab(retry = false) {
	account.canPublishSubtitles = false;
	return render(defineComponent({
		components: { SubtitleList },
		props: ['active', 'workId', 'selectedEpisode'],
		template: '<KeepAlive><SubtitleList v-if="active" :workId="workId" :selectedEpisode="selectedEpisode"/></KeepAlive>',
	}), { props: { active: true, workId: row.work.id }, global: { components: { MkResult }, stubs: {
		MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' },
		MkUserName: true, MkAvatar: true, MkTime: true, MkLoading: true,
		MkError: !retry || { template: '<button @click="$emit(\'retry\')">retry</button>' },
	} } });
}

test('work subtitle tabs link to the exact public file batch and video episode without starting playback or editing', async () => {
	api.mockResolvedValue([
		{ ...row, state: 'draft' }, { ...row, state: 'hidden' }, { ...row, work: { id: 'sibling' } },
		row, { ...row, id: 'video', format: 'Video/Hardsub', latest: 3 }, { ...row, id: 'other' },
	]);
	const view = subtitleTab();
	const links = await view.findAllByRole('link');
	expect(links.map(link => link.getAttribute('href'))).toEqual([
		'/works/subtitles/edition?episode=0', '/works/subtitles/video?episode=3', '/works/subtitles/other?episode=0',
	]);
	expect(links[0].textContent).toContain(labels.batch);
	expect(links[1].textContent).toContain(labels.video);
	expect(links[1].textContent).toContain(i18n.tsx._watchlist.episode({ n: 3 }));
	expect(api).toHaveBeenCalledOnce();
	expect(api).toHaveBeenCalledWith('works/subtitles', { workId: row.work.id, mine: false, state: 'public', offset: 0 }, undefined, expect.any(AbortSignal));
	expect(view.queryByRole('button')).toBeNull();
	expect(write).not.toHaveBeenCalled();
	expect(post).not.toHaveBeenCalled();
});

test('a selected episode overrides latest only when this edition contains it', async () => {
	api.mockResolvedValueOnce([row]).mockResolvedValueOnce([{ ...row, latest: 3, selectedEpisode: 1 }]);
	const view = subtitleTab();
	await view.findByRole('link');
	await view.rerender({ selectedEpisode: 1 });
	const link = await view.findByRole('link');
	expect(link.getAttribute('href')).toBe('/works/subtitles/edition?episode=1');
	expect(link.textContent).toContain(i18n.tsx._watchlist.episode({ n: 1 }));
	expect(api).toHaveBeenLastCalledWith('works/subtitles', expect.objectContaining({ episode: 1 }), undefined, expect.any(AbortSignal));
});

test('an unavailable episode explicitly labels the alternative before linking to it', async () => {
	api.mockResolvedValue([{ ...row, latest: 3 }]);
	const view = subtitleTab();
	await view.rerender({ selectedEpisode: 2 });
	const link = await view.findByRole('link');
	expect(link.textContent).toContain(i18n.tsx._kuping.otherSubtitle({ n: 2 }));
	expect(link.getAttribute('href')).toBe('/works/subtitles/edition?episode=3');
});

test('work subtitle tabs never keep another season, a late response or inaccessible entries on return', async () => {
	const pending = Promise.withResolvers<unknown>();
	api.mockReturnValueOnce(pending.promise).mockResolvedValueOnce([{ ...row, id: 'season2', work: { id: 'two' } }])
		.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'));
	const view = subtitleTab();
	await view.rerender({ workId: 'two' });
	expect(api.mock.calls[0][3].aborted).toBe(true);
	pending.resolve([row]);
	expect((await view.findByRole('link')).getAttribute('href')).toBe('/works/subtitles/season2?episode=0');
	expect(view.queryByRole('button')).toBeNull();
	for (const attempts of [3, 4]) {
		await view.rerender({ active: false });
		await view.rerender({ active: true });
		expect(api).toHaveBeenCalledTimes(attempts);
		expect(view.container.textContent).toBe(attempts === 3 ? labels.empty : '');
	}
});

test('detail, edit and share all target the selected episode, including a batch', async () => {
	const view = openPage({ subtitleId: row.id, selected: '1' });
	const edit = await view.findByText(i18n.ts.edit + ' ' + i18n.tsx._watchlist.episode({ n: 1 }));
	expect(edit.getAttribute('href')).toBe('/works/subtitles/edit/edition?episode=1');
	expect(api).toHaveBeenCalledTimes(1);
	api.mockResolvedValueOnce({ ...row.work, tag: '星空第二季' });
	await fireEvent.click(view.getByText(labels.share));
	await waitFor(() => expect(post).toHaveBeenCalledWith({
		initialText: expect.stringContaining('/works/subtitles/edition?episode=1'),
		initialHashtags: '#星空第二季', localDraftKey: 'subtitle:edition-1:group',
	}));
	expect(api).toHaveBeenLastCalledWith('works/show', { workId: row.work.id }, undefined, expect.any(AbortSignal));
	await fireEvent.click(view.getByText(labels.batch));
	expect(edit.getAttribute('href')).toBe('/works/subtitles/edit/edition?episode=0');
	await fireEvent.click(view.getByText(labels.share));
	expect(post).toHaveBeenLastCalledWith({
		initialText: expect.stringContaining('/works/subtitles/edition?episode=0'),
		initialHashtags: '#星空第二季', localDraftKey: 'subtitle:edition-0:group',
	});
	expect(api).toHaveBeenCalledTimes(2);
	expect(write).not.toHaveBeenCalled();
});

test('manual sharing stays locked until the composer closes', async () => {
	const view = openPage({ subtitleId: row.id, selected: '1' });
	const share = await view.findByText(labels.share);
	const editor = Promise.withResolvers<void>();
	post.mockReturnValueOnce(editor.promise);
	api.mockResolvedValueOnce({ ...row.work, tag: '星空第二季' });
	await fireEvent.click(share);
	await waitFor(() => expect(post).toHaveBeenCalledOnce());
	expect(share.hasAttribute('disabled')).toBe(true);
	await fireEvent.click(share);
	expect(post).toHaveBeenCalledOnce();
	editor.resolve();
	await waitFor(() => expect(share.hasAttribute('disabled')).toBe(false));
});

test('a delayed topic lookup never opens a stale share after changing episodes', async () => {
	const view = openPage({ subtitleId: row.id, selected: '1' });
	const share = await view.findByText(labels.share);
	const lookup = Promise.withResolvers<object>();
	api.mockReturnValueOnce(lookup.promise);
	await fireEvent.click(share);
	await fireEvent.click(share);
	expect(api).toHaveBeenCalledTimes(2);
	await fireEvent.click(view.getByText(labels.batch));
	lookup.resolve({ ...row.work, tag: '星空第二季' });
	await waitFor(() => expect(share.hasAttribute('disabled')).toBe(false));
	expect(post).not.toHaveBeenCalled();
});

test('a different work or a failed lookup never guesses a hashtag or blocks manual sharing', async () => {
	const view = openPage({ subtitleId: 'another' }, { ...row, id: 'another' });
	const share = await view.findByText(labels.share);
	api.mockResolvedValueOnce({ id: 'another-work', tag: '星空第一季' }).mockRejectedValueOnce(new Error('offline'));
	for (let index = 1; index <= 2; index++) {
		await fireEvent.click(share);
		await waitFor(() => expect(share.hasAttribute('disabled')).toBe(false));
		expect(post).toHaveBeenCalledTimes(index);
		expect(post).toHaveBeenLastCalledWith({
			initialText: expect.stringContaining('/works/subtitles/another?episode=3'),
			initialHashtags: undefined, localDraftKey: 'subtitle:another-3:group',
		});
	}
	expect(write).not.toHaveBeenCalled();
});

test('a missing episode never silently opens the last edited entry', async () => {
	const view = openPage({ editionId: row.id, selected: '2' });
	expect(await view.findByText(labels.missing)).toBeTruthy();
	expect(view.container.querySelector('form')).toBeNull();
});

test('a single batch needs no episode picker and still exposes its selected version and source', async () => {
	const view = openPage({ subtitleId: row.id, selected: '0' }, { ...row, entries: [row.entries[2]] });
	const link = await view.findByText(labels.openLink);
	expect(link.getAttribute('href')).toBe(row.entries[2].url);
	expect(view.getByText(labels.batch + ' · v1').getAttribute('aria-live')).toBe('polite');
	expect(view.queryByRole('group', { name: labels.episode })).toBeNull();
});

test.each([{ state: 'hidden' }, { state: 'draft' }, { id: 'wrong-edition' }, { entries: [] }])('an inaccessible or mismatched public detail exposes no actions %o', async data => {
	const view = openPage({ subtitleId: row.id }, { ...row, ...data });
	await view.findByText(labels.missing);
	expect(view.queryByText(labels.openLink)).toBeNull();
	expect(view.queryByText(labels.share)).toBeNull();
	expect(view.container.querySelector('form')).toBeNull();
});

test('episode selection reveals the active button inside the list without moving the document', async () => {
	const view = openPage({ subtitleId: row.id, selected: '0' });
	const list = await view.findByRole('group', { name: labels.episode });
	Object.defineProperties(list, { clientHeight: { value: 188 }, scrollHeight: { value: 420 } });
	list.getBoundingClientRect = () => new DOMRect(0, 120, 320, 188);
	const target = view.getByText(i18n.tsx._watchlist.episode({ n: 3 }));
	target.getBoundingClientRect = () => new DOMRect(0, 372, 80, 40);
	await fireEvent.click(target);
	expect(list.scrollTop).toBe(104);
	expect(window.scrollY).toBe(0);
	expect(view.getByText(labels.openLink).getAttribute('href')).toBe(row.entries[0].url);
});

test('reopening a clean editor reloads the requested episode and current edition revision', async () => {
	const view = openPage({ editionId: row.id, selected: '1' });
	await view.findByDisplayValue('https://example.org/1');
	await fireEvent.update(view.getByRole('combobox', { name: labels.episode }), '3');
	expect(view.getByDisplayValue('https://example.org/3')).toBeTruthy();
	await view.rerender({ active: false });
	api.mockResolvedValue([{ ...row, revision: 'newer' }]);
	await view.rerender({ active: true });
	await view.findByDisplayValue('https://example.org/1');
	expect(confirm).not.toHaveBeenCalled();
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({ episode: 1, revision: 'newer' });
});

test('reopening the editor asks before leaving another episode with an unfinished edit', async () => {
	const view = openPage({ editionId: row.id, selected: '1' });
	const link = await view.findByDisplayValue('https://example.org/1') as HTMLInputElement;
	await fireEvent.update(view.getByRole('combobox', { name: labels.episode }), '3');
	await fireEvent.update(link, 'https://example.org/revised');
	confirm.mockResolvedValueOnce({ canceled: true });
	await view.rerender({ active: false });
	await view.rerender({ active: true });
	expect(confirm).toHaveBeenCalledOnce();
	expect(link.value).toBe('https://example.org/revised');
	expect((view.getByRole('combobox', { name: labels.episode }) as HTMLSelectElement).value).toBe('3');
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
	const picker = view.getByRole('combobox', { name: labels.episode }) as HTMLSelectElement;
	expect(picker.value).toBe('1');
	expect(Array.from(picker.options, option => option.value)).toEqual(['0', '1', '3']);
	await fireEvent.update(link, 'https://example.org/revised');
	confirm.mockResolvedValueOnce({ canceled: true });
	await fireEvent.update(picker, '3');
	expect(picker.value).toBe('1');
	expect(link.value).toBe('https://example.org/revised');
	confirm.mockResolvedValueOnce({ canceled: false });
	await fireEvent.update(picker, '3');
	await waitFor(() => expect(link.value).toBe('https://example.org/3'));
	await fireEvent.update(picker, '0');
	expect(link.value).toBe('https://example.org/0');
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
	expect(view.getByText(labels.videoLink)).toBeTruthy();
	expect(view.queryByDisplayValue('ASS')).toBeNull();
	await fireEvent.click(view.getByText(labels.file));
	expect(link.value).toBe('');
	await fireEvent.update(link, 'https://example.org/3.ass');
	await fireEvent.update(view.getByDisplayValue('ASS'), 'SRT');
	await fireEvent.click(view.getByText(labels.video));
	expect(link.value).toBe('https://example.org/3');
	expect(write).not.toHaveBeenCalled();
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({ format, source: '1080p', url: 'https://example.org/3', episode: 3 });
});

test.each([
	['Video/Hardsub', labels.burned],
	['Video/Softsub', labels.selectable],
	['SRT', 'SRT'],
])('shows the %s edition and opens its original external link', async (format, name) => {
	const view = openPage({ subtitleId: row.id }, { ...row, format });
	const action = await view.findByText(labels.openLink);
	expect(action.getAttribute('aria-label')).toBe(labels.openLink + ' · example.org');
	expect(action.getAttribute('target')).toBe('_blank');
	expect(action.getAttribute('href')).toBe(row.entries[0].url);
	expect(action.getAttribute('rel')).toContain('noreferrer');
	api.mockResolvedValueOnce({ ...row.work, tag: '星空第二季' });
	await fireEvent.click(view.getByText(labels.share));
	await waitFor(() => expect(post).toHaveBeenCalledWith({
		initialText: expect.stringContaining(name),
		initialHashtags: '#星空第二季', localDraftKey: 'subtitle:edition-3:group',
	}));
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

test('new subtitle releases keep the publication reminder visible without a rights checkbox', async () => {
	const view = openPage({ workId: row.work.id });
	await fireEvent.update(await view.findByPlaceholderText('ZH / JA'), 'ZH');
	await fireEvent.update(view.getByPlaceholderText('https://'), 'https://example.org/subs.ass');
	const submit = view.container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
	await fireEvent.update(view.container.querySelector('textarea')!, 'Updated timing');
	expect(submit.disabled).toBe(false);
	await fireEvent.click(view.getByText(labels.video));
	await fireEvent.update(view.getByPlaceholderText('1080p MP4'), '1080p');
	await fireEvent.update(view.getByPlaceholderText('https://'), 'https://example.org/episode.mp4');
	expect(view.queryByRole('checkbox')).toBeNull();
	expect(submit.disabled).toBe(false);
	await fireEvent.click(view.getByText(labels.file));
	expect(view.getByDisplayValue('Updated timing')).toBeTruthy();
	expect(view.getByText(labels.publishHint)).toBeTruthy();
	expect(write).not.toHaveBeenCalled();
});

test('new file and video editions share the initial selection but keep their own language and episode', async () => {
	const view = openPage({ workId: row.work.id });
	const language = await view.findByPlaceholderText('ZH / JA');
	const link = view.getByPlaceholderText('https://');
	const picker = view.getByRole('combobox', { name: labels.episode }) as HTMLSelectElement;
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
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({ format: 'Video/Hardsub', episode: 0, language: 'JA', url: 'https://example.org/batch.mp4' });
});

test('subtitle pagination advances by source rows even with duplicates or a mismatched season', async () => {
	api.mockResolvedValueOnce([
		row, row, { ...row, id: 'other', work: { id: 'another-season' } },
		...Array.from({ length: 17 }, (_, index) => ({ ...row, id: String(index) })),
	]).mockResolvedValueOnce([row, { ...row, id: 'next' }]);
	const view = subtitleTab();
	expect(await view.findAllByRole('link')).toHaveLength(18);
	await fireEvent.click(view.getByText(i18n.ts.loadMore));
	await waitFor(() => expect(view.getAllByRole('link')).toHaveLength(19));
	expect(api.mock.calls[1][1].offset).toBe(20);
	expect(view.queryByText(i18n.ts.loadMore)).toBeNull();
});

test('a full page of unrelated editions does not block later matching subtitles', async () => {
	api.mockResolvedValueOnce(Array.from({ length: 20 }, () => ({ ...row, work: { id: 'another-season' } })))
		.mockResolvedValueOnce([row]);
	const view = subtitleTab();
	await fireEvent.click(await view.findByText(i18n.ts.loadMore));
	expect((await view.findByRole('link')).getAttribute('href')).toBe('/works/subtitles/edition?episode=0');
	expect(api.mock.calls[1][1].offset).toBe(20);
});

test.each(['draft', 'hidden', 'public'])('management ignores a foreign %s edition even if it is returned by mine', async state => {
	const view = openPage({ editionId: row.id, selected: '1' }, { ...row, state, user: { id: 'someone-else' } });
	expect(await view.findByText(labels.missing)).toBeTruthy();
	expect(view.container.querySelector('form')).toBeNull();
	expect(write).not.toHaveBeenCalled();
});

function manager() {
	return render(SubtitleList, { global: { components: { MkResult }, stubs: {
		MkA: { props: ['to'], template: '<a :href="to"><slot/></a>' }, MkTime: true, MkLoading: true,
		MkError: { template: '<button @click="$emit(\'retry\')">retry</button>' },
	} } });
}

test('the subtitle manager filters other publishers while public details remain readable', async () => {
	const other = { ...row, id: 'foreign', user: { id: 'other' } };
	api.mockResolvedValue([other, row]);
	const view = manager();
	await view.findByText(labels.hide);
	expect(view.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual([
		'/works/subtitles/edition?episode=0', '/works/subtitles/edit/edition?episode=0',
	]);
	view.unmount();
	const detail = openPage({ subtitleId: other.id }, other);
	expect(await detail.findByText(labels.openLink)).toBeTruthy();
	expect(detail.queryByText(i18n.ts.edit)).toBeNull();
});

test('new releases retain the requested episode and reject invalid links before both writes', async () => {
	const view = openPage({ workId: row.work.id, selected: '3' });
	await fireEvent.update(await view.findByPlaceholderText('ZH / JA'), 'ZH');
	const episodes = view.getByRole('combobox', { name: labels.episode }) as HTMLSelectElement;
	expect(episodes.value).toBe('3');
	const input = view.getByPlaceholderText('https://');
	const draft = view.getByText(labels.save) as HTMLButtonElement;
	expect(draft.disabled).toBe(false);
	for (const link of ['http://example.org', 'https://localhost', 'https://u:p@example.org', 'https://']) {
		await fireEvent.update(input, link);
		expect(view.getByText(labels.invalidLink)).toBeTruthy();
		expect(draft.disabled).toBe(true);
		await fireEvent.submit(view.container.querySelector('form')!);
	}
	expect(write).not.toHaveBeenCalled();
	await fireEvent.update(input, 'https://example.org/3.ass');
	expect(draft.disabled).toBe(false);
	await fireEvent.update(episodes, '4');
	expect(episodes.value).toBe('4');
});

test('unknown totals allow episode 101 without mapping it to the first episode', async () => {
	const view = openPage({ workId: row.work.id, selected: '101' }, { ...row, work: { ...row.work, total: 0 } });
	expect((await view.findByRole('combobox', { name: labels.episode }) as HTMLSelectElement).value).toBe('101');
});

test.each(['5', '-1', '3.1', ''])('a bad release episode %s never opens an editor at episode one', async selected => {
	const view = openPage({ workId: row.work.id, selected });
	expect(await view.findByText(labels.missing)).toBeTruthy();
	expect(view.container.querySelector('form')).toBeNull();
});

test('a different active publisher cannot submit an open edition or its draft', async () => {
	const view = openPage({ editionId: row.id, selected: '3' }, { ...row, state: 'draft' });
	await view.findByDisplayValue('https://example.org/3');
	stored.id = 'another';
	await fireEvent.submit(view.container.querySelector('form')!);
	await fireEvent.click(view.getByText(labels.save));
	expect(write).not.toHaveBeenCalled();
});

test('changing sessions during a hide confirmation cancels the write', async () => {
	api.mockResolvedValue([row]);
	const view = manager();
	confirm.mockImplementationOnce(async () => {
		stored.token = 'new-session';
		return { canceled: false };
	});
	await fireEvent.click(await view.findByText(labels.hide));
	expect(confirm).toHaveBeenCalledOnce();
	expect(write).not.toHaveBeenCalled();
});

test('a stale withdrawal refreshes the latest episode without withdrawing the new revision automatically', async () => {
	api.mockResolvedValueOnce([row]).mockResolvedValueOnce([{ ...row, revision: 'new', latest: 3 }]);
	confirm.mockResolvedValue({ canceled: false });
	write.mockRejectedValueOnce({ code: 'SUBTITLE_CONFLICT' }).mockResolvedValueOnce({ id: row.id });
	const view = manager();
	await fireEvent.click(await view.findByText(labels.hide));
	await waitFor(() => expect(view.container.querySelector('a[href="/works/subtitles/edit/edition?episode=3"]')).toBeTruthy());
	expect(write).toHaveBeenCalledOnce();
	expect(write.mock.calls[0][3].SUBTITLE_CONFLICT.text).toBe(labels.conflict);
	await fireEvent.click(view.getByText(labels.hide));
	await view.findByText(labels.empty);
	expect(write.mock.calls[1][1].revision).toBe('new');
});

test('an unconfirmed withdrawal can be checked again without repeating it after a failed refresh', async () => {
	api.mockResolvedValueOnce([row]).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
	confirm.mockResolvedValue({ canceled: false });
	write.mockRejectedValueOnce(new Error('offline'));
	const view = manager();
	await fireEvent.click(await view.findByText(labels.hide));
	const retry = await view.findByText('retry');
	expect((view.getByText(labels.hide) as HTMLButtonElement).disabled).toBe(true);
	await fireEvent.click(retry);
	await view.findByText(labels.empty);
	expect(write).toHaveBeenCalledOnce();
});

test('a confirmed withdrawal keeps the next page offset in sync and retains previously loaded editions', async () => {
	const page = (prefix: string) => Array.from({ length: 20 }, (_, index) => ({ ...row, id: prefix + index }));
	api.mockResolvedValueOnce(page('a')).mockResolvedValueOnce(page('b')).mockResolvedValueOnce([row]);
	confirm.mockResolvedValue({ canceled: false });
	write.mockResolvedValueOnce({ id: 'b0' });
	const view = manager();
	await fireEvent.click(await view.findByText(i18n.ts.loadMore));
	await waitFor(() => expect(view.getAllByText(labels.hide)).toHaveLength(40));
	await fireEvent.click(view.getAllByText(labels.hide)[20]);
	await waitFor(() => expect(view.getAllByText(labels.hide)).toHaveLength(39));
	expect(api).toHaveBeenCalledTimes(2);
	await fireEvent.click(view.getByText(i18n.ts.loadMore));
	await waitFor(() => expect(view.getAllByText(labels.hide)).toHaveLength(40));
	expect(api.mock.calls[2][1].offset).toBe(39);
});

test('a resumed subtitle detail keeps the chosen batch and drops withdrawn links', async () => {
	const view = openPage({ subtitleId: row.id, selected: '1' });
	await fireEvent.click(await view.findByText(labels.batch));
	api.mockResolvedValueOnce([{ ...row, entries: [{ episode: 0, url: 'https://example.org/batch', note: '', version: 'v2' }] }]);
	window.dispatchEvent(new Event('online'));
	await waitFor(() => expect(view.container.querySelector('a[href="https://example.org/batch"]')).toBeTruthy());
	api.mockResolvedValueOnce([]);
	window.dispatchEvent(new Event('online'));
	await view.findByText(labels.missing);
	expect(view.container.querySelector('a[href^="https://example.org/"]')).toBeNull();
	expect(view.queryByText(labels.share)).toBeNull();
});

test('a reconnect does not reload or replace an open subtitle editor', async () => {
	const view = openPage({ editionId: row.id, selected: '3' });
	const input = await waitFor(() => {
		const field = view.container.querySelector('textarea');
		expect(field).toBeTruthy();
		return field!;
	});
	await fireEvent.update(input, '正在校对');
	vi.useFakeTimers();
	try {
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(200);
		expect(api).toHaveBeenCalledOnce();
		expect(input.value).toBe('正在校对');
	} finally {
		vi.useRealTimers();
	}
});

test('retry after a failed resume refresh replaces stale editions from the first page', async () => {
	api.mockResolvedValueOnce([row]).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
	const view = subtitleTab(true);
	await view.findByRole('link');
	window.dispatchEvent(new Event('online'));
	await fireEvent.click(await view.findByText('retry'));
	await view.findByText(labels.empty);
	expect(view.queryByRole('link')).toBeNull();
	expect(api).toHaveBeenLastCalledWith('works/subtitles', expect.objectContaining({ offset: 0 }), undefined, expect.any(AbortSignal));
});

test.each([['anime', 1], ['film', 0], ['film', 1]])('standalone %s total %i omits the episode and uses one share per edition', async (category, total) => {
	const work = { ...row.work, category, total };
	const view = openPage({ workId: work.id }, { ...row, work });
	await fireEvent.update(await view.findByPlaceholderText('ZH / JA'), 'ZH');
	expect(view.queryByRole('combobox', { name: labels.episode })).toBeNull();
	expect(view.queryByText(labels.episode)).toBeNull();
	const link = view.getByPlaceholderText('https://') as HTMLInputElement;
	const paste = async (text: string) => fireEvent.paste(link, { clipboardData: { getData: () => text } });
	await fireEvent.update(view.getByLabelText(labels.accessCode), 'first');
	await fireEvent.update(view.getByRole('combobox', { name: labels.format }), 'SUP');
	await fireEvent.update(link, 'https://example.org/first');
	await fireEvent.blur(link);
	expect(view.getByDisplayValue('first')).toBeTruthy();
	await fireEvent.update(link, 'https://example.org/second');
	expect(view.queryByDisplayValue('first')).toBeNull();
	await paste('通过网盘分享的文件：一部电影\n链接：https://pan.baidu.com/s/123?foo=1 提取码：aQ31\n来自网盘');
	expect(link.value).toBe('https://pan.baidu.com/s/123?foo=1');
	expect(view.getByDisplayValue('aQ31')).toBeTruthy();
	await paste('https://example.org/foo https://example.org/bar');
	expect(view.getByText(labels.pasteOne)).toBeTruthy();
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write).not.toHaveBeenCalled();
	await paste('https://example.org/movie.sup');
	expect(view.queryByDisplayValue('aQ31')).toBeNull();
	await fireEvent.update(view.getByLabelText(labels.accessCode), 'new_4');
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({ episode: 1, url: 'https://example.org/movie.sup', accessCode: 'new_4', format: 'SUP' });
	expect(write.mock.calls[0][1]).not.toHaveProperty('confirmed');
});

test('share parser keeps the original URL, ignores login credentials and avoids guessing a password on unknown hosts', () => {
	expect(parseSubtitleShare('https://pan.baidu.com/s/a?pwd=2ABC')).toEqual({ link: 'https://pan.baidu.com/s/a?pwd=2ABC', accessCode: '2ABC' });
	expect(parseSubtitleShare('链接：https://pan.quark.cn/s/a 密码：k32T')).toMatchObject({ accessCode: 'k32T' });
	expect(parseSubtitleShare('链接 https://example.org/a 账号密码：abcdef')).toMatchObject({ accessCode: '' });
	expect(parseSubtitleShare('https://user:pass@example.org/path')).toBeNull();
	for (const link of ['https://example.org/字幕【简中】.sup', 'https://example.org/go?next=https://example.net/s', 'https://example.org/test(1).sup']) {
		expect(parseSubtitleShare(link)).toEqual({ link, accessCode: '' });
	}
	expect(parseSubtitleShare('https://pan.baidu.com/s/abc,提取码:1234')).toEqual({ link: 'https://pan.baidu.com/s/abc', accessCode: '1234' });
	expect(parseSubtitleShare('链接：【https://example.org/字幕【简中】.sup】 提取码：A2c4')).toEqual({ link: 'https://example.org/字幕【简中】.sup', accessCode: 'A2c4' });
	expect(parseSubtitleShare('https://a.com，https://b.com')).toBe('multiple');
	expect(parseSubtitleShare('https://example.org/path 提取码：' + 'a'.repeat(33))).toMatchObject({ accessCode: '' });
});

test('episode codes stay on the detail and never enter a community share', async () => {
	const entries = row.entries.map(item => ({ ...item, accessCode: 'code' + item.episode }));
	const view = openPage({ subtitleId: row.id }, { ...row, entries });
	await view.findByText('code3');
	await fireEvent.click(view.getByText(labels.batch));
	expect(view.queryByText('code3')).toBeNull();
	expect(view.getByText('code0')).toBeTruthy();
	await fireEvent.click(view.getByText(labels.share));
	await waitFor(() => expect(post).toHaveBeenCalledOnce());
	expect(post.mock.calls[0][0].initialText).not.toContain('code0');
});

test('a legacy numbered film entry stays editable without offering an empty batch', async () => {
	const work = { ...row.work, category: 'film', total: 0 };
	const view = openPage({ editionId: row.id }, { ...row, work, entries: [row.entries[0]] });
	await view.findByDisplayValue('https://example.org/3');
	expect(view.queryByText(labels.batch)).toBeNull();
	expect(view.getByDisplayValue('https://example.org/3')).toBeTruthy();
});

test('new subtitles default to ASS and offer three presets plus a custom format', async () => {
	const view = openPage({ workId: row.work.id });
	const select = await view.findByRole('combobox', { name: labels.format }) as HTMLSelectElement;
	expect(Array.from(select.options, option => option.value)).toEqual(['ASS', 'SRT', 'SUP', '']);
	expect(select.value).toBe('ASS');
	await fireEvent.update(select, '');
	expect((view.getByPlaceholderText('SUB / IDX') as HTMLInputElement).value).toBe('');
});

test.each(['SSA', 'VTT', 'IDX+SUB'])('a legacy %s file format survives opening and saving its draft', async format => {
	const view = openPage({ editionId: row.id }, { ...row, format, state: 'draft' });
	await view.findByDisplayValue(format);
	expect((view.getByRole('combobox', { name: labels.format }) as HTMLSelectElement).value).toBe('');
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.click(view.getByText(labels.save));
	expect(write.mock.calls[0][1]).toMatchObject({ state: 'draft', format });
});

test.each(['ASS', 'Video/Hardsub'])('publishing episode two of %s is separate from editing and posting', async format => {
	const edition = { ...row, nextEpisode: 2, format, entries: [{ ...row.entries[1], accessCode: 'old', note: 'first' }] };
	const detail = openPage({ subtitleId: row.id }, edition);
	expect((await detail.findByText(labels.add)).getAttribute('href')).toBe('/works/subtitles/edit/edition?mode=add&episode=2');
	detail.unmount();
	const view = openPage({ editionId: row.id, mode: 'add', selected: '2' }, edition);
	const picker = await view.findByRole('combobox', { name: labels.episode }) as HTMLSelectElement;
	expect(picker.value).toBe('2');
	expect(Array.from(picker.options, o => o.value)).toEqual(['2', '3', '4', '0']);
	expect(view.queryByDisplayValue('old')).toBeNull();
	const link = view.getByPlaceholderText('https://') as HTMLInputElement;
	expect(link.value).toBe('');
	await fireEvent.update(link, 'https://example.org/new');
	await fireEvent.update(picker, '4');
	expect(link.value).toBe('https://example.org/new');
	await fireEvent.update(picker, '2');
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({ id: row.id, revision: row.revision, episode: 2, url: link.value, format, accessCode: '', note: '' });
	expect(post).not.toHaveBeenCalled();
});

test('a concurrent release cannot turn add into edit', async () => {
	const newer = { ...row, nextEpisode: 4 };
	const view = openPage({ editionId: row.id, mode: 'add', selected: '3' }, newer);
	await view.findByText(labels.missing);
	expect(view.container.querySelector('form')).toBeNull();
	expect(write).not.toHaveBeenCalled();
});

test('late add links for series without a known total keep their selected episode', async () => {
	const edition = { ...row, work: { ...row.work, total: 0 }, nextEpisode: 2 };
	const view = openPage({ editionId: row.id, mode: 'add', selected: '150' }, edition);
	expect((await view.findByRole('combobox', { name: labels.episode }) as HTMLSelectElement).value).toBe('150');
	await fireEvent.update(view.getByPlaceholderText('https://'), 'https://example.org/150');
	expect(view.container.querySelector<HTMLButtonElement>('[type=submit]')?.disabled).toBe(false);
});

test('multiple sources retain their own share codes and names across reorder, removal and submission', async () => {
	const view = openPage({ editionId: row.id, selected: '1' });
	await view.findByDisplayValue('https://example.org/1');
	const urls = () => view.getAllByPlaceholderText('https://') as HTMLInputElement[];
	await fireEvent.click(view.getByText(labels.addLink));
	expect(document.activeElement).toBe(urls()[1]);
	await fireEvent.update(urls()[1], 'https://EXAMPLE.org/1');
	expect(view.getByText(labels.duplicateLink)).toBeTruthy();
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write).not.toHaveBeenCalled();
	await fireEvent.paste(urls()[1], { clipboardData: { getData: () => '链接：https://pan.baidu.com/s/abc 提取码：Q123' } });
	await fireEvent.click(view.getByRole('button', { name: labels.channelName + ' 2' }));
	await fireEvent.update(view.getByPlaceholderText(labels.channelHint), 'Backup');
	await fireEvent.click(view.getByRole('button', { name: i18n.ts._reviewUi.moveUp + ' 2' }));
	expect(urls()[0].value).toBe('https://pan.baidu.com/s/abc');
	expect(document.activeElement).toBe(urls()[0]);
	await fireEvent.click(view.getByText(labels.addLink));
	await fireEvent.click(view.getByRole('button', { name: i18n.ts.remove + ' 3' }));
	expect(urls()).toHaveLength(2);
	write.mockResolvedValueOnce({ id: row.id });
	await fireEvent.submit(view.container.querySelector('form')!);
	expect(write.mock.calls[0][1]).toMatchObject({
		episode: 1, url: 'https://pan.baidu.com/s/abc', accessCode: 'Q123',
		channels: [{ label: 'Backup', url: 'https://pan.baidu.com/s/abc', accessCode: 'Q123' }, { url: 'https://example.org/1', accessCode: '' }],
	});
	expect(post).not.toHaveBeenCalled();
});

test('same drive mirrors have distinct names, and a different episode has its own links', async () => {
	const view = openPage({ subtitleId: row.id, selected: '1' }, {
		...row, entries: row.entries.map(item => item.episode === 1 ? { ...item, channels: [
			{ url: 'https://pan.quark.cn/s/a', accessCode: 'code1' }, { url: 'https://pan.quark.cn/s/b', accessCode: 'code2' },
			{ url: 'https://pan.baidu.com.example.net/share' },
		] } : item),
	});
	await view.findByText(labels.quark + ' 1');
	expect(view.getByText(labels.quark + ' 2')).toBeTruthy();
	expect(view.getByText('pan.baidu.com.example.net')).toBeTruthy();
	expect(view.queryByText(labels.baidu)).toBeNull();
	await fireEvent.click(view.getByText(labels.batch));
	expect(view.queryByText('code2')).toBeNull();
	expect(view.getByText(labels.openLink).getAttribute('href')).toBe('https://example.org/0');
});

test('a publisher can open the reported episode from the management row or edit button', async () => {
	api.mockResolvedValueOnce([{ ...row, latest: 3, reportedEpisode: 0 }]);
	const view = openPage({}, { ...row });
	await view.findByText(new RegExp(labels.linkIssue));
	const actions = view.getAllByRole('link').map(a => a.getAttribute('href'));
	expect(actions).toContain('/works/subtitles/edition?episode=0');
	expect(actions).toContain('/works/subtitles/edit/edition?episode=0');
});
