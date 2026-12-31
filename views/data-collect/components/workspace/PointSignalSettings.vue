<template>
  <div class="cw-wave-settings">
    <div class="cw-wave-title">
      <strong>{{ $t('collectorWaveEdit.features') }} · {{ signalFeatureIds.filter(id => outputs.includes(id)).length }}/{{ signalFeatureIds.length }}</strong>
      <small v-if="unit && outputs.some(id => signalFeatureUnit(id, unit))" class="cw-muted">{{ $t('collectorWaveView.amplitudeUnit') }} {{ unit }}</small>
    </div>
    <div class="cw-wave-options" role="group" :aria-label="$t('collectorWaveEdit.features')">
      <a-checkbox
        v-for="id in signalFeatureIds"
        :key="id"
        :checked="outputs.includes(id)"
        @change="emit('update:outputs', toggle(outputs, id, $event.target.checked))"
      >{{ $t(`collectorWaveEdit.${id}`) }}</a-checkbox>
    </div>
    <small v-if="error" class="cw-error" role="alert">{{ error }}</small>
    <small v-if="outputs.length === 1 && outputs[0] === 'crestFactor'" class="cw-muted">{{ $t('collectorWaveEdit.zeroWindow') }}</small>
    <details class="cw-muted">
      <summary>{{ $t('collectorWaveEdit.window') }}</summary>
      <small v-if="outputs.length" class="cw-wave-preview">
        <span>{{ $t('collectorWaveEdit.result') }} · {{ $t('collectorWaveEdit.number') }}</span>
        <span v-for="id in outputs" :key="id" class="cw-wave-field"><code>{{ id }}</code> {{ signalFeatureUnit(id, unit) }}</span>
      </small>
      <p v-if="outputs.includes('crestFactor') && outputs.length > 1">{{ $t('collectorWaveEdit.zeroWindow') }}</p>
      <p>{{ $t('collectorWaveEdit.continuity') }}</p>
      <p>{{ $t('collectorWaveEdit.calculation') }}</p>
      <p>{{ $t('collectorWaveEdit.rmsCalculation') }}</p>
      <p>{{ $t('collectorWaveEdit.crestCalculation') }}</p>
      <p>{{ $t('collectorWaveEdit.timestamp') }}</p>
    </details>
    <a-checkbox
      :checked="storage.includes('storageData')"
      @change="emit('update:storage', toggle(storage, 'storageData', $event.target.checked))"
    >{{ $t('collectorWaveEdit.store') }}</a-checkbox>
    <small class="cw-muted">{{ $t('collectorWaveEdit.storeHint') }}</small>
  </div>
</template>
<script setup lang="ts">
import { signalFeatureIds, signalFeatureUnit } from '../../../../utils/signalFeatures'

defineProps<{ outputs: string[]; storage: string[]; unit?: string; error?: string }>()
const emit = defineEmits<{ 'update:outputs': [value: string[]]; 'update:storage': [value: string[]] }>()
function toggle(values: string[], id: string, checked: boolean) {
  return checked ? [...values, id] : values.filter(key => key !== id)
}
</script>
<style scoped>
.cw-wave-settings { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; padding-bottom: 8px; font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
.cw-wave-title { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.cw-wave-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 12px; }
.cw-wave-settings :deep(.ant-checkbox-wrapper) { margin: 0; min-width: 0; font-size: inherit; white-space: normal; }
.cw-wave-preview { display: flex; flex-wrap: wrap; gap: 2px 10px; margin-top: 6px; }
.cw-wave-field { min-width: 0; }
.cw-wave-settings summary { cursor: pointer; }
.cw-wave-settings p { margin: 6px 0 0; }
</style>
