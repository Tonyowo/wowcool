<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="[$style.root, { [$style.disabled]: disabled, [$style.trailing]: trailing }]">
	<input
		ref="input"
		type="checkbox"
		role="switch"
		:aria-labelledby="!ariaLabel && !noBody && ($slots.label || $slots.default) ? fieldId : undefined"
		:aria-describedby="!noBody && $slots.caption ? fieldId + '-caption' : undefined"
		:aria-label="ariaLabel"
		:checked="checked"
		:disabled="disabled"
		:class="$style.input"
		@click="toggle"
	>
	<XButton :class="$style.toggle" :checked="checked" :disabled="disabled" @toggle="toggle"/>
	<span v-if="!noBody" :class="$style.body">
		<!-- TODO: 無名slotの方は廃止 -->
		<span :class="$style.label">
			<span :id="fieldId" @click="toggle">
				<slot name="label"></slot><slot></slot>
			</span>
			<button v-if="helpText" v-tooltip:dialog="helpText" type="button" class="_button _help" :class="$style.help" :aria-label="helpText"><i class="ti ti-help-circle" aria-hidden="true"></i></button>
		</span>
		<p :id="fieldId + '-caption'" :class="$style.caption"><slot name="caption"></slot></p>
	</span>
</div>
</template>

<script lang="ts" setup>
import { computed, unref, useId } from 'vue';
import type { Ref } from 'vue';
import XButton from '@/components/MkSwitch.button.vue';
import { haptic } from '@/utility/haptic.js';

const props = defineProps<{
	modelValue: boolean | Ref<boolean>;
	disabled?: boolean;
	helpText?: string;
	noBody?: boolean;
	trailing?: boolean;
	ariaLabel?: string;
}>();

const emit = defineEmits<{
	(ev: 'update:modelValue', v: boolean): void;
	(ev: 'change', v: boolean): void;
}>();

const fieldId = useId();
const checked = computed(() => unref(props.modelValue));
const toggle = () => {
	if (props.disabled) return;
	emit('update:modelValue', !checked.value);
	emit('change', !checked.value);

	haptic();
};
</script>

<style lang="scss" module>
.root {
	@media (pointer: coarse) {
		min-height: var(--MI-touchTarget);
		align-items: center;

		.toggle::after {
			content: '';
			position: absolute;
			left: 50%;
			top: 50%;
			width: var(--MI-touchTarget);
			height: var(--MI-touchTarget);
			transform: translate(-50%, -50%);
		}
	}

	position: relative;
	display: flex;
	transition: all 0.2s ease;
	user-select: none;

	&:not(.disabled):hover {
		> .toggle {
			border-color: var(--MI_THEME-inputBorderHover) !important;
		}
	}

	&.disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
}

.trailing {
	width: 100%;
	align-items: center;
	gap: 12px;

	.body { order: -1; flex: 1; margin: 0; }
}

.input {
	position: absolute;
	width: 1px;
	height: 1px;
	opacity: 0;
	margin: 0;

	&:focus-visible ~ .toggle {
		outline: 2px solid var(--MI_THEME-focus);
		outline-offset: 2px;
	}
}

.body {
	min-width: 0;
	overflow-wrap: anywhere;
	margin-left: 12px;
	margin-top: 2px;
	display: block;
	transition: inherit;
	color: var(--MI_THEME-fg);
}

.label {
	display: block;
	line-height: max(20px, 1.45em);
	cursor: pointer;
	transition: inherit;
}

.caption {
	margin: var(--MI-formCaptionGap) 0 0;
	color: var(--MI_THEME-muted);
	font-size: var(--MI-captionSize);
	line-height: 1.55;

	&:empty {
		display: none;
	}
}

.help {
	margin-left: 0.5em;
	min-width: 28px;
	min-height: 28px;
	font-size: 1em;
	vertical-align: middle;
}
@container adminForm (min-width: 0px) {
	.root {
		align-items: center;
		gap: 16px;
		min-height: 48px;
		border-bottom: 1px solid var(--MI_THEME-divider);
		padding-bottom: 6px;
	}
	.body { order: -1; flex: 1; margin: 0; min-width: 0; }
	.toggle { flex: none; }
}
@container toolForm (min-width: 0px) {
	.root {
		align-items: center;
		gap: 12px;
		min-height: 50px;
		border-bottom: 1px solid var(--MI_THEME-divider);
	}

	.body { order: -1; flex: 1; margin: 0; min-width: 0; }
	.toggle { flex: none; }
	.label { font-weight: 600; }
	.caption { margin-block: 4px 10px; line-height: 1.55; }
}
</style>
