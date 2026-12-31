<template>
  <Teleport to="body">
    <div ref="target" class="collection-workspace cw-object-editor-overlay cw-point-card-editor" :class="{ 'cw-object-editor-channel': surface === 'channel', 'cw-point-card-motion-enter': visible, 'cw-point-card-motion-leave': !open }" :style="position" :inert="!visible" :aria-hidden="!visible" role="dialog" :aria-label="$t(kind === 'channel' ? 'collectorWorkspace.connection' : 'collectorWorkspace.collectorSettings')"><slot /></div>
  </Teleport>
</template>
<script setup lang="ts">
import { computed, inject, nextTick, ref, watch } from 'vue'
import { workspaceStateConfirmingKey } from '../../hook/useObjectState'
import { useEditorOverlay } from '../../hook/useEditorOverlay'
import { useEditorDismiss } from '../../hook/useEditorDismiss'
const props = defineProps<{ open: boolean; ready: boolean; kind: 'channel' | 'collector'; identity: string; anchor?: HTMLElement; trigger?: HTMLElement; viewport?: HTMLElement; surface: 'card' | 'header' | 'channel' }>()
const emit = defineEmits<{ close: [restoreFocus: boolean] }>()
const key = computed(() => props.open ? `${props.identity}:${props.surface}` : undefined), width = computed(() => props.surface === 'card' ? props.anchor?.offsetWidth || 400 : props.surface === 'header' ? Math.min(660, (props.anchor?.offsetWidth || 636) + 24) : 660)
const { open: visible, position, target } = useEditorOverlay({
  key, width, onSource: computed(() => true), ready: computed(() => props.open && props.ready),
  anchor: () => props.anchor, viewport: () => props.viewport,
  panelWidth: rect => props.surface === 'card' ? rect.width : Math.min(width.value, props.viewport?.clientWidth || 660),
  alignment: { source: () => props.anchor?.querySelector('[data-object-icon]'), panel: () => target.value?.querySelector('[data-object-icon]') },
  sourceStyle: source => {
    if (props.surface === 'channel') return {}
    const title = source.querySelector('.cw-object-title')
    return title ? { '--cw-object-name-width': `${title.getBoundingClientRect().width || 120}px` } : {}
  },
  focus: () => target.value?.querySelector<HTMLElement>('.cw-object-collapse:not(:disabled)'),
})
const confirming = inject(workspaceStateConfirmingKey, ref(false))
let restoreStateFocus = false
watch(confirming, active => {
  if (active) {
    restoreStateFocus = !!target.value?.querySelector('.cw-state-button:focus')
  } else if (restoreStateFocus && props.open) {
    void nextTick(() => {
      const button = target.value?.querySelector<HTMLElement>('.cw-state-button:not(:disabled)')
      const collapse = target.value?.querySelector<HTMLElement>('.cw-object-collapse:not(:disabled)')
      const focusTarget = button || collapse
      focusTarget?.focus({ preventScroll: true })
    })
  }
}, { flush: 'sync' })
useEditorDismiss({ active: computed(() => props.open && !confirming.value), panel: target, anchor: () => props.anchor, trigger: () => props.trigger, dismiss: restoreFocus => emit('close', restoreFocus) })
</script>
