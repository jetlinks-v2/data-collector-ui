<template><span class="cw-badge" :class="tone" :title="title || (iconOnly ? text : undefined)" :role="iconOnly ? 'img' : undefined" :aria-label="iconOnly ? text : undefined"><AIcon :type="icons[state] || toneIcons[tone]" />{{ iconOnly ? '' : text }}</span></template>
<script setup lang="ts">
import { computed } from 'vue'
import type { CollectorObject } from '../../../../types/workspace'
import { useI18n } from 'vue-i18n'
import { objectDisplayState, objectStateText, objectTone, stateTone, stateValue } from '../../../../types/workspace'
import { runtimeFailureReason } from '../../../../utils/runtimePresentation'
import { workspaceObjectRuntimeKey } from '../../../../utils/workspaceObjectStatus'
const { t, te } = useI18n()
const props = defineProps<{ object: CollectorObject; iconOnly?: boolean; runtimeState?: string }>()
const state = computed(() => props.runtimeState ?? stateValue(objectDisplayState(props.object)))
const tone = computed(() => props.runtimeState ? stateTone(props.runtimeState) : objectTone(props.object))
const text = computed(() => {
  if (props.runtimeState) {
    const key = workspaceObjectRuntimeKey(props.runtimeState)
    return te(key) ? t(key) : t('collectorWorkspace.unknown')
  }
  if (stateValue(props.object.state) === 'disabled') return t('collectorWorkspace.disabled')
  return objectStateText(props.object, value => {
    if (value === 'disabled') return t('collectorWorkspace.disabled')
    if (value === 'unavailable') return t('collectorWorkspace.unavailable')
    const key = `collectorRuntime.states.${value}`
    return te(key) ? t(key) : undefined
  }) || t('collectorWorkspace.unknown')
})
const title = computed(() => {
  if (props.runtimeState && tone.value !== 'bad' && tone.value !== 'warn') return undefined
  const failure = props.object.runtime?.currentFailure || (!props.object.runtime?.failureSettled ? props.object.runtime?.lastFailure : undefined)
  if (!failure) return undefined
  return `${runtimeFailureReason(failure.reason,t,te)} · 0x${(failure.code >>> 0).toString(16).toUpperCase()}`
})
const icons: Record<string, string> = { pending:'ClockCircleOutlined', open:'StopOutlined', retrying:'ClockCircleOutlined', halfOpen:'SyncOutlined', paused:'PauseCircleOutlined', disabled:'PauseCircleOutlined', stopped:'PauseCircleOutlined', collectionError:'CloseCircleOutlined', recentError:'WarningOutlined', recovered:'CheckCircleOutlined' }
const toneIcons = { ok: 'CheckCircleOutlined', warn: 'ClockCircleOutlined', bad: 'CloseCircleOutlined', gray: 'QuestionCircleOutlined' }
</script>
