<template>
  <div
    class="cw-point-commands"
    @click.stop
  >
    <PointReadFeedback
      v-if="trial?.scope === 'point' && trial.ids.includes(point.id)"
      compact
      :point="point"
      :state="trial"
      @stop="$emit('stop')"
    />
    <j-permission-button
      v-if="readable"
      type="link"
      size="small"
      hasPermission="data-collect:view"
      :aria-label="`${$t('collectorOptions.read')} ${point.name}`"
      :title="reason || $t('collectorWorkspace.savedOnly')"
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
      :title="reason || $t('WritePoint.index.769007-0')"
      @click="$emit('write')"
    >
      <AIcon
        v-if="!writing"
        type="ArrowUpOutlined"
      />
      {{ $t('collectorOptions.write') }}
    </j-permission-button>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { accessValues, stateValue, type PointRow } from '../../../../types/workspace'
import type { PointTrialState } from '../../hook/usePointTrial'
import PointReadFeedback from './PointReadFeedback.vue'
const props = defineProps<{
  point: PointRow
  parentEnabled?: boolean
  busy?: boolean
  selecting?: boolean
  writing?: boolean
  trial?: PointTrialState
}>()
defineEmits<{ read: []; write: []; stop: [] }>()
const { t } = useI18n()
const modes = computed(() => accessValues(props.point)),
  readable = computed(() => modes.value.includes('read')),
  writable = computed(() => modes.value.includes('write'))
const reason = computed(() =>
  props.selecting
    ? t('collectorWorkspace.exitSelection')
    : props.point.id.startsWith('_new:') || props.busy
    ? t('collectorList.applyDraft')
    : !props.parentEnabled || stateValue(props.point.state) !== 'enabled'
    ? t('collectorWorkspace.disabled')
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
  height: 24px;
  padding-inline: 4px;
  font-size: 12px;
}
</style>
