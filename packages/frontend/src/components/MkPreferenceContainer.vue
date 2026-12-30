<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.root, { [$style.sync]: props.menuLabel }]" @contextmenu.prevent.stop="showMenu($event, true)">
	<div :class="$style.body">
		<slot></slot>
	</div>
	<div :class="$style.menu">
		<i v-if="isSyncEnabled" class="ti ti-cloud-cog" aria-hidden="true"></i>
		<i v-if="isAccountOverrided" class="ti ti-user-cog" aria-hidden="true"></i>
		<button class="_button" :aria-label="props.menuLabel ? props.menuLabel + ' · ' + i18n.ts.more : i18n.ts.more" :title="statusDescription ?? i18n.ts.more" :aria-description="statusDescription" type="button" aria-haspopup="menu" @click="showMenu($event)"><i class="ti ti-dots" aria-hidden="true"></i></button>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type { PREF_DEF } from '@/preferences/def.js';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const props = withDefaults(defineProps<{
	k: keyof typeof PREF_DEF;
	menuLabel?: string;
}>(), {
});

const isAccountOverrided = computed(() => prefer.isAccountOverrided(props.k));
const isSyncEnabled = computed(() => prefer.isSyncEnabled(props.k));

const statusDescription = computed(() => [
	isSyncEnabled.value && i18n.ts.syncBetweenDevices,
	isAccountOverrided.value && i18n.ts.overrideByAccount,
].filter(Boolean).join(' · ') || undefined);

function showMenu(ev: PointerEvent, contextmenu?: boolean) {
	if (contextmenu) {
		void os.contextMenu(prefer.getPerPrefMenu(props.k), ev);
	} else {
		os.popupMenu(prefer.getPerPrefMenu(props.k), ev.currentTarget ?? ev.target);
	}
}
</script>

<style lang="scss" module>
.root {
	position: relative;
	display: flex;

	.body {
		min-width: 0;
		flex: 1;
	}

	.menu {
		display: flex;
		flex: none;
		align-items: center;
		gap: 4px;
		margin-inline-start: 10px;
		color: var(--MI_THEME-accent);
		font-size: 1rem;

		button {
			display: grid;
			place-items: center;
			min-width: var(--MI-touchTarget);
			min-height: var(--MI-touchTarget);
			border-radius: 50%;
			color: var(--MI_THEME-muted);

			&:hover, &:focus-visible {
				color: var(--MI_THEME-accent);
				background: var(--MI_THEME-accentedBg);
			}
		}
	}
}

.root.sync {
	align-items: center;
	border-bottom: 1px solid var(--MI_THEME-divider);

	.body > label {
		border-bottom: none;
	}

	.menu {
		margin-inline-start: 2px;
	}
}
</style>
