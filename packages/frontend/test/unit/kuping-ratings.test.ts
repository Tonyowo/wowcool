/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { shallowReactive } from 'vue';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/vue';
import type { entities } from 'misskey-js';
import { i18n } from '@/i18n.js';
import { ratingCaption } from '@/utility/work-rating-display.js';
import Distribution from '@/pages/kuping-distribution.vue';
import Ratings from '@/pages/kuping-ratings.vue';

const { api, confirm, toast, remember } = vi.hoisted(() => ({
	api: vi.fn(), confirm: vi.fn(), toast: vi.fn(), remember: vi.fn(),
}));
vi.mock('@/i.js', () => ({ $i: { id: 'viewer' }, iAmModerator: false }));
vi.mock('@/router.js', () => ({ mainRouter: {}, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/utility/please-login.js', () => ({ pleaseLogin: () => true }));
vi.mock('@/composables/use-work-interest.js', () => ({ rememberWorkStatus: remember }));
vi.mock('@/os.js', () => ({ confirm, toast, alert: vi.fn() }));
vi.mock('@/components/MkNote.vue', () => ({ default: {} }));
vi.mock('@/pages/kuping-cover.vue', () => ({ default: { template: '<span/>' } }));
vi.mock('@/pages/kuping-journal.js', () => ({ openJournal: vi.fn() }));
vi.mock('@/pages/kuping-essays.vue', () => ({ default: { props: ['work', 'order'], methods: { refreshFollowing() {} }, template: '<slot :notes="[]"/>' } }));
vi.mock('@/pages/kuping-interactions.vue', () => ({ default: { template: '<textarea aria-label="reply"/>' } }));
vi.mock('@/pages/kuping-subtitle-list.vue', () => ({ default: {} }));

const kp = i18n.ts._kuping;
const work = { id: 'season-2', title: 'Season 2', category: 'anime', count: 0 } as entities.WorksShowResponse;
const summary = { reviews: [], count: 0 };
const saved = { version: 'v2', status: 'doing', score: 8, review: 'existing', spoiler: true, showcase: true };
const item = { ...saved, work };

function renderWork(subject = work) {
	return render({
		components: { Ratings },
		data: () => ({ work: subject, visible: true }),
		template: '<button @click="visible = !visible">toggle page</button><KeepAlive><Ratings v-if="visible" :work="work"/></KeepAlive>',
	}, { global: { stubs: {
		MkLoading: true, MkTime: true, MkUserName: true, MkAvatar: true, MkA: true,
		MkError: { template: `<button @click="$emit('retry')">retry reviews</button>` },
		MkButton: { props: { type: { default: 'button' } }, template: '<button :type="type"><slot/></button>' },
	} } });
}

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

test('failed refresh on return and retry keep paged reviews and an unfinished reply mounted', async () => {
	const first = { reviewId: 'first', user: { id: 'a' }, review: 'one' };
	const second = { reviewId: 'second', user: { id: 'b' }, review: 'two' };
	const page = { ...summary, reviews: [first], more: true };
	api.mockImplementation(async path => path === 'works/library' ? { items: [item] } : page);
	const view = renderWork();
	api.mockResolvedValueOnce({ ...summary, reviews: [first, second], more: false });
	await fireEvent.click(await view.findByText(i18n.ts.showMore));
	await view.findByText('two');
	const reply = view.getAllByLabelText('reply')[1] as HTMLTextAreaElement;
	await fireEvent.update(reply, 'unfinished reply');
	await fireEvent.click(view.getByText(kp.discussion));
	await fireEvent.click(view.getByText(kp.threadTitle));
	expect(view.getAllByLabelText('reply')[1]).toBe(reply);
	expect(reply.value).toBe('unfinished reply');
	await fireEvent.click(view.getByText('toggle page'));
	api.mockRejectedValueOnce(new Error('offline'));
	await fireEvent.click(view.getByText('toggle page'));
	const retry = await view.findByText('retry reviews');
	expect(view.getAllByLabelText('reply')[1]).toBe(reply);
	api.mockResolvedValueOnce({ ...page, count: 1, average: 8 });
	await fireEvent.click(retry);
	await view.findByText('8.0');
	expect(view.queryByText('retry reviews')).toBeNull();
	expect(view.getAllByLabelText('reply')[1]).toBe(reply);
	expect(reply.value).toBe('unfinished reply');
});

test('public reviews may fail or stall without preventing private interest changes', async () => {
	const reviews = Promise.withResolvers<never>();
	api.mockImplementation((path: string) => {
		if (path === 'works/ratings') return reviews.promise;
		if (path === 'works/library') return { items: [item] };
		return { version: 'v3' };
	});
	const view = renderWork();
	await fireEvent.click(await view.findByText(kp.want));
	expect(api).toHaveBeenCalledWith('works/rate', { ...saved, workId: work.id, status: 'want' }, undefined, expect.anything());
	expect(remember.mock.calls).toEqual([[work.id, 'doing'], [work.id, 'want']]);
	expect(toast).toHaveBeenCalledOnce();
	reviews.reject(new Error('unavailable'));
	const retry = await view.findByText('retry reviews');
	api.mockResolvedValueOnce(summary);
	await fireEvent.click(retry);
	await view.findByText(kp.noReviews);
	expect(api.mock.calls.filter(([path]) => path === 'works/library')).toHaveLength(1);
	expect(view.getByText(kp.want).getAttribute('aria-pressed')).toBe('true');
});

test('a failed library read still shows reviews but never writes from an unknown version', async () => {
	api.mockImplementation(async (path: string) => {
		if (path === 'works/library') throw new Error('unavailable');
		return summary;
	});
	const view = renderWork();
	await view.findByText(kp.noReviews);
	expect(view.getByText(kp.writeShortReview).hasAttribute('disabled')).toBe(true);
	expect(view.queryByText(kp.want)).toBeNull();
	expect(remember).not.toHaveBeenCalled();
	api.mockResolvedValueOnce({ items: [item] });
	await fireEvent.click(view.getByText(i18n.ts.retry));
	expect((await view.findByText(kp.doing)).getAttribute('aria-pressed')).toBe('true');
	expect(api.mock.calls.map(([path]) => path)).toEqual(['works/library', 'works/ratings', 'works/library']);
});

test('a record for another season never prefills or authorizes a write', async () => {
	api.mockResolvedValueOnce({ items: [{ ...item, work: { id: 'season-1' } }] }).mockResolvedValueOnce(summary);
	const view = renderWork();
	await view.findByRole('alert');
	expect(remember).not.toHaveBeenCalled();
	expect(view.queryByText(kp.want)).toBeNull();
	expect(view.getByText(kp.writeShortReview).hasAttribute('disabled')).toBe(true);
});

test('updating interest mid-edit persists only the original review and advances the draft version', async () => {
	api.mockResolvedValueOnce({ items: [item] }).mockResolvedValueOnce(summary)
		.mockResolvedValueOnce({ version: 'v3' }).mockResolvedValueOnce({ version: 'v4' }).mockResolvedValueOnce(summary);
	const view = renderWork();
	await fireEvent.click(await view.findByText(kp.editReview));
	await fireEvent.update(view.getByRole('textbox'), 'next');
	await fireEvent.click(view.getByText(kp.want));
	await waitFor(() => expect(view.getByText(i18n.ts.save).hasAttribute('disabled')).toBe(false));
	await fireEvent.click(view.getByText(i18n.ts.save));
	expect(api.mock.calls.filter(([path]) => path === 'works/rate').map(([, body]) => body)).toEqual([
		{ ...saved, workId: work.id, status: 'want' },
		{ ...saved, workId: work.id, status: 'want', version: 'v3', review: 'next' },
	]);
	expect(confirm).not.toHaveBeenCalled();
});

test('score alone uses save and first write passes an explicit null version', async () => {
	api.mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce(summary)
		.mockResolvedValueOnce({ version: 'v1', reviewId: null }).mockResolvedValueOnce({ ...summary, count: 1, average: 8.5 });
	const view = renderWork();
	await fireEvent.click(await view.findByText(kp.rate));
	await fireEvent.click(view.container.querySelector('[data-score="8"]')!);
	await fireEvent.click(view.getByRole('button', { name: kp.myScore + ' +0.5' }));
	await fireEvent.click(view.getByText(i18n.ts.save));
	await waitFor(() => expect(view.queryByRole('textbox')).toBeNull());
	expect(api).toHaveBeenCalledWith('works/rate', expect.objectContaining({
		workId: work.id, status: 'none', version: null, score: 8.5, review: '',
	}), undefined, expect.anything());
	expect(remember).toHaveBeenLastCalledWith(work.id, 'none');
});

test.each([{ code: 'RATING_CHANGED' }, new DOMException('timeout', 'TimeoutError')])('an uncertain write keeps drafts, checks the stored record and protects concurrent changes (%j)', async err => {
	api.mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce(summary)
		.mockRejectedValueOnce(err).mockResolvedValueOnce({ items: [item] }).mockResolvedValueOnce(summary);
	const view = renderWork();
	await fireEvent.click(await view.findByText(kp.rate));
	await fireEvent.update(view.getByRole('textbox'), 'my draft');
	await fireEvent.click(view.getByText(kp.publishReview));
	expect((await view.findByRole('alert')).textContent).toContain(i18n.ts.reload);
	expect(view.getByText(kp.publishReview).hasAttribute('disabled')).toBe(true);
	await fireEvent.click(view.getByText(i18n.ts.reload));
	await view.findByText(/existing/);
	expect((view.getByRole('textbox') as HTMLTextAreaElement).value).toBe('my draft');
	confirm.mockResolvedValueOnce({ canceled: true });
	await fireEvent.click(view.getByText(i18n.ts.save));
	expect(confirm).toHaveBeenCalledWith({ type: 'warning', text: i18n.ts.overwriteContentConfirm });
	expect(api.mock.calls.filter(([path]) => path === 'works/rate')).toHaveLength(1);
});

test('summary stars open an editable score, preserving the review until explicit submission', async () => {
	api.mockImplementation(async path => path === 'works/library' ? { items: [] } : summary);
	const view = renderWork();
	const quick = await view.findByRole('slider');
	await waitFor(() => expect(quick.getAttribute('aria-disabled')).toBe('false'));
	await fireEvent.keyDown(quick, { key: 'ArrowLeft' });
	expect(view.queryByRole('textbox')).toBeNull();
	await fireEvent.click(view.container.querySelector('[data-score="8"]')!);
	await waitFor(() => expect(view.getByRole('slider').getAttribute('aria-valuenow')).toBe('8'));
	const picker = view.getByRole('slider');
	expect(picker.querySelectorAll('svg')).toHaveLength(5);
	await fireEvent.keyDown(picker, { key: 'ArrowLeft' });
	expect(picker.getAttribute('aria-valuenow')).toBe('7.5');
	await fireEvent.update(view.getByRole('textbox'), 'notes');
	await fireEvent.keyDown(picker, { key: 'Home' });
	expect(picker.getAttribute('aria-valuenow')).toBe('0.5');
	await fireEvent.keyDown(picker, { key: 'End' });
	expect(picker.getAttribute('aria-valuenow')).toBe('10');
	expect((view.getByRole('textbox') as HTMLTextAreaElement).value).toBe('notes');
	expect(api.mock.calls.filter(([path]) => path === 'works/rate')).toHaveLength(0);
});

test('rating captions distinguish empty, insufficient, small and established samples', () => {
	expect(ratingCaption(0, 0, kp)).toBe(kp.noScore);
	for (const n of [1, 2]) expect(ratingCaption(n, 10, kp)).toBe(kp.ratingInsufficient);
	for (const n of [3, 9]) expect(ratingCaption(n, 10, kp)).toBe(kp.ratingFew);
	expect(ratingCaption(10, 8.5, kp)).toBe(kp.ratingLabels.split('|')[6]);
	expect(ratingCaption(10, 9.5, kp)).toBe(kp.ratingLabels.split('|')[8]);
});

test('ten score bands show the full vote share and retain legacy star buckets', async () => {
	const ratings = { count: 10, distribution: [0, 0, 0, 4, 6], distribution10: [0, 0, 0, 0, 0, 0, 1, 3, 4, 2] };
	const view = render(Distribution, { props: { ratings } });
	expect(view.getAllByRole('progressbar')).toHaveLength(10);
	expect(view.getByLabelText('8.5–9').getAttribute('value')).toBe('4');
	expect(view.getByText('40%')).toBeTruthy();
	await view.rerender({ ratings: { count: 10, distribution: ratings.distribution } });
	expect(view.getAllByRole('progressbar')).toHaveLength(5);
	expect(view.getByLabelText('5 ★').getAttribute('value')).toBe('6');
});

test.each([true, false])('film shortcuts retain an existing watching status: %s', async existing => {
	const film = { ...work, category: 'film' };
	api.mockImplementation(async path => path === 'works/library' ? { items: existing ? [{ ...item, work: film }] : [] } : summary);
	const view = renderWork(film);
	await view.findByText(kp.want);
	expect(view.queryByText(kp.doing)?.getAttribute('aria-pressed')).toBe(existing ? 'true' : undefined);
	expect(view.getByText(kp.done)).toBeTruthy();
});

test('empty reviews skip sorting and subtitle requests and hide the empty message while writing', async () => {
	api.mockImplementation(async path => path === 'works/library' ? { items: [] } : summary);
	const view = renderWork();
	await view.findByText(kp.noReviews);
	expect(view.queryByText(kp.popularReviews)).toBeNull();
	expect(api.mock.calls.some(([path]) => path === 'works/subtitles')).toBe(false);
	await fireEvent.click(view.getByText(kp.writeShortReview));
	expect(view.queryByText(kp.noReviews)).toBeNull();
});

test.each(['', 'next reply'])('sorting while sending clears only the submitted reply (new draft %j)', async next => {
	const { default: Interactions } = await vi.importActual<typeof import('@/pages/kuping-interactions.vue')>('@/pages/kuping-interactions.vue');
	const drafts = shallowReactive(new Map<string, { text: string; spoiler: boolean; pending?: entities.WorksInteractRequest }>());
	drafts.set('r', { text: 'posting', spoiler: false });
	const request = Promise.withResolvers<void>();
	api.mockImplementation((name: string) => name === 'works/interact' ? request.promise : Promise.resolve([]));
	const mount = () => render(Interactions, {
		props: { workId: work.id, focused: false, drafts, item: { reviewId: 'r', user: { id: 'a' }, replies: 0 } as entities.WorksRatingsResponse['reviews'][number] },
		global: { stubs: { MkButton: true, MkLoading: true, MkError: true, MkAvatar: true, MkUserName: true, MkTime: true } },
	});
	const first = mount();
	await waitFor(() => expect(first.container.querySelector('mk-loading-stub')).toBeNull());
	await fireEvent.submit(first.container.querySelector('form')!);
	expect(drafts.get('r')?.pending?.body).toBe('posting');
	first.unmount();
	const second = mount();
	if (next) await fireEvent.update(second.getByRole('textbox'), next);
	request.resolve();
	await request.promise;
	await waitFor(() => expect(drafts.get('r')?.text ?? '').toBe(next));
	expect((second.getByRole('textbox') as HTMLTextAreaElement).value).toBe(next);
});
