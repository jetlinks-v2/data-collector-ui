<template>
  <div class="cw-wave-settings">
    <strong>{{ $t('collectorWaveEdit.features') }}</strong>
    <div class="cw-wave-options" role="group" :aria-label="$t('collectorWaveEdit.features')">
      <a-checkbox
        v-for="id in signalFeatureIds"
        :key="id"
        :checked="outputs.includes(id)"
        @change="toggle(id, $event.target.checked)"
      >{{ $t(`collectorWaveEdit.${id}`) }}</a-checkbox>
    </div>
    <small v-if="error" class="cw-error" role="alert">{{ error }}</small>
    <small v-else class="cw-muted cw-wave-preview">
      <span>{{ $t('collectorWaveEdit.result') }} · {{ $t('collectorWaveEdit.number') }}</span>
      <span v-for="id in outputs" :key="id" class="cw-wave-field"><code>{{ id }}</code> {{ signalFeatureUnit(id, unit) }}</span>
    </small>
    <small v-if="outputs.includes('crestFactor')" class="cw-muted">{{ $t('collectorWaveEdit.zeroWindow') }}</small>
    <details class="cw-muted">
      <summary>{{ $t('collectorWaveEdit.window') }}</summary>
      <p>{{ $t('collectorWaveEdit.continuity') }}</p>
      <p>{{ $t('collectorWaveEdit.calculation') }}</p>
      <p>{{ $t('collectorWaveEdit.rmsCalculation') }}</p>
      <p>{{ $t('collectorWaveEdit.crestCalculation') }}</p>
      <p>{{ $t('collectorWaveEdit.timestamp') }}</p>
    </details>
    <a-checkbox
      :checked="storage.includes('storageData')"
      @change="emit('update:storage', $event.target.checked ? ['storageData'] : [])"
    >{{ $t('collectorWaveEdit.store') }}</a-checkbox>
    <small class="cw-muted">{{ $t('collectorWaveEdit.storeHint') }}</small>
  </div>
</template>
<script setup lang="ts">
import { signalFeatureIds, signalFeatureUnit } from '../../../../utils/signalFeatures'

const props = defineProps<{ outputs: string[]; storage: string[]; unit?: string; error?: string }>()
const emit = defineEmits<{ 'update:outputs': [value: string[]]; 'update:storage': [value: string[]] }>()
function toggle(id: string, checked: boolean) {
  emit('update:outputs', signalFeatureIds.filter(key => key === id ? checked : props.outputs.includes(key)))
}
</script>
<style scoped>
.cw-wave-settings { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; padding-bottom: 8px; font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
.cw-wave-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 9em), 1fr)); gap: 4px 8px; }
.cw-wave-settings :deep(.ant-checkbox-wrapper) { margin: 0; min-width: 0; font-size: inherit; white-space: normal; }
.cw-wave-preview { display: flex; flex-wrap: wrap; gap: 2px 10px; }
.cw-wave-field { min-width: 0; }
.cw-wave-settings summary { cursor: pointer; }
.cw-wave-settings p { margin: 6px 0 0; }
</style>
