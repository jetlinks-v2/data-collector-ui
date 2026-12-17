<template>
  <div v-if="state?.total" class="cw-read-feedback" :class="{failed:state.error,success:!state.running && !state.cancelled && state.completed === state.total}" role="status" :aria-label="label" aria-live="polite">
    <AIcon :type="state.running ? 'LoadingOutlined' : state.error ? 'ExclamationCircleOutlined' : state.cancelled ? 'PauseCircleOutlined' : state.completed === state.total ? 'CheckCircleOutlined' : 'InfoCircleOutlined'" />
    <a-tooltip :title="state.error || label"><span class="cw-read-result-label">{{ label }}</span></a-tooltip>
    <a-button v-if="state.running" type="text" size="small" @click="$emit('stop')">{{ $t('collectorTrial.stop') }}</a-button>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PointTrialState } from '../../hook/usePointTrial'
const props=defineProps<{state:PointTrialState}>()
defineEmits<{stop:[]}>()
const {t}=useI18n()
const label=computed(()=>{
  const state=props.state
  const key=state.running ? 'reading' : state.cancelled ? 'cancelled' : state.error ? 'failed' : state.completed === state.total ? 'complete' : 'partial'
  return t(`collectorTrial.${state.total === 1 ? 'single.' : ''}${key}`,{count:state.completed,total:state.total})
})
</script>
<style scoped>
.cw-read-feedback{display:flex;align-items:center;gap:6px;min-height:24px;font-size:12px;color:var(--jet-theme-text-secondary,var(--cw-muted));flex-wrap:wrap}
.cw-read-feedback.success{color:var(--jet-theme-success,#52c41a)}
.cw-read-feedback.failed{color:var(--jet-theme-error,#ff4d4f)}
.cw-read-feedback :deep(.ant-btn){height:22px;padding-inline:4px;font-size:12px}
</style>
