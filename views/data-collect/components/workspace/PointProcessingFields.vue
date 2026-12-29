<template>
  <template v-if="provider === 'point-cleaning'">
    <a-select
      v-if="config.action === 'quality'"
      mode="tags"
      size="small"
      class="point-tags"
      :value="config.states"
      :options="states"
      :aria-label="$t('pointProcessing.quality')"
      @update:value="set('states', $event)"
    />
    <template v-else-if="config.action === 'fixed' || config.action === 'previous'">
      <a-select
        mode="tags"
        :open="false"
        :options="[]"
        :token-separators="[',','，',';']"
        :max-tag-count="1"
        size="small"
        class="point-tags"
        :value="config.invalidValues"
        :placeholder="$t('collectorSignal.invalidMarkersPlaceholder')"
        :aria-label="$t('collectorSignal.invalidMarkers')"
        @update:value="set('invalidValues', $event)"
      />
      <span v-if="config.action === 'fixed'" class="cw-processing-phrase">
        →
        <a-input-number string-mode size="small" :controls="false" :value="config.value" :aria-label="$t('pointProcessing.fixed')" @update:value="set('value', $event)" />
      </span>
      <span v-else class="cw-processing-phrase">
        {{ $t('pointProcessing.maxAge') }}
        <a-input-number size="small" :min="1" :precision="0" :value="config.maxAgeMillis" :aria-label="$t('pointProcessing.maxAge')" @update:value="set('maxAgeMillis', $event)" /> ms
      </span>
    </template>
    <template v-else-if="config.action === 'rangeFixed' || config.action === 'rangePrevious'">
      <span class="cw-processing-phrase">
        <a-input size="small" :value="config.min" :aria-label="$t('collectorProcessing.min')" @update:value="set('min', $event)" />
        ～
        <a-input size="small" :value="config.max" :aria-label="$t('collectorProcessing.max')" @update:value="set('max', $event)" />
      </span>
      <span class="cw-processing-phrase cw-muted">{{ $t('pointProcessing.beforeConversion') }}</span>
      <span v-if="config.action === 'rangeFixed'" class="cw-processing-phrase">
        →
        <a-input size="small" :value="config.value" :aria-label="$t('pointProcessing.replacementValue')" @update:value="set('value', $event)" />
      </span>
      <span v-else class="cw-processing-phrase">
        {{ $t('pointProcessing.maxAge') }}
        <a-input size="small" :value="maxAgeText" :aria-label="$t('pointProcessing.maxAge')" @update:value="setMaxAge($event)" /> ms
      </span>
    </template>
    <span v-else-if="config.action === 'zero'" class="cw-processing-phrase">
      |x| ≤
      <a-input-number string-mode :min="0" :controls="false" size="small" :value="config.limit" :aria-label="$t('pointProcessing.zero')" @update:value="set('limit', $event)" />
      → 0
    </span>
    <span v-else-if="config.action === 'constant'" class="cw-processing-phrase">
      <a-input-number :min="2" :max="2147483647" :precision="0" size="small" :value="config.samples" :aria-label="$t('pointProcessing.constant')" @update:value="set('samples', $event)" />
      {{ $t('collectorSignal.samplesUnit') }}
    </span>
    <span v-else class="cw-muted">{{ $t('pointProcessing.' + config.action + 'Hint') }}</span>
  </template>
  <template v-else-if="provider === 'point-mapping'">
    <template v-if="config.type === 'linear'">
      <template v-for="field in bounds" :key="field">
        <span v-if="field === 'targetLow'">→</span>
        <span class="cw-processing-phrase">
          <span v-if="field === 'high' || field === 'targetHigh'">～</span>
          <a-input-number size="small" :controls="false" string-mode :value="config[field]" :aria-label="$t('pointProcessing.' + field)" @update:value="set(field, $event)" />
        </span>
      </template>
    </template>
    <div v-else-if="config.type === 'enum'" class="point-entries">
      <div v-for="(entry, index) in config.entries" :key="index" class="point-entry">
        <a-input size="small" :value="entry.key" :placeholder="$t('pointProcessing.key')" :aria-label="$t('pointProcessing.key')" @update:value="edit(index, 'key', $event)" />
        →
        <a-input size="small" :value="entry.label" :placeholder="$t('pointProcessing.label')" :aria-label="$t('pointProcessing.label')" @update:value="edit(index, 'label', $event)" />
        <a-button type="text" size="small" :disabled="config.entries.length === 1" :aria-label="$t('pointProcessing.remove')" @click="remove(index)"><AIcon type="MinusOutlined" /></a-button>
      </div>
      <a-button type="link" size="small" @click="set('entries', [...config.entries, { key:'', label:'' }])"><AIcon type="PlusOutlined" />{{ $t('pointProcessing.add') }}</a-button>
    </div>
    <span v-else-if="config.type === 'bit'" class="cw-processing-phrase">
      {{ $t('pointProcessing.index') }}
      <a-input-number size="small" :precision="0" :min="0" :max="63" :value="config.index" :aria-label="$t('pointProcessing.index')" @update:value="set('index', $event)" />
    </span>
  </template>
  <ConfigSelect v-else-if="provider === 'edge'" :value="config.direction" :options="directions" size="small" class="cw-inline-mode" :aria-label="$t('pointProcessing.edge')" @update:value="set('direction', $event)" />
  <span v-else-if="provider === 'sample'" class="cw-processing-phrase">
    <a-input-number :min="1" :precision="0" size="small" :value="config.every" :aria-label="$t('pointProcessing.' + config.type)" @update:value="set('every', $event)" />
    {{ config.type === 'interval' ? 'ms' : $t('collectorSignal.samplesUnit') }}
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfigSelect from '../../../../components/ConfigSelect.vue'
import type { PluginConfiguration } from '../../../../types/workspace'
import { maxAgeMillisFromInput } from '../../../../utils/pointProcessing'

const props = defineProps<{ provider: string; configuration: PluginConfiguration }>()
const emit = defineEmits<{ 'update:configuration': [value: PluginConfiguration] }>()
const config = computed(() => props.configuration)
const maxAgeText = computed(() => typeof config.value.maxAgeMillis === 'string'
  ? config.value.maxAgeMillis
  : typeof config.value.maxAgeMillis === 'number' ? String(config.value.maxAgeMillis) : '')
const { t } = useI18n()
const bounds = ['low', 'high', 'targetLow', 'targetHigh']
const states = ['good','uncertain','bad','unknown'].map(value => ({ value, label:value }))
const directions = computed(() => ['rising','falling','both'].map((value, index) => ({
  value, label:t('pointProcessing.' + value), icon:['RiseOutlined','FallOutlined','SwapOutlined'][index],
})))

function set(key: string, value: unknown) {
  emit('update:configuration', { ...config.value, [key]:value })
}

function setMaxAge(value: string) {
  set('maxAgeMillis', maxAgeMillisFromInput(value) ?? value)
}

function edit(index: number, field: string, value: string) {
  const entries = config.value.entries.slice()
  entries[index] = { ...entries[index], [field]:value }
  set('entries', entries)
}

function remove(index: number) {
  const entries = config.value.entries.slice()
  entries.splice(index, 1)
  set('entries', entries)
}
</script>

<style scoped>
.cw-processing-phrase :deep(.ant-input-number), .cw-processing-phrase :deep(.ant-input) { width:78px; max-width:100%; }
.point-tags { flex:1; min-width:100px; max-width:100%; }
.point-entries { display:grid; gap:4px; width:100%; min-width:0; justify-items:start; }
.point-entry { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr) auto; align-items:center; gap:4px; width:100%; }
</style>
