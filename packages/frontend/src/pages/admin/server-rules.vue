<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker markerId="serverRules" :keywords="['rules']">
	<MkFolder>
		<template #icon><SearchIcon><i class="ti ti-checkbox"></i></SearchIcon></template>
		<template #label><SearchLabel>{{ i18n.ts.serverRules }}</SearchLabel></template>

		<div class="_gaps_m">
			<div><SearchText>{{ i18n.ts._serverRules.description }}</SearchText></div>

			<MkDraggable
				v-model="serverRules"
				direction="vertical"
				withGaps
				manualDragStart
			>
				<template #default="{ item, index, dragStart }">
					<div :class="$style.item">
						<div :class="$style.itemHeader">
							<div :class="$style.itemNumber">{{ index + 1 }}</div>
							<button type="button" class="_button" :class="$style.itemHandle" :title="i18n.ts.sort" :aria-label="i18n.ts.sort + ' · ' + (index + 1)" :disabled="serverRules.length < 2" aria-haspopup="menu" :draggable="true" @dragstart.stop="dragStart" @click="sort($event, item.id)">
								<i class="ti ti-menu" aria-hidden="true"></i>
							</button>
							<button type="button" class="_button" :class="$style.itemRemove" :title="i18n.ts.remove" :aria-label="i18n.ts.remove + ' · ' + (index + 1)" @click="remove(item.id)"><i class="ti ti-x" aria-hidden="true"></i></button>
						</div>
						<MkInput :modelValue="item.text" :ariaLabel="i18n.ts.serverRules + ' ' + (index + 1)" @update:modelValue="serverRules[index].text = $event"/>
					</div>
				</template>
			</MkDraggable>
			<div :class="$style.commands">
				<MkButton rounded @click="add"><i class="ti ti-plus"></i> {{ i18n.ts.add }}</MkButton>
				<MkButton primary rounded @click="save"><i class="ti ti-check"></i> {{ i18n.ts.save }}</MkButton>
			</div>
		</div>
	</MkFolder>
</SearchMarker>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import * as os from '@/os.js';
import { fetchInstance, instance } from '@/instance.js';
import { i18n } from '@/i18n.js';
import MkButton from '@/components/MkButton.vue';
import MkInput from '@/components/MkInput.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkDraggable from '@/components/MkDraggable.vue';

const serverRules = ref<{ text: string; id: string; }[]>(instance.serverRules.map(text => ({ text, id: Math.random().toString() })));

async function save() {
	await os.apiWithDialog('admin/update-meta', {
		serverRules: serverRules.value.map(r => r.text),
	});
	fetchInstance(true);
}

function add(): void {
	serverRules.value.push({ text: '', id: Math.random().toString() });
}

function remove(id: string): void {
	serverRules.value = serverRules.value.filter(r => r.id !== id);
}

function sort(event: MouseEvent, id: string) {
	const index = serverRules.value.findIndex(item => item.id === id);
	if (index < 0 || serverRules.value.length < 2) return;

	function move(delta: number) {
		const rules = serverRules.value;
		const from = rules.findIndex(item => item.id === id);
		const to = from + delta;
		if (from < 0 || to < 0 || to >= rules.length) return;
		const [item] = rules.splice(from, 1);
		rules.splice(to, 0, item);
	}

	os.popupMenu([
		index > 0 ? { text: i18n.ts._reviewUi.moveUp, icon: 'ti ti-arrow-up', action: () => move(-1) } : null,
		index < serverRules.value.length - 1 ? { text: i18n.ts._reviewUi.moveDown, icon: 'ti ti-arrow-down', action: () => move(1) } : null,
	], event.currentTarget as HTMLElement);
}
</script>

<style lang="scss" module>
.item {
	display: block;
	color: var(--MI_THEME-navFg);
}

.itemHeader {
	display: flex;
	margin-bottom: 8px;
	align-items: center;
}

.itemHandle {
	display: flex;
	align-items: center;
	justify-content: center;
	cursor: move;
	&:disabled { opacity: .5; }
}

.itemNumber {
	display: flex;
	background-color: var(--MI_THEME-accentedBg);
	color: var(--MI_THEME-accent);
	font-size: 14px;
	font-weight: bold;
	width: 28px;
	height: 28px;
	align-items: center;
	justify-content: center;
	border-radius: 999px;
	margin-right: 8px;
}

.itemHandle, .itemRemove {
	width: 44px;
	height: 44px;
	border-radius: 6px;

	&:hover:not(:disabled), &:focus-visible {
		background: var(--MI_THEME-panelHighlight);
	}
}

.itemRemove {
	color: var(--MI_THEME-error);
	margin-inline-start: auto;
}

.commands {
	display: flex;
	flex-wrap: wrap;
	gap: 16px;
}
</style>
