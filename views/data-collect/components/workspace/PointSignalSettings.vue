<template>
  <div class="cw-wave-settings">
    <div class="cw-wave-options" role="group" :aria-label="$t('collectorWaveEdit.features')">
      <strong>{{ $t('collectorWaveEdit.features') }}</strong>
      <a-checkbox
        v-for="id in features"
        :key="id"
        :checked="outputs.includes(id)"
        @change="toggle(id, $event.target.checked)"
      >{{ $t(`collectorWaveEdit.${id}`) }}</a-checkbox>
    </div>
    <small v-if="error" class="cw-error" role="alert">{{ error }}</small>
    <small v-else class="cw-muted">
      {{ $t('collectorWaveEdit.result') }}
      <span v-for="id in outputs" :key="id" class="cw-wave-field"><code>{{ id }}</code> · {{ $t('collectorWaveEdit.number') }} {{ unit }}</span>
    </small>
    <details class="cw-muted">
      <summary>{{ $t('collectorWaveEdit.window') }}</summary>
      <p>{{ $t('collectorWaveEdit.continuity') }}</p>
      <p>{{ $t('collectorWaveEdit.calculation') }}</p>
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
const props = defineProps<{ outputs: string[]; storage: string[]; unit?: string; error?: string }>()
const emit = defineEmits<{ 'update:outputs': [value: string[]]; 'update:storage': [value: string[]] }>()
const features = ['rms', 'peak']
function toggle(id: string, checked: boolean) {
  emit('update:outputs', features.filter(key => key === id ? checked : props.outputs.includes(key)))
}
</script>
<style scoped>
.cw-wave-settings { display: grid; gap: 6px; padding-bottom: 8px; font-size: 12px; }
.cw-wave-options { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.cw-wave-settings :deep(.ant-checkbox-wrapper) { margin: 0; font-size: inherit; }
.cw-wave-field { display: inline-block; margin-inline-start: 8px; }
.cw-wave-settings summary { cursor: pointer; }
.cw-wave-settings p { margin: 6px 0 0; }
</style>
