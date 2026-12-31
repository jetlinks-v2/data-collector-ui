<template>
  <div v-if="variant === 'summary'" class="cw-collector-data">
    <p v-if="summaryUnavailable" class="cw-monitoring-empty">{{ objectStatus?.hint || stateText }}</p>
    <RuntimeDataFlow v-else-if="object.runtime" :object="object" />
    <a-skeleton v-else active :title="false" :paragraph="{rows:2,width:['90%','60%']}" :aria-label="$t('collectorWorkspace.loading')" />
  </div>
  <span v-if="objectStatus && variant === 'status' && showConfiguration !== false" class="cw-badge gray">{{ objectStatus.configuration }}</span>
  <a-popover v-if="variant !== 'summary'" :open="variant !== 'values' && !detailsOpen && !confirming && open" @open-change="open = variant !== 'values' && !confirming && !directPointEntry && (variant !== 'navigation' || (!detailsOpen && !restoredFocus)) && $event" :trigger="variant === 'values' ? [] : ['hover', 'focus']" :mouse-enter-delay="0.15" :mouse-leave-delay="0.15" :arrow="true" :placement="variant === 'navigation' || variant === 'group' ? 'rightTop' : 'bottomRight'" :destroy-tooltip-on-hide="true" overlay-class-name="cw-workspace-popover cw-monitoring-overlay">
    <template #content>
      <div ref="panel" class="cw-monitoring-panel" @focusout="leaveNavigation">
        <div class="cw-monitoring-title">
          <strong>{{ $t('collectorMonitoring.monitoring') }}</strong>
          <span v-if="navigationDisabled" class="cw-badge gray"><AIcon type="PauseCircleOutlined" />{{ navigationStateText }}</span>
          <WorkspaceStatus v-else-if="variant === 'navigation' && object.runtime" :object="object" />
          <template v-else-if="variant !== 'navigation'">
            <span v-if="objectStatus">{{ objectStatus.configuration }}</span>
            <WorkspaceStatus v-if="objectStatus ? objectStatus.runtime !== 'disabled' : object.runtime" :object="object" :runtime-state="objectStatus?.runtime" />
          </template>
        </div>
        <div class="cw-monitoring-meta"><span v-if="object.monitoring" :title="$t('collectorMonitoring.nodesHint')"><AIcon type="ClusterOutlined" /> {{ object.monitoring.nodeCount }} {{ $t('collectorMonitoring.nodes') }}</span><time>{{ sampledAt }}</time></div>
        <p v-if="variant !== 'navigation' && objectStatus?.hint" class="cw-monitoring-empty">{{ objectStatus.hint }}</p>
        <p v-if="!object.runtime?.available" class="cw-monitoring-empty">{{ $t(object.runtime ? 'collectorWorkspace.unavailable' : 'collectorMonitoring.waiting') }}</p>
        <template v-else>
          <div class="cw-monitoring-values">
            <div v-for="item in visibleMetrics" :key="item.key" :title="`${$t(item.hint)}${hasValue(item.value) ? `\n${item.value} ${item.unit}` : ''}`"><span><AIcon :type="item.icon" aria-hidden="true" />{{ $t(item.label) }}</span><strong v-if="hasValue(item.value)">{{ quantity(item).value }}<small v-if="quantity(item).unit">{{ quantity(item).unit }}</small></strong><a-tooltip v-else :title="$t('collectorMonitoring.empty.calculating')"><a-skeleton-input class="cw-metric-skeleton" active size="small" :aria-label="$t('collectorMonitoring.empty.calculating')" /></a-tooltip></div>
          </div>
          <RuntimePointSummary v-if="kind === 'collector'" :summary="object.monitoring?.pointSummary" compact />
          <RuntimeFailureNotice :object="object" attention-only />
        </template>
        <a-button type="link" block size="small" class="cw-monitoring-more" @click.stop="showDetails"><span>{{ $t('collectorMonitoring.allMetrics') }}</span><span><small v-if="metricCount">{{ metricCount }}</small><AIcon type="RightOutlined" /></span></a-button>
      </div>
    </template>
    <div v-if="variant === 'navigation'" class="cw-nav-runtime" :class="[tone, { 'cw-nav-disabled': navigationDisabled }]"
      @mousemove="resumePreview" @mouseleave="restoredFocus = false"
      @focusin="open = !confirming && !restoredFocus" @focusout="leaveNavigation" @keydown.esc.stop="open = false">
      <div ref="status" class="cw-nav-status" role="group" :tabindex="stateAction ? undefined : 0" :aria-label="navigationLabel" @click="activate">
        <a-skeleton-input v-if="!object.runtime && !stateAction && !navigationDisabled" active size="small" class="cw-metric-skeleton cw-nav-skeleton" :aria-label="$t('collectorWorkspace.loading')" />
        <template v-else>
          <span class="cw-nav-state-group" @click.stop="open = false">
            <span class="cw-nav-state-content">
              <template v-if="navigationDisabled">
                <span class="cw-nav-state cw-badge gray"><AIcon type="PauseCircleOutlined" aria-hidden="true" /></span>
                <span class="cw-nav-state-text">{{ navigationStateText }}</span>
              </template>
              <template v-else-if="indicators.length">
                <span v-for="item in indicators.slice(0,2)" :key="item.id" class="cw-nav-attention" :class="item.tone" role="img" :aria-label="indicatorLabel(item)">
                  <WorkspaceStatus v-if="item.id === 'state'" class="cw-nav-state" title="" :object="object" icon-only />
                  <AIcon v-else :type="item.icon" aria-hidden="true" />
                  <span v-if="item.count != null">{{ item.count }}</span>
                </span>
              </template>
              <template v-else>
                <WorkspaceStatus class="cw-nav-state" title="" :object="object" icon-only />
                <span v-if="!navigationMetrics.length" class="cw-nav-state-text">{{ stateText }}</span>
              </template>
            </span>
            <j-permission-button
              v-if="stateAction"
              type="text"
              size="small"
              hasPermission="data-collect:update"
              :aria-label="[stateAction.label, object.name, object.id, navigationDisabled ? navigationStateText : stateText].join(' · ')"
              :pop-confirm="stateAction.confirm"
              :pop-confirm-before="stateAction.before"
            />
          </span>
          <button v-if="navigationMetrics.length" ref="rates" class="cw-nav-rates" type="button"
            :aria-label="[$t('collectorMonitoring.allMetrics'), navigationLabel].join(' · ')" :aria-expanded="detailsOpen" @click.stop="showDetails">
            <span v-for="item in navigationMetrics" :key="item.key" class="cw-nav-metric"><AIcon :type="item.icon" aria-hidden="true" /><b>{{ quantity(item).value }}</b><small v-if="quantity(item).unit">{{ quantity(item).unit }}</small></span>
          </button>
        </template>
      </div>
    </div>
    <button v-else-if="variant === 'group'" class="cw-nav-runtime cw-nav-channel-runtime" :class="tone" :aria-label="`${object.name} · ${label}${indicators.length ? '' : ` · ${stateText}`}`" @click="activate" @keydown.esc="dismissPreview">
      <a-skeleton-avatar v-if="!object.runtime" active shape="circle" :size="6" :aria-label="$t('collectorWorkspace.loading')" />
      <WorkspaceStatus v-else class="cw-nav-state" :object="object" icon-only />
    </button>
    <component v-else :is="variant === 'values' ? 'span' : 'button'" class="cw-runtime-indicators" :class="{ 'cw-runtime-values': variant === 'values', 'cw-runtime-status': variant === 'status', 'cw-runtime-entry': pointListAction }" :aria-label="variant === 'values' ? undefined : (pointListAction || objectStatus) ? navigationLabel : label" :aria-expanded="variant === 'values' || pointListAction === 'select' ? undefined : open || detailsOpen" @click="activate" @mouseleave="!detailsOpen && (directPointEntry = undefined)" @keydown.esc="dismissPreview">
      <template v-if="variant === 'status' && objectStatus?.runtime === 'disabled'">
        <AIcon type="LineChartOutlined" />{{ $t('collectorObjectState.viewRuntime') }}
      </template>
      <WorkspaceStatus v-else-if="variant === 'status' && (objectStatus || !pointListAction || !indicators.length)" :object="object" :runtime-state="objectStatus?.runtime" :icon-only="kind === 'point' || !!pointListAction" />
      <span v-if="variant === 'status' && kind === 'channel' && navigationIndicators.some(item => item.id === 'disconnected')" class="warn">
        <AIcon type="DisconnectOutlined" />{{ $t('collectorMonitoring.disconnected') }}
      </span>
      <span v-if="variant !== 'status' && (kind === 'point' || kind === 'channel') && keyMetrics.length" class="cw-runtime-key-values">
        <span v-for="item in keyMetrics" :key="item.key" :title="`${$t(item.label)}\n${$t(item.hint)}${hasValue(item.value) ? `\n${item.value} ${item.unit}` : ''}`">
          <AIcon :type="item.icon" />
          <small v-if="kind === 'point'" class="cw-runtime-metric-label">{{ $t(item.label) }}</small>
          <template v-if="hasValue(item.value)">{{ quantity(item).value }}<small v-if="item.unit">{{ quantity(item).unit }}</small></template>
          <a-tooltip v-else :title="$t('collectorMonitoring.empty.calculating')">
            <a-skeleton-input class="cw-metric-skeleton" active size="small" :aria-label="$t('collectorMonitoring.empty.calculating')" />
          </a-tooltip>
        </span>
      </span>
      <span v-for="item in (variant === 'status' && (!pointListAction || objectStatus)) || variant === 'values' ? [] : indicators" :key="item.id" :class="item.tone" role="img" :aria-label="indicatorLabel(item)"><WorkspaceStatus v-if="item.id === 'state'" :object="object" :runtime-state="objectStatus?.runtime" icon-only /><AIcon v-else :type="item.icon" aria-hidden="true" /><small v-if="item.count != null">{{ item.count }}</small></span>
      <AIcon v-if="variant !== 'values' && variant !== 'status'" type="LineChartOutlined" />
    </component>
  </a-popover>
  <RuntimeMetricDetails v-if="detailsOpen" :open="detailsOpen" :object="object" :kind="kind" :status="objectStatus" :nodes="metricNodes" :loading="metadata.loading.value" :metadata-error="metadata.error.value" @close="closeDetails" @diagnostic-visibility="setDiagnosticVisible"><template v-if="$slots.diagnostic" #diagnostic><slot name="diagnostic" /></template></RuntimeMetricDetails>
</template>
<script setup lang="ts">
import { computed, defineAsyncComponent, inject, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import dayjs from 'dayjs'
import type { CollectorObject, EntityKind, MetricSnapshot } from '../../../../types/workspace'
import { objectStateText, objectTone, stateTone, stateValue } from '../../../../types/workspace'
import { workspaceObjectRuntimeKey } from '../../../../utils/workspaceObjectStatus'
import { workspaceObjectStateKey, workspaceStateConfirmingKey, type WorkspaceStateAction } from '../../hook/useObjectState'
import { runtimeIndicators, runtimePrimaryMetrics, showRuntimeMetric } from '../../../../utils/runtimeMonitoring'
import { formatMetricQuantity, runtimeMetricRows } from '../../../../utils/runtimePresentation'
import { useRuntimeMetricMetadata } from '../../hook/useRuntimeMetricMetadata'
import WorkspaceStatus from './WorkspaceStatus.vue'
import RuntimePointSummary from './RuntimePointSummary.vue'
import RuntimeDataFlow from './RuntimeDataFlow.vue'
import RuntimeFailureNotice from './RuntimeFailureNotice.vue'
const RuntimeMetricDetails=defineAsyncComponent(()=>import('./RuntimeMetricDetails.vue'))

const props = defineProps<{
  object: CollectorObject
  kind: EntityKind
  variant?: 'summary' | 'navigation' | 'group' | 'status' | 'values'
  pointListAction?: 'select' | 'details'
  showConfiguration?: boolean
  parentDisabled?: boolean
  stateAction?: WorkspaceStateAction
}>()
const emit=defineEmits<{diagnosticVisibility:[visible:boolean]}>()
const {t,te,locale}=useI18n()
const open=ref(false),detailsOpen=ref(false)
const confirming = inject(workspaceStateConfirmingKey, ref(false))
watch(confirming, value => { if (value) open.value = false })
let diagnosticVisible=false
function setDiagnosticVisible(visible:boolean) {
  if(diagnosticVisible === visible)return
  diagnosticVisible=visible;emit('diagnosticVisibility',visible)
}
// 悬浮只读已有摘要；完整浏览打开后才解析全部指标和请求说明。
const metadata=useRuntimeMetricMetadata(()=>props.kind,detailsOpen,()=>props.object)
function dismissPreview(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  open.value = false
}
const status = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const rates = ref<HTMLButtonElement>()
const restoredFocus = ref(false)
const directPointEntry = ref<HTMLElement>()
function resumePreview() {
  if (!restoredFocus.value || detailsOpen.value || confirming.value) return
  restoredFocus.value = false
  open.value = true
}
function leaveNavigation(event: FocusEvent) {
  if (props.variant !== 'navigation') return
  restoredFocus.value = false
  const next = event.relatedTarget
  if (next instanceof Node && (status.value?.contains(next) || panel.value?.contains(next))) return
  open.value = false
}
async function closeDetails() {
  detailsOpen.value = false
  if (directPointEntry.value) {
    // Chrome updates :hover after the drawer mask has left the rendered frame.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!detailsOpen.value && !directPointEntry.value?.matches(':hover')) directPointEntry.value = undefined
    }))
    return
  }
  if (props.variant !== 'navigation') return
  restoredFocus.value = true
  await nextTick()
  const entry = rates.value ?? status.value?.querySelector('button') ?? status.value
  entry?.focus({ preventScroll: true })
}
function showDetails() {
  open.value = false
  detailsOpen.value = true
}
function activate(event:MouseEvent){
  open.value=false
  if(props.pointListAction === 'select' || props.variant === 'navigation' || props.variant === 'group')return
  event.stopPropagation()
  if (props.pointListAction === 'details') directPointEntry.value = event.currentTarget as HTMLElement
  if(props.variant !== 'values')showDetails()
}
watch(detailsOpen,visible=>{if(!visible)setDiagnosticVisible(false)})
onBeforeUnmount(()=>setDiagnosticVisible(false))
const describeState = inject(workspaceObjectStateKey, undefined)
const objectStatus = computed(() => props.kind === 'point' ? undefined : describeState?.(props.kind, props.object))
const configBlocked = computed(() => ['disabled', 'channelDisabled'].includes(objectStatus.value?.runtime || ''))
const summaryUnavailable = computed(() => configBlocked.value || [
  'pending', 'unavailable', 'unassigned', 'monitoringDisconnected', 'monitoringPaused', 'runtimeUnverified',
].includes(objectStatus.value?.runtime || ''))
const indicators=computed(()=>runtimeIndicators(props.object,props.kind))
const navigationDisabled=computed(()=>props.variant === 'navigation' && (stateValue(props.object.state) === 'disabled' || props.parentDisabled || (props.object.runtime?.available && props.object.runtime.execution?.role === 'disabled')))
const navigationStateText=computed(()=>t(props.parentDisabled && stateValue(props.object.state) !== 'disabled' ? 'collectorWorkspace.channelDisabled' : 'collectorWorkspace.disabled'))
const navigationTone=computed(()=>navigationDisabled.value || !props.object.runtime ? 'gray' : indicators.value.some(item=>item.tone === 'bad') ? 'bad' : indicators.value.some(item=>item.tone === 'warn') ? 'warn' : objectTone(props.object))
const tone=computed(()=>props.variant === 'navigation' ? navigationTone.value : objectStatus.value ? stateTone(objectStatus.value.runtime) : objectTone(props.object))
const stateText = computed(() => {
  if (props.variant !== 'navigation' && objectStatus.value) {
    const key = workspaceObjectRuntimeKey(objectStatus.value.runtime)
    return te(key) ? t(key) : t('collectorWorkspace.unknown')
  }
  return objectStateText(props.object, state => {
    if (state === 'disabled') return t('collectorWorkspace.disabled')
    if (state === 'unavailable') return t('collectorWorkspace.unavailable')
    const key = `collectorRuntime.states.${state}`
    return te(key) ? t(key) : undefined
  }) || t('collectorWorkspace.unknown')
})
function indicatorLabel(item:{id:string;count?:number}) {
  return item.id === 'state' ? stateText.value : t(item.id === 'disconnected' ? 'collectorMonitoring.disconnected' : `collectorMonitoring.attention.${item.id}`,{count:item.count})
}
const label=computed(()=>[t('collectorMonitoring.monitoring'),...indicators.value.map(indicatorLabel)].join(' · '))
const sampledAt=computed(()=>props.object.monitoring?.timestamp ? dayjs(props.object.monitoring.timestamp).format('HH:mm:ss') : t('collectorMonitoring.empty.waiting'))
const numberFormat=computed(()=>new Intl.NumberFormat(locale.value,{maximumFractionDigits:2}))
const number=(value?:number)=>value != null ? numberFormat.value.format(value) : '—'
const hasValue=(value?:number)=>Boolean(props.object.runtime?.available && value != null)
const quantity=(item:{value?:number;unit:string})=>{
  const scaled=formatMetricQuantity(item.value || 0,item.unit === 'B/s' ? 'bytes' : item.unit === 'ms' ? 'milliseconds' : '',value=>number(value))
  return scaled ? {...scaled,unit:scaled.unit+(item.unit === 'B/s' ? '/s' : '')} : {value:number(item.value),unit:item.unit}
}
const metrics=computed(()=>{
  const monitoring=props.object.monitoring
  if(props.kind === 'channel')return [
    {key:'received',icon:'DownloadOutlined',label:'collectorMonitoring.receivedTraffic',hint:'collectorMonitoring.trafficHint',value:monitoring?.readRate,unit:'B/s',ids:['transport.readBytes']},
    {key:'sent',icon:'UploadOutlined',label:'collectorMonitoring.sentTraffic',hint:'collectorMonitoring.trafficHint',value:monitoring?.writeRate,unit:'B/s',ids:['transport.writtenBytes']},
    {key:'pending',icon:'BarsOutlined',label:'collectorMonitoring.pendingRequests',hint:'collectorMonitoring.pendingRequestsHint',value:monitoring?.pending,unit:'',ids:['transport.pendingMessages']},
  ]
  const values=[
    ...runtimePrimaryMetrics(props.object,props.kind),
    {key:'duration',icon:'ClockCircleOutlined',label:'collectorMonitoring.duration',hint:props.kind === 'point' ? 'collectorMonitoring.pointDurationHint' : 'collectorMonitoring.durationHint',value:monitoring?.durationNanos != null ? monitoring.durationNanos / 1e6 : undefined,unit:'ms',ids:[props.kind === 'point' ? 'lastCollectionTimeNanos' : 'lastTaskTimeNanos']},
  ]
  if(!values.some(item=>item.ids.includes('receivedSamples')))values.splice(2,0,{key:'received',icon:'DownloadOutlined',label:'collectorMonitoring.data',hint:'collectorMonitoring.sampleRateHint',value:monitoring?.sampleRate,unit:'/s',ids:['receivedSamples']})
  if(props.kind === 'collector')values.push({key:'pending',icon:'BarsOutlined',label:'collectorMonitoring.pending',hint:'collectorMonitoring.pendingHint',value:monitoring?.pending,unit:'',ids:['pending']})
  return values
})
const visibleMetrics=computed(()=>metrics.value.filter(item=>showRuntimeMetric(props.object,item.value,item.ids)))
const keyMetrics=computed(()=>metrics.value.slice(0,2).filter(item=>showRuntimeMetric(props.object,item.value,item.ids)))
const healthy = computed(() => ['running', 'recovered'].includes(objectStatus.value?.runtime || ''))
const navigationIndicators = computed(() => configBlocked.value || !props.object.runtime?.available
  || ['pending', 'monitoringPaused', 'monitoringDisconnected'].includes(objectStatus.value?.runtime || '')
  ? [] : indicators.value.filter(item => item.id !== 'state').slice(0, 2))
const navigationMetrics = computed(() => {
  if (props.variant === 'navigation' ? navigationDisabled.value : !healthy.value) return []
  return keyMetrics.value.filter(item => hasValue(item.value))
})
const navigationLabel = computed(() => {
  const attention = props.variant === 'navigation' ? indicators.value : navigationIndicators.value
  return [
    props.object.name, navigationDisabled.value ? navigationStateText.value : stateText.value,
    t('collectorMonitoring.monitoring'), ...(navigationDisabled.value ? [] : attention.map(indicatorLabel)),
    ...navigationMetrics.value.map(item => `${t(item.label)} ${quantity(item).value}${quantity(item).unit}`),
  ].join(' · ')
})
const metricNodes=computed(()=>{
  if(!detailsOpen.value)return []
  const values=props.object.monitoring?.nodes || (props.object.runtime ? [props.object.runtime] : [])
  return values.map(node=>({...node,rows:runtimeMetricRows(node,metadata.nodeDefinitions.value[node.serverId] || metadata.definitions.value,value=>value > 0 ? dayjs(value).format('HH:mm:ss') : '—',t)}))
})
const metricCount=computed(()=>{
  if(!open.value)return 0
  const count=(metrics:MetricSnapshot|undefined):number=>Object.keys(metrics?.values || {}).length+Object.values(metrics?.observations || {}).reduce((total,view)=>total+count(view),0)
  return Math.max(0,...(props.object.monitoring?.nodes || (props.object.runtime ? [props.object.runtime] : [])).map(node=>count(node.metrics)))
})
</script>
