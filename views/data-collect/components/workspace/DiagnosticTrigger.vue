<template>
  <a-popover :open="open" :trigger="[]" :placement="side === 'top' ? 'topRight' : 'bottomRight'" transition-name="" :auto-adjust-overflow="false" :arrow="true" :overlay-style="position" overlay-class-name="cw-workspace-popover cw-diagnostic-overlay">
    <template #content><div ref="panel" class="cw-diagnostic-scroll"><slot /></div></template>
    <button ref="trigger" type="button" class="cw-diagnostic-trigger" :aria-label="label" :title="label" :aria-expanded="open" @click.stop="toggle"><AIcon type="FileSearchOutlined" /><span class="cw-action-label">{{ label }}</span></button>
  </a-popover>
</template>
<script setup lang="ts">
import { toRef } from 'vue'
import { useHoverPanel } from '../../hook/useHoverPanel'
const props = defineProps<{ open: boolean; label: string }>()
const emit = defineEmits<{ visibility: [visible: boolean] }>()
const { trigger, panel, position, side, toggle } = useHoverPanel(toRef(props, 'open'), visible => emit('visibility', visible))
</script>
