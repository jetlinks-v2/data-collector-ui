<template>
  <div
    class="cw-point-commands"
    @click.stop
  >
    <j-permission-button
      v-if="reading"
      type="link"
      size="small"
      hasPermission="data-collect:view"
      :aria-label="`${$t('collectorTrial.stop')} ${point.name}`"
      :title="$t('collectorTrial.single.reading')"
      @click="$emit('stop')"
    >
      <AIcon type="LoadingOutlined" />
      {{ $t('collectorTrial.stop') }}
    </j-permission-button>
    <j-permission-button
      v-else-if="readable"
      type="link"
      size="small"
      hasPermission="data-collect:view"
      :aria-label="`${$t('collectorOptions.read')} ${point.name}`"
      :title="reason || configurationHint || $t('collectorWorkspace.savedOnly')"
      :disabled="!!reason || trial?.running"
      @click="$emit('read')"
    >
      <AIcon type="ArrowDownOutlined" />
      {{ $t('collectorOptions.read') }}
    </j-permission-button>
    <j-permission-button
      v-if="writable"
      class="cw-write-button"
      type="link"
      size="small"
      hasPermission="data-collect:update"
      :aria-label="`${$t('WritePoint.index.769007-0')} ${point.name}`"
      :disabled="!!reason || writing"
      :loading="writing"
      :title="reason || configurationHint || $t('WritePoint.index.769007-0')"
      @click="$emit('write')"
    >
      <AIcon
        v-if="!writing"
        type="ArrowUpOutlined"
      />
      {{ $t('collectorOptions.write') }}
    </j-permission-button>
    <j-permission-button
      v-if="!selecting && !point.id.startsWith('_new:')"
      hasPermission="data-collect:view"
      type="link"
      size="small"
      :aria-label="`${$t('collectorHistory.open')} ${point.name}`"
      @click="$emit('history', $event.currentTarget)"
    >
      <AIcon type="HistoryOutlined" />{{ $t('collectorHistory.short') }}
    </j-permission-button>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { accessValues, stateValue, type PointRow } from '../../../../types/workspace'
import type { PointTrialState } from '../../hook/usePointTrial'
const props = defineProps<{
  point: PointRow
  parentEnabled?: boolean
  configurationHint?: string
  busy?: boolean
  selecting?: boolean
  writing?: boolean
  trial?: PointTrialState
}>()
defineEmits<{ read: []; write: []; stop: []; history: [trigger: HTMLElement] }>()
const { t } = useI18n()
const reading = computed(() => props.trial?.running && props.trial.scope === 'point' && props.trial.ids.includes(props.point.id))
const modes = computed(() => accessValues(props.point)),
  readable = computed(() => modes.value.includes('read')),
  writable = computed(() => modes.value.includes('write'))
const reason = computed(() =>
  props.selecting
    ? t('collectorWorkspace.exitSelection')
    : props.point.id.startsWith('_new:') || props.busy
    ? t('collectorList.applyDraft')
    : !props.parentEnabled || stateValue(props.point.state) !== 'enabled'
    ? props.configurationHint || t('collectorWorkspace.disabled')
    : ''
)
</script>
<style scoped>
.cw-point-commands {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.cw-point-commands :deep(.ant-btn) {
  flex: none;
  height: 30px;
  padding-inline: 6px;
  font-size: 12px;
}
</style>
