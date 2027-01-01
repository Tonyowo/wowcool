<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/mute-block" :label="i18n.ts._communityProtection.title" icon="ti ti-ban" :keywords="['mute', 'block']">
	<section :class="$style.panel">
		<div :class="[feed.bar, $style.header]">
			<button class="_button" :aria-label="i18n.ts.goBack" @click="back"><i class="ti ti-arrow-left" aria-hidden="true"></i></button>
			<strong class="_nowrap">{{ title }}</strong>
			<button v-if="list" class="_button" aria-haspopup="menu" :aria-label="i18n.ts.more" @click="menu"><i class="ti ti-dots" aria-hidden="true"></i></button>
			<span v-else aria-hidden="true"></span>
		</div>
		<div :data-in-app-search-marker-id="selected ? section : undefined" :class="[$style.body, { [$style.form]: section === 'words' || section === 'hard' }]">
			<template v-if="!selected">
				<SearchMarker markerId="words" icon="ti ti-message-off" :label="i18n.ts._communityProtection.words" :keywords="['word', 'soft', 'mute', 'show', i18n.ts._communityProtection.hard]">
					<MkA to="/settings/mute-block#words" :class="$style.link">
						<i class="ti ti-message-off" aria-hidden="true"></i>
						<span>{{ i18n.ts._communityProtection.words }}</span>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
				<SearchMarker markerId="hard" icon="ti ti-filter" :label="i18n.ts._communityProtection.hard" :keywords="['hard', 'mute', 'word', 'active-hard-mute']">
					<MkA v-if="$i.hardMutedWords?.length" to="/settings/mute-block#hard" :class="$style.link">
						<i class="ti ti-filter" aria-hidden="true"></i>
						<span>{{ labels.hard }}</span>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
				<SearchMarker markerId="muted" icon="ti ti-volume-off" :label="i18n.ts._communityProtection.muted" :keywords="['mute', 'user', i18n.ts._communityProtection.unmute]">
					<MkA to="/settings/mute-block#muted" :class="$style.link">
						<i class="ti ti-volume-off" aria-hidden="true"></i>
						<span>{{ labels.muted }}<small>{{ labels.muteHint }}</small></span>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
				<SearchMarker markerId="renotes" icon="ti ti-repeat-off" :label="i18n.ts._communityProtection.renotes" :keywords="['renote', 'mute', 'user', i18n.ts._communityProtection.unrenote]">
					<MkA to="/settings/mute-block#renotes" :class="$style.link">
						<i class="ti ti-repeat-off" aria-hidden="true"></i>
						<span>{{ labels.renotes }}<small>{{ labels.renoteHint }}</small></span>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
				<SearchMarker markerId="blocked" icon="ti ti-ban" :label="i18n.ts._communityProtection.blocked" :keywords="['block', 'user', i18n.ts._communityProtection.unblock]">
					<MkA to="/settings/mute-block#blocked" :class="$style.link">
						<i class="ti ti-ban" aria-hidden="true"></i>
						<span>{{ labels.blocked }}<small>{{ labels.blockEffect }}</small></span>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
				<SearchMarker markerId="hidden" icon="ti ti-eye-off" :label="i18n.ts._communitySafety.manage" :keywords="['hide', 'temporary', 'active-temporary-hide']">
					<MkA v-if="rules.length" to="/settings/mute-block#hidden" :class="$style.link">
						<i class="ti ti-eye-off" aria-hidden="true"></i>
						<span>{{ i18n.ts._communitySafety.manage }}</span><small>{{ rules.length }}</small>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
				<SearchMarker markerId="emoji" icon="ti ti-mood-off" :label="i18n.ts.emojiMute" :keywords="['emoji', 'mute']">
					<MkA to="/settings/mute-block#emoji" :class="$style.link">
						<i class="ti ti-mood-off" aria-hidden="true"></i>
						<span>{{ i18n.ts.emojiMute }}</span>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
				<SearchMarker v-if="instance.federation !== 'none'" markerId="instance" icon="ti ti-planet-off" :label="i18n.ts.instanceMute" :keywords="['server', 'federation', 'mute']">
					<MkA to="/settings/mute-block#instance" :class="$style.link">
						<i class="ti ti-planet-off" aria-hidden="true"></i>
						<span>{{ i18n.ts.instanceMute }}</span>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
				<SearchMarker path="/my/reports" :label="i18n.ts._communityGrowth.reports" icon="ti ti-report-search">
					<MkA to="/my/reports" :class="$style.link">
						<i class="ti ti-report-search" aria-hidden="true"></i>
						<span>{{ i18n.ts._communityGrowth.reports }}</span>
						<i class="ti ti-chevron-right" aria-hidden="true"></i>
					</MkA>
				</SearchMarker>
			</template>
			<template v-else-if="section === 'words'">
				<XWordMute :muted="$i.mutedWords" :save="saveMutedWords">
					<MkSwitch v-model="showSoftWordMutedWord" :class="$style.toggle">{{ labels.showWords }}</MkSwitch>
				</XWordMute>
				<p>{{ i18n.ts.wordMuteDescription }}</p>
				<MkA class="_link" to="/settings/mute-block#hard">{{ labels.hard }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
			</template>
			<template v-else-if="section === 'hard'">
				<XWordMute hard :muted="$i.hardMutedWords" :save="saveHardMutedWords"/>
				<p>{{ i18n.ts.hardWordMuteDescription }}</p>
			</template>
			<XEmojiMute v-else-if="section === 'emoji'"/>
			<XInstanceMute v-else-if="section === 'instance' && instance.federation !== 'none'"/>
			<template v-else-if="section === 'hidden'">
				<p>{{ safety.scope }}</p>
				<MkResult v-if="!rules.length" type="empty" :text="safety.noRules"/>
				<div v-for="rule in rules" :key="rule.kind + ':' + rule.value" :class="$style.rule">
					<div>
						<strong>{{ ruleLabel(rule) }}</strong>
						<div>{{ safety.expires }} <MkTime :time="rule.until" mode="detail"/></div>
					</div>
					<button class="_textButton" type="button" @click="undoHide(rule)">{{ safety.undo }}</button>
				</div>
			</template>
			<template v-else-if="list">
				<p>{{ section === 'blocked' ? labels.blockEffect : section === 'renotes' ? labels.renoteHint : labels.muteHint }}</p>
				<MkPagination :key="section" :paginator="list" :withControl="filters">
					<template #empty><MkResult type="empty" :emptyIcon="section === 'blocked' ? 'ti-ban' : section === 'renotes' ? 'ti-repeat-off' : 'ti-volume-off'" :text="i18n.ts.noUsers"/></template>
					<template #default="{ items }">
						<div>
							<div v-for="item in items" :key="item.id">
								<XRelationRow :user="'blockee' in item ? item.blockee : item.mutee">
									<button class="_button" :class="$style.undo" :disabled="pending.has(item.id)" @click="remove(item.id, 'blockee' in item ? item.blockee : item.mutee)">
										{{ action }}
									</button>
								</XRelationRow>
								<div :class="$style.date">
									{{ i18n.ts.createdAt }} <MkTime :time="item.createdAt" mode="detail"/>
									<template v-if="'expiresAt' in item">
										· {{ safety.expires }} <MkTime v-if="item.expiresAt" :time="item.expiresAt" mode="detail"/><template v-else>{{ i18n.ts.indefinitely }}</template>
									</template>
								</div>
							</div>
						</div>
					</template>
				</MkPagination>
			</template>
		</div>
	</section>
</SearchMarker>
</template>

<script lang="ts" setup>
import { computed, onActivated, onDeactivated, onBeforeUnmount, ref } from 'vue';
import { acct } from '@@/js/user.js';
import { invalidateRelationships } from '../user/relationship-cache.js';
import { useLibraryFilters } from '../library/filters.js';
import type { entities } from 'misskey-js';
import feed from '../community-feed.module.scss';
import XRelationRow from '../user/relation-row.vue';
import XEmojiMute from './mute-block.emoji-mute.vue';
import XInstanceMute from './mute-block.instance-mute.vue';
import XWordMute from './mute-block.word-mute.vue';
import { accountSection } from './account-section.js';
import MkPagination from '@/components/MkPagination.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import { Paginator } from '@/utility/paginator.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import * as os from '@/os.js';
import { onAppResume } from '@/utility/app-resume.js';
import { authorFilter } from '@/utility/author-filter.js';
import { instance } from '@/instance.js';
import type { HideRule } from '@/utility/temporary-hide.js';
import { hideList } from '@/utility/temporary-hide.js';
import { undoHide } from '@/utility/hide-actions.js';
import { ensureSignin } from '@/i.js';
import { prefer } from '@/preferences.js';
import { mainRouter, useRouter } from '@/router.js';

const props = defineProps<{ section?: string }>();
const $i = ensureSignin();
const router = useRouter();
const safety = i18n.ts._communitySafety;
const labels = i18n.ts._communityProtection;
const rules = hideList()!.rules;
const showSoftWordMutedWord = prefer.model('showSoftWordMutedWord');
const selected = computed(() => accountSection('/mute-block', props.section));
const title = computed(() => selected.value?.title ?? labels.title);
const pending = ref(new Set<string>());
const list = computed(() => {
	switch (props.section) {
		case 'muted': return new Paginator('mute/list', { limit: 20 });
		case 'blocked': return new Paginator('blocking/list', { limit: 20 });
		case 'renotes': return new Paginator('renote-mute/list', { limit: 20 });
		default: return null;
	}
});
const filters = useLibraryFilters(list);
const action = computed(() => props.section === 'blocked' ? labels.unblock : props.section === 'renotes' ? labels.unrenote : labels.unmute);

function back() {
	if (router === mainRouter && window.history.state?.fromSettingsEntry) window.history.back();
	else if (selected.value) router.replace(selected.value.parentPath);
	else router.replace('/settings');
}

function menu(ev: MouseEvent) {
	os.popupMenu([
		list.value ? { type: 'switch', icon: 'ti ti-filter', text: i18n.ts.filter, ref: filters } : null,
		list.value && !filters.value ? { icon: 'ti ti-refresh', text: i18n.ts.reload, action: () => list.value?.reload() } : null,
	], ev.currentTarget as HTMLElement);
}

async function remove(id: string, user: entities.UserLite) {
	const source = list.value;
	if (!source || pending.value.has(id)) return;
	const endpoint = props.section === 'blocked' ? 'blocking/delete' : props.section === 'renotes' ? 'renote-mute/delete' : 'mute/delete';
	pending.value.add(id);
	try {
		const { canceled } = await os.confirm({
			type: 'question',
			title: action.value + ' · @' + acct(user),
			text: props.section === 'blocked' ? labels.undoBlock : undefined,
			okText: action.value,
		});
		if (canceled) return;
		await os.apiWithDialog(endpoint, { userId: user.id });
		if (endpoint === 'blocking/delete') {
			authorFilter.setBlocked(user.id, false);
		}
		invalidateRelationships();
		if (endpoint === 'mute/delete') authorFilter.setMuted(user.id, false);
		source.removeItem(id);
		if (source.items.value.length === 0) await source.reload();
	} catch {
		// apiWithDialog shows the error. Leave the entry available for retry.
	} finally {
		pending.value.delete(id);
	}
}

let stale = false;
onBeforeUnmount(onAppResume(() => {
	const current = list.value;
	if (stale || !current || pending.value.size || current.fetching.value || current.fetchingOlder.value || current.fetchingNewer.value) return;
	// A list request supports at most 100 entries. Do not truncate deeper pages.
	if (current.items.value.length <= 100) void current.init({ keepUntilSuccess: true, preservePages: true });
}));
onDeactivated(() => { stale = true; });
onActivated(() => {
	if (stale) list.value?.reload();
	stale = false;
});

function ruleLabel(rule: HideRule) {
	switch (rule.kind) {
		case 'topic': return i18n.tsx._communitySafety.topic({ tag: rule.value });
		case 'phrase': return safety.phrase + ' · ' + rule.value;
		case 'author': return safety.author + ' · @' + rule.author;
		default: return safety[rule.kind] + ' · ' + rule.value;
	}
}

async function saveMutedWords(mutedWords: (string | string[])[]) {
	const account = await os.apiWithDialog('i/update', { mutedWords });
	$i.mutedWords = account.mutedWords;
}

async function saveHardMutedWords(hardMutedWords: (string | string[])[]) {
	const account = await os.apiWithDialog('i/update', { hardMutedWords });
	$i.hardMutedWords = account.hardMutedWords;
}

definePage(() => ({ title: title.value, icon: 'ti ti-ban', needWideArea: true }));
</script>

<style lang="scss" module>
.panel {
	background: var(--MI_THEME-panel);
	border-radius: 0 0 var(--MI-radius) var(--MI-radius);
	box-shadow: var(--home-shadow);
	overflow-wrap: anywhere;
}

div.header {
	position: sticky;
	top: var(--MI-stickyTop, 0px);
	z-index: 2;
	max-width: none;
	border-bottom: 1px solid var(--MI_THEME-divider);
	border-radius: 0;
	min-height: 58px;
}

.body {
	padding: 8px 26px 24px;

	p, .date { font-size: .93rem; color: var(--MI_THEME-muted, var(--MI_THEME-fg)); line-height: 1.7; }
	&.form { padding-top: 26px; }
}

.date {
	padding-bottom: 12px;
	border-bottom: 1px solid var(--MI_THEME-divider);
}

.link, .rule {
	display: flex;
	align-items: center;
	gap: 14px;
	min-height: 55px;
	border-bottom: 1px solid var(--MI_THEME-divider);

	> span, > div { flex: 1; }
	> span small { display: block; font-size: .9rem; line-height: 1.5; margin-top: 4px; color: var(--MI_THEME-muted, var(--MI_THEME-fg)); }
	> span:has(small) { padding-block: 12px; }
	> i:first-child { color: var(--MI_THEME-accent); }
	> button { min-height: 44px; }
}

.link:hover { text-decoration: none; color: var(--MI_THEME-accent); }

.toggle {
	flex-direction: row-reverse;
	justify-content: space-between;
	align-items: center;
	padding-block: 14px;
	border-bottom: 1px solid var(--MI_THEME-divider);
}

.undo {
	padding: 0 18px;
	max-width: 42%;
	min-height: 38px;
	border-radius: 99px;
	background: var(--MI_THEME-bg);
	font-weight: 600;
	&:hover { color: var(--MI_THEME-accent); }
}

@media (max-width: 710px) {
	.panel { border-radius: 0; min-height: 100cqh; }
	div.header { min-height: 56px; border-radius: 0; }
	.body { padding-inline: 17px; }
}
</style>
