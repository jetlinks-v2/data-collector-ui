<template>
  <section class="cw-signal" :aria-label="$t('collectorWaveObservation.title')">
    <header><strong>{{ $t('collectorWaveObservation.title') }}</strong>
      <span v-if="view.status !== 'observing'" class="cw-muted">{{ $t('collectorWaveObservation.' + view.status) }}</span>
      <small v-else class="cw-muted">{{ $t('collectorWaveObservation.snapshot') }}</small>
    </header>
    <template v-if="view.status === 'observing'">
      <dl>
        <dt>{{ $t('collectorWaveObservation.input') }}</dt>
        <dd>
          {{ view.waitingFirst ? $t('collectorWaveObservation.first') : elapsed(view.receivedAge) }}
          <template v-if="view.block">
            <div>{{ view.block.codec || unknown }} · {{ view.block.rate.toLocaleString() }} Hz ·
              {{ $t('collectorWaveObservation.samples', { n: view.block.samples.toLocaleString() }) }} · {{ duration(view.block.durationMs, 'milliseconds') }}</div>
            <div>{{ clock(view.block.timeSource) }} · {{ view.block.unit || unknown }} ·
              <template v-if="view.block.domain === 'RAW' && view.block.scale != null && view.block.offset != null">
                {{ $t('collectorWaveObservation.raw') }} × {{ view.block.scale }} + ({{ view.block.offset }})
              </template>
              <template v-else>{{ view.block.domain === 'ENGINEERING' ? $t('collectorWaveObservation.engineering') : unknown }}</template>
            </div>
          </template>
        </dd>
        <dt>{{ $t('collectorWaveObservation.window') }}</dt>
        <dd>
          <template v-if="view.windowEnd != null">
            <strong :class="{ 'cw-error': view.quality === 'incomplete' }">{{ quality }}</strong>
            <span v-if="view.received != null && view.expected != null"> · {{ $t('collectorWaveObservation.counts') }}
              {{ view.received.toLocaleString() }} / {{ view.expected.toLocaleString() }}</span>
            <div>{{ dayjs(view.windowEnd).format('YYYY-MM-DD HH:mm:ss.SSS') }} · {{ clock(view.windowTimeSource) }}</div>
            <div v-if="view.processing" class="cw-error">{{ $t(view.processing === 'changed' ? 'collectorWaveObservation.changed' : 'collectorWaveObservation.failed') }}</div>
          </template>
          <template v-else>{{ $t(view.waitingWindow ? 'collectorWaveObservation.waiting' : 'collectorWaveObservation.noWindow') }}</template>
        </dd>
        <dt>{{ $t('collectorWaveObservation.output') }}</dt>
        <dd>{{ view.waitingOutput ? $t('collectorWaveObservation.noOutput') : elapsed(view.outputAge) }}</dd>
      </dl>
      <RuntimeFailureNotice v-if="view.failure" :object="{ ...point, monitoring: undefined }" attention-only />
    </template>
  </section>
</template>
<script setup lang="ts">
import dayjs from 'dayjs'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PointRow } from '../../../../types/workspace'
import { signalObservation } from '../../../../utils/signalObservation'
import { formatMetricQuantity } from '../../../../utils/runtimePresentation'
import RuntimeFailureNotice from './RuntimeFailureNotice.vue'

const props = defineProps<{ point: PointRow; paused?: boolean }>()
const { t } = useI18n()
const view = computed(() => signalObservation(props.point, props.paused))
const unknown = computed(() => t('collectorWaveObservation.unknown'))
const quality = computed(() => {
  const current = view.value
  if (current.status !== 'observing') return unknown.value
  return current.quality === 'good' ? t('collectorWaveObservation.good')
    : current.quality === 'incomplete' ? t('collectorWaveObservation.incomplete') : unknown.value
})
const clock = (source?: string) => source === 'DEVICE_UTC' ? t('collectorWaveObservation.device')
  : source === 'RECEIVE' ? t('collectorWaveObservation.receive') : unknown.value
function duration(value: number, unit: string) {
  const result = formatMetricQuantity(value, unit)!
  return `${result.value} ${result.unit}`
}
const elapsed = (value?: number) => value == null ? unknown.value : t('collectorWaveObservation.ago', { age: duration(value, 'nanoseconds') })
</script>
<style scoped>
.cw-signal { margin-block: 6px 12px; font-size: 12px; font-variant-numeric: tabular-nums; }
.cw-signal header { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.cw-signal dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px; margin: 8px 0 0; line-height: 1.6; }
.cw-signal dt { color: var(--cw-sub); }
.cw-signal dd { margin: 0; overflow-wrap: anywhere; }
</style>
