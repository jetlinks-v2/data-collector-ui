<template>
  <div v-if="object.runtime?.available" class="cw-data-flow" :class="{'has-outcomes':hasOutcomeShare}">
    <div v-if="!point" class="cw-collection-path" :aria-label="$t('collectorMonitoring.path.label')">
      <div v-for="step in path" :key="step.id" class="cw-collection-step" :class="{bad:step.failed}" :title="$t(step.hint)">
        <span class="cw-collection-step-name"><AIcon :type="step.failed ? 'WarningOutlined' : step.icon" />{{ $t(step.label) }}</span>
        <strong v-if="step.value != null">{{ number(step.value) }}<small v-if="step.unit">{{ step.unit }}</small></strong>
        <small v-else>{{ $t('collectorMonitoring.empty.calculating') }}</small>
      </div>
    </div>
    <div v-if="point && cadence && compact" class="cw-cadence-inline" :class="{'is-stale':stale}" :title="intervalHint">
      <span><AIcon type="FieldTimeOutlined" />{{ $t('collectorMonitoring.scheduledEvery', { time: intervalText(cadence.expectedMillis) }) }}</span>
      <span v-if="actual == null" class="cw-cadence-waiting">{{ waitingText }}</span>
      <span v-else class="cw-cadence-current">
        <span>{{ $t(stale ? 'collectorMonitoring.previousInterval' : 'collectorMonitoring.actual') }}</span>
        <strong>{{ intervalText(actual) }}</strong>
      </span>
    </div>
    <div v-else-if="point && cadence" class="cw-read-cadence" :class="{'is-stale':stale}" :title="intervalHint">
      <div class="cw-cadence-heading"><span><AIcon type="FieldTimeOutlined" />{{ $t('collectorMonitoring.path.every',{time:milliseconds(expected)}) }}</span><span>{{ $t(stale ? 'collectorMonitoring.previousInterval' : 'collectorMonitoring.arrivalInterval') }}</span></div>
      <div class="cw-read-interval" role="img" :aria-label="intervalHint">
        <span>{{ $t('collectorMonitoring.path.previousRead') }}</span>
        <div class="cw-read-gap" :class="{'is-waiting':actual == null}"><i /><time>{{ actual == null ? waitingText : milliseconds(actual) }}</time><i /></div>
        <span>{{ $t('collectorMonitoring.path.currentRead') }}</span>
      </div>
    </div>
    <div v-else-if="point && showRuntimeMetric(object,actual,['lastReceivedIntervalNanos'])" class="cw-interval" :title="intervalHint">
      <AIcon type="FieldTimeOutlined" />
      <span class="cw-interval-label">{{ $t(compact && hasOutcomeShare ? 'collectorMonitoring.compactArrivalInterval' : 'collectorMonitoring.averageArrivalInterval') }}</span>
      <span class="cw-interval-value" :class="{'is-empty':actual == null}">{{ actual == null ? $t(`collectorMonitoring.empty.${intervalEmpty}`) : milliseconds(actual) }}</span>
    </div>
    <div v-if="point && cadence && (!compact || stale || (cadence.count > 0 && cadence.quantityRatio != null))" class="cw-cadence-summary">
      <span v-if="!compact && actual != null" :title="$t('collectorMonitoring.periodHint')"><AIcon type="ColumnWidthOutlined" />{{ $t(actual === cadence.expectedMillis ? 'collectorMonitoring.matchingPeriod' : actual > cadence.expectedMillis ? 'collectorMonitoring.slowerBy' : 'collectorMonitoring.fasterBy',{time:milliseconds(Math.abs(actual-cadence.expectedMillis))}) }}</span>
      <span v-if="cadence.quantityRatio != null" :title="$t('collectorMonitoring.quantityHint',{time:milliseconds(cadence.windowMillis)})"><AIcon type="BarChartOutlined" />{{ $t('collectorMonitoring.quantityComparison',{value:number(cadence.quantityRatio*100)}) }}</span>
      <span v-if="cadence.ageNanos != null && (compact ? stale : cadence.quantityRatio == null || stale)" :class="{warn:stale}" :title="$t(stale ? 'collectorMonitoring.longGapHint' : 'collectorMonitoring.scheduledAgeHint')"><AIcon type="HistoryOutlined" />{{ $t('collectorMonitoring.readAgo',{time:milliseconds(cadence.ageNanos/1e6)}) }}</span>
    </div>
    <div v-if="filtered || monitoring?.processing || (!sparse && hasOtherOutcomes)" class="cw-flow-summary">
      <a-tooltip v-if="hasOutcomeShare" :title="flowHint">
        <span class="cw-flow-result" tabindex="0" :aria-label="flowHint" @click.stop>
          <span>{{ $t('collectorMonitoring.outputShare',{value:number((monitoring?.outcomes?.output || 0)/total*100)}) }}</span>
          <span class="cw-outcome-bar" aria-hidden="true"><i v-for="item in segments" :key="item.id" :class="item.id" :style="{width:`${item.value/total*100}%`}" /></span>
        </span>
      </a-tooltip>
      <a-popover v-if="filtered" :trigger="['hover','focus','click']" placement="bottom" :destroy-tooltip-on-hide="true" overlay-class-name="cw-workspace-popover cw-filter-overlay">
        <template #content><div class="cw-filter-details"><strong>{{ $t('collectorMonitoring.ignored') }}</strong><div v-for="item in filters" :key="item.id"><span><AIcon :type="item.icon" />{{ $t(`collectorMonitoring.filterReasons.${item.id}`) }}</span><b>{{ number(item.value) }}<small>{{ flowUnit }}</small></b></div><small>{{ $t(totals ? 'collectorMonitoring.filteredTotalHint' : 'collectorMonitoring.filterHint') }}</small></div></template>
        <button class="cw-flow-filter" :aria-label="$t('collectorMonitoring.ignored')" @click.stop><AIcon type="FilterOutlined" />{{ number(filtered) }}<small>{{ flowUnit }}</small><AIcon type="DownOutlined" /></button>
      </a-popover>
      <span v-if="!sparse && monitoring?.outcomes && (monitoring.outcomes.failed + monitoring.outcomes.rejected) > 0" class="bad" :title="$t('collectorMonitoring.failedHint')"><AIcon type="WarningOutlined" />{{ number(monitoring.outcomes.failed + monitoring.outcomes.rejected) }}<small>/s</small></span>
      <span v-if="monitoring?.processing" class="warn" :title="$t('collectorMonitoring.processingHint')"><AIcon type="HourglassOutlined" />{{ number(monitoring.processing) }}</span>
    </div>
    <div v-if="retrySeconds != null" class="cw-flow-note warn"><AIcon type="ClockCircleOutlined" />{{ $t('collectorMonitoring.retryAfter',{seconds:retrySeconds}) }}</div>
    <div v-if="!point || (!compact && monitoring?.rateWindowMillis != null && (!cadence || cadence.quantityRatio != null))" class="cw-flow-window">
      <span v-if="!point" :class="{bad:readFailed}" :title="$t(flow.execution.hint)"><AIcon :type="readFailed ? 'WarningOutlined' : 'PlayCircleOutlined'" />{{ $t(flow.execution.label) }} <b>{{ number(flow.execution.value) }}</b><small v-if="!flow.totals && flow.execution.value != null">{{ $t('collectorMonitoring.path.runsPerSecond') }}</small></span>
      <span v-if="monitoring?.rateWindowMillis != null && (point || !flow.totals)">{{ $t('collectorMonitoring.rateWindow',{time:milliseconds(monitoring.rateWindowMillis)}) }}</span>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CollectorObject } from '../../../../types/workspace'
import { objectDisplayState, stateValue } from '../../../../types/workspace'
import { collectorFlowMetrics, runtimeMetricEmptyState, showRuntimeMetric } from '../../../../utils/runtimeMonitoring'
import { formatMetricQuantity } from '../../../../utils/runtimePresentation'

const props=defineProps<{object:CollectorObject;point?:boolean;compact?:boolean}>()
const { t,locale }=useI18n()
const monitoring=computed(()=>props.object.monitoring)
const formatter=computed(()=>new Intl.NumberFormat(locale.value,{maximumFractionDigits:1}))
const number=(value?:number)=>value == null ? t('collectorMonitoring.empty.noSamples') : formatter.value.format(value)
const cadence=computed(()=>monitoring.value?.cadence)
const sparse=computed(()=>Boolean(cadence.value && (cadence.value.windowMillis == null || cadence.value.windowMillis/cadence.value.expectedMillis < 20)))
const flow=computed(()=>collectorFlowMetrics(props.object))
const totals=computed(()=>sparse.value || !props.point && flow.value.totals)
const filtered=computed(()=>totals.value ? monitoring.value?.filteredTotal : monitoring.value?.filteredRate)
const flowUnit=computed(()=>totals.value ? '' : '/s')
const filterValues=computed(()=>totals.value ? monitoring.value?.filterTotals : monitoring.value?.filterRates)
const expected=computed(()=>cadence.value?.expectedMillis)
const actual=computed(()=>{
  const value=cadence.value ? cadence.value.intervalNanos : monitoring.value?.receivedAverageIntervalNanos
  return value == null ? undefined : value/1e6
})
const intervalEmpty=computed(()=>{
  const state=runtimeMetricEmptyState(props.object,['lastReceivedIntervalNanos'])
  return state === 'calculating' ? 'waitingData' : state
})
// Task executions and received values have different units; do not present them as consecutive stages.
const readFailed=computed(()=>['collect','read','request','connect'].includes(props.object.runtime?.currentFailure?.stage || ''))
const path=computed(()=>flow.value.steps.map(step=>({...step,failed:step.id === 'received' ? readFailed.value : step.id === 'output' && props.object.runtime?.currentFailure?.stage === 'output'})))
const milliseconds=(value?:number)=>{
  if(value == null)return t('collectorMonitoring.empty.noSamples')
  const display=formatMetricQuantity(value,'milliseconds',number)!
  return `${display.value} ${display.unit}`
}
const waitingText = computed(() => t(cadence.value?.count ? 'collectorMonitoring.awaitingMore' : 'collectorMonitoring.awaitingFirst'))
// 卡片和列表按设置周期统一单位，避免 1 秒附近的抖动让实际间隔在秒与毫秒间跳动。
const intervalFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 3 }))
function intervalText(millis: number) {
  if (!cadence.value || millis < 1) return milliseconds(millis)
  const expected = cadence.value.expectedMillis
  if (expected < 1000) return `${number(millis)} ms`
  const [scale, unit] = expected >= 3600000 ? [3600000, 'h'] as const
    : expected >= 60000 ? [60000, 'min'] as const : [1000, 's'] as const
  return `${intervalFormat.value.format(millis / scale)} ${unit}`
}
const intervalHint = computed(() => {
  if (!cadence.value) return t('collectorMonitoring.averageArrivalHint', {
    actual: milliseconds(actual.value),
    age: milliseconds(monitoring.value?.receivedAgeNanos == null ? undefined : monitoring.value.receivedAgeNanos / 1e6)
  })
  const configured = t('collectorMonitoring.scheduledEvery', { time: milliseconds(cadence.value.expectedMillis) })
  if (actual.value == null) return `${configured} · ${waitingText.value}`
  const difference = actual.value - cadence.value.expectedMillis
  return `${configured} · ${t('collectorMonitoring.scheduledIntervalHint', {
    actual: milliseconds(actual.value),
    difference: `${difference >= 0 ? '+' : '−'}${milliseconds(Math.abs(difference))}`
  })}`
})
const segments=computed(()=>{
  const values=monitoring.value?.outcomes
  return values ? [{id:'output',value:values.output},{id:'filtered',value:values.filtered},{id:'failed',value:values.failed+values.rejected},{id:'other',value:values.cancelled+values.outOfOrder}] : []
})
const total=computed(()=>segments.value.reduce((sum,item)=>sum+item.value,0))
const hasOtherOutcomes=computed(()=>segments.value.some(item=>item.id !== 'output' && item.value > 0))
const hasOutcomeShare=computed(()=>!sparse.value && total.value > 0 && hasOtherOutcomes.value)
const flowHint=computed(()=>t('collectorMonitoring.flowHint',{output:number(monitoring.value?.outcomes?.output),filtered:number(monitoring.value?.outcomes?.filtered),failed:number(monitoring.value?.outcomes?.failed),rejected:number(monitoring.value?.outcomes?.rejected),other:number((monitoring.value?.outcomes?.cancelled || 0)+(monitoring.value?.outcomes?.outOfOrder || 0))}))
const filters=computed(()=>[
  {id:'outlier',icon:'FilterOutlined',value:filterValues.value?.outlier},
  {id:'unchanged',icon:'PauseOutlined',value:filterValues.value?.unchanged},
  {id:'deadband',icon:'ColumnWidthOutlined',value:filterValues.value?.deadband},
  {id:'conversion',icon:'FunctionOutlined',value:filterValues.value?.conversion},
].filter(item=>item.value != null))
const retrySeconds=computed(()=>props.object.runtime?.protectionState === 'retrying' && monitoring.value?.nextRetryTime != null
  ? Math.max(0,Math.ceil((monitoring.value.nextRetryTime-monitoring.value.timestamp)/1000)) : undefined)
// 年龄使用服务端单调时钟的时长，页面只随已有采样更新，不新增逐卡定时器。
const stale=computed(()=>!['disabled','paused','stopped'].includes(stateValue(objectDisplayState(props.object))) && cadence.value?.ageNanos != null && cadence.value.ageNanos/1e6 > cadence.value.expectedMillis*2)
</script>
