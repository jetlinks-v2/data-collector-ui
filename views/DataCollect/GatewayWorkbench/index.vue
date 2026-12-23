<template>
  <section class="collector-gateway-workbench" :class="{ 'overview-mode': overviewOpen }">
    <PointOverview
      v-if="overviewOpen"
      :points="allPoints"
      :point-trial="pointTrial"
      :collectors="collectors"
      :channels="channels"
      :favorites="favorites"
      :loading="loading"
      :running-history="runningHistory"
      :rate-stats="rateStats"
      :standalone="props.standalone"
      @back="closePointOverview"
      @toggle-favorite="toggleFavorite"
      @read="readPointValue"
      @write="openWrite"
      @history="openHistory"
    />
    <template v-else>
      <header class="page-head">
        <div><h1>{{ $t('collectorGatewayWorkbench.title') }}</h1><p>{{ $t('collectorGatewayWorkbench.subtitle') }}</p></div>
        <div class="update"><span class="gateway-status" :class="gatewayOnline ? 'is-online' : 'is-offline'"><i />{{ gatewayOnline ? $t('collectorGatewayWorkbench.gatewayOnline') : $t('collectorGatewayWorkbench.gatewayOffline') }}</span><span class="stamp">{{ $t('collectorGatewayWorkbench.updatedAt') }} {{ updatedAtText }}</span><a-button type="text" :loading="loading" @click="reload"><template #icon><AIcon type="ReloadOutlined" /></template>{{ $t('collectorGatewayWorkbench.refresh') }}</a-button></div>
      </header>
      <div class="home-grid">
        <section class="surface gateway-card">
          <div class="gateway-identity"><div class="gateway-illustration"><img :src="collectorGatewayImage" alt="" /></div><div class="gateway-name-row"><h2>{{ device.name || $t('collectorGatewayWorkbench.gateway') }}</h2><span class="state"><i />{{ gatewayOnline ? $t('collectorGatewayWorkbench.gatewayOnline') : $t('collectorGatewayWorkbench.gatewayOffline') }}</span></div><div class="serial">SN <span>{{ device.sn || '—' }}</span></div><dl class="facts"><div><dt>{{ $t('collectorGatewayWorkbench.gatewayModel') }}</dt><dd>{{ device.model || '—' }}</dd></div><div><dt>{{ $t('collectorGatewayWorkbench.firmwareVersion') }}</dt><dd>{{ device.firmwareVersion || '—' }}</dd></div><div><dt>{{ $t('collectorGatewayWorkbench.uptime') }}</dt><dd>{{ device.uptime || '—' }}</dd></div></dl></div>
          <div class="metrics"><button class="metric" type="button" @click="openCollectorWorkspace"><span class="metric-head"><AIcon type="ApartmentOutlined" />{{ $t('collectorGatewayWorkbench.channels') }}</span><strong>{{ channels.length }}</strong><small>{{ $t('collectorGatewayWorkbench.channelUnit') }}</small><em :class="{ bad: failedChannels > 0 }">{{ failedChannels ? $t('collectorGatewayWorkbench.attentionCount', { count: failedChannels }) : $t('collectorGatewayWorkbench.allHealthy') }}</em></button><button class="metric" type="button" @click="openCollectorWorkspace"><span class="metric-head"><AIcon type="DatabaseOutlined" />{{ $t('collectorGatewayWorkbench.collectors') }} <AIcon type="RightOutlined" /></span><strong>{{ collectors.length }}</strong><small>{{ $t('collectorGatewayWorkbench.collectorUnit') }}</small><em :class="{ bad: failedCollectors > 0 }">{{ failedCollectors ? $t('collectorGatewayWorkbench.attentionCount', { count: failedCollectors }) : $t('collectorGatewayWorkbench.allHealthy') }}</em></button><button class="metric" type="button" @click="openPointOverview"><span class="metric-head"><AIcon type="AimOutlined" />{{ $t('collectorGatewayWorkbench.totalPointsLabel') }} <span class="overview-link">{{ $t('collectorGatewayWorkbench.pointOverview') }} <AIcon type="RightOutlined" /></span></span><strong>{{ allPoints.length }}</strong><small>{{ $t('collectorGatewayWorkbench.pointUnit') }}</small><em :class="{ bad: failedPoints > 0 }">{{ failedPoints ? $t('collectorGatewayWorkbench.attentionCount', { count: failedPoints }) : $t('collectorGatewayWorkbench.allHealthy') }}</em></button></div>
        </section>
        <section class="surface resources-card"><div class="panel-head"><h2>{{ $t('collectorGatewayWorkbench.systemResources') }}</h2><span>{{ $t('collectorGatewayWorkbench.resourceUsage') }}</span></div><div class="resource-list"><div v-for="item in resourceItems" :key="item.key" class="resource-item"><div><span><AIcon :type="item.icon" />{{ $t(item.label) }}</span><strong>{{ item.usage == null ? '—' : `${item.usage.toFixed(1)}%` }}</strong></div><a-progress :percent="item.usage || 0" :show-info="false" size="small" /><small>{{ item.detail || $t('collectorGatewayWorkbench.resourceUnavailable') }}</small></div></div></section>
        <section class="surface volume-card"><div class="panel-head"><h2>{{ $t('collectorGatewayWorkbench.dataVolume') }}</h2><a-segmented :options="volumeRanges" size="small" /></div><div class="chart-info"><strong>{{ volumeTotal }}</strong><span>{{ $t('collectorGatewayWorkbench.recordUnit') }}</span><small>{{ $t('collectorGatewayWorkbench.averageRate') }} {{ averageVolume }} {{ $t('collectorGatewayWorkbench.recordUnit') }}</small></div><div class="volume-chart"><i v-for="(value, index) in volumeBars" :key="index" :style="{ height: `${value || 3}%` }" /></div><div class="volume-axis"><span>{{ $t('collectorGatewayWorkbench.hourAgo') }}</span><span>{{ $t('collectorGatewayWorkbench.now') }}</span></div></section>
        <section class="surface issues-card"><div class="panel-head"><h2>{{ failedPoints ? $t('collectorGatewayWorkbench.pointDistribution') : $t('collectorGatewayWorkbench.pointDistributionHealthy') }}</h2><a-button type="link" @click="openPointOverview">{{ $t('collectorGatewayWorkbench.openOverview') }} <AIcon type="RightOutlined" /></a-button></div><div class="issue-info">{{ failedPoints ? $t('collectorGatewayWorkbench.failedPointSummary', { count: failedPoints }) : $t('collectorGatewayWorkbench.allHealthy') }}</div><div class="distribution-grid"><button v-for="item in pointDistribution" :key="item.id" type="button" class="distribution-item" @click="openPointOverview"><span><AIcon type="ApartmentOutlined" /><strong>{{ item.name }}</strong></span><b :class="{ bad: item.attention }">{{ item.attention || item.total }}</b><small>/ {{ item.total }}</small><a-progress :percent="item.total ? Math.round((item.total - item.attention) / item.total * 100) : 0" :show-info="false" size="small" /></button><a-empty v-if="!pointDistribution.length" :description="$t('collectorGatewayWorkbench.emptyDistribution')" /></div></section>
      </div>
    </template>
    <a-modal :open="!!historyTarget" :title="historyTarget?.title" :footer="null" :width="552" centered destroy-on-close @cancel="closeHistory">
      <a-table class="point-history" :loading="historyLoading" :data-source="historyRows" :columns="historyColumns"
        :pagination="false" :scroll="{ x: 460, y: 'min(480px, 54vh)' }" size="small" row-key="id">
        <template #bodyCell="{ column, record }">
          <span v-if="column.dataIndex === 'reason'" class="history-reason" :class="{ outlier: record.reason === 'outlier' }">
            {{ historyReasons[record.reason] || record.reason || '—' }}
          </span>
        </template>
      </a-table>
      <CorePagination class="history-pagination" :current="historyPage" :page-size="historyPageSize"
        :total="historyTotal" :show-size-changer="false" :disabled="historyLoading" @change="loadHistoryPage" />
    </a-modal>
    <a-modal v-model:open="writeOpen" :title="$t('collectorGatewayWorkbench.writeTitle')" :confirm-loading="writeLoading" @ok="confirmWrite"><a-form layout="vertical"><a-form-item :label="$t('collectorGatewayWorkbench.writeValueLabel')"><a-input v-model:value="writeValue" autofocus /></a-form-item></a-form></a-modal>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { filter, map, zip, type Observable } from 'rxjs'
import { chunk } from 'lodash-es'
import dayjs from 'dayjs'
import { useI18n } from 'vue-i18n'
import { request, wsClient } from '@jetlinks-web/core'
import CorePagination from '@jetlinks-web-core/components/CorePagination'
import { useMenuStore } from '@jetlinks-web-core/store/menu'
import { onlyMessage } from '@jetlinks-web/utils'
import { listWorkspaceChannels, listWorkspaceCollectors, listWorkspacePoints, observeCollectionWorkspace } from '../../../api/data-collect/workspace'
import { queryPointHistory, writePoint } from '../../../api/data-collect/collector'
import { pointAddress, stateTone, stateValue, objectDisplayState, type CollectorObject, type CollectorMonitoringSnapshot, type CollectorObservation, type PointRow, type RuntimeSnapshot } from '../../../types/workspace'
import { formatPointData, formatPointValue } from '../../../utils/pointValue'
import type { PointValueData } from '../../../utils/pointValue'
import type { StoredPointData } from '../../../types/pointHistory'
import { applyObservedValues, observedPoints } from '../../../utils/workspaceObservation'
import { executingRuntimes, monitoredObjects } from '../../../utils/runtimeMonitoring'
import { loadPointFavorites, pointFavoritesScope, savePointFavorites } from '../../../utils/pointFavorites'
import collectorGatewayImage from '@device-manager-ui/assets/access/collector-gateway.png'
import { usePointTrial } from '../../data-collect/hook/usePointTrial'
import PointOverview from './PointOverview.vue'

type GatewayDevice = { id: string; name?: string; connectionStatus?: string; status?: string; model?: string; sn?: string; firmwareVersion?: string; uptime?: string }
type SystemSnapshot = { cpu?: { systemUsage?: number }; memory?: { systemUsage?: number; systemTotal?: number; jvmHeapUsage?: number; jvmHeapTotal?: number }; disk?: { usage?: number; total?: number } }
const props = defineProps<{ device: GatewayDevice; view?: 'workbench' | 'overview'; standalone?: boolean }>()
const { t: $t } = useI18n()
const menu = useMenuStore()
const loading = ref(false)
let active = true
let revision = 0
const collectors = ref<CollectorObject[]>([])
const channels = ref<CollectorObject[]>([])
const points = ref<PointRow[]>([])
const allPoints = ref<PointRow[]>([])
const pointsById = computed(() => new Map(allPoints.value.map(point => [point.id, point])))
const pointTrial = usePointTrial(samples => applyObservedValues(pointsById.value, samples))
const selectedCollectorId = ref('')
const collectorQuery = ref('')
const collectorState = ref('all')
const pointQuery = ref('')
const collectorView = ref<'list' | 'cards'>('list')
const pointSearchRef = shallowRef<{ focus?: () => void }>()
const runningHistory = ref<Array<number | undefined>>([])
const histories = ref<Record<string, PointValueData[]>>({})
const volumeSamples = ref<number[]>(Array.from({ length: 12 }, () => 0))
const favorites = ref<Set<string>>(new Set())
const overviewOpen = ref(props.view === 'overview')
const updatedAt = ref(Date.now())
const volumeRanges = [{ label: $t('collectorGatewayWorkbench.hourRange'), value: 'hour' }, { label: $t('collectorGatewayWorkbench.todayRange'), value: 'today' }, { label: $t('collectorGatewayWorkbench.weekRange'), value: 'week' }]
let observation: { unsubscribe: () => void } | undefined
let monitoringObservation: { unsubscribe: () => void } | undefined
let monitoringPrevious: { timestamp: number; snapshots: RuntimeSnapshot[] } | undefined
let monitoringPreviousChannels: { timestamp: number; snapshots: RuntimeSnapshot[] } | undefined
let favoriteScope = ''
const resourceLoading = ref(false)
const resources = ref<SystemSnapshot>()
let resourceObservation: { unsubscribe: () => void } | undefined
const historyTarget = shallowRef<{ collectorId: string; pointId: string; title: string; until: number }>()
const historyPageSize = 12
const historyPage = ref(1)
const historyTotal = ref(0)
const historyLoading = ref(false)
const historyRows = shallowRef<Array<{ id: string; time: string; value: string; reason?: string }>>([])
let historyRequest: AbortController | undefined
const writeOpen = ref(false)
const writeLoading = ref(false)
const writeValue = ref('')
const writeTarget = shallowRef<PointRow>()

const gatewayOnline = computed(() => props.device.connectionStatus === 'online' || props.device.status === 'online')
const selectedCollector = computed(() => collectors.value.find(item => item.id === selectedCollectorId.value))
const collectorViewOptions = computed(() => [{ label: $t('collectorGatewayWorkbench.cards'), value: 'cards' }, { label: $t('collectorGatewayWorkbench.list'), value: 'list' }])
const collectorStateOptions = computed(() => [{ label: $t('collectorGatewayWorkbench.allState'), value: 'all' }, { label: $t('collectorGatewayWorkbench.running'), value: 'running' }, { label: $t('collectorGatewayWorkbench.attention'), value: 'attention' }])
const filteredCollectors = computed(() => collectors.value.filter(item => {
  const keyword = collectorQuery.value.trim().toLowerCase()
  const matched = !keyword || [item.name, item.channelName, channelName(item.channelId)].filter(Boolean).join(' ').toLowerCase().includes(keyword)
  const state = stateValue(objectDisplayState(item))
  return matched && (collectorState.value === 'all' || collectorState.value === state || collectorState.value === 'attention' && ['failed', 'collectionError', 'unavailable', 'recentError'].includes(state))
}))
const filteredPoints = computed(() => points.value.filter(point => {
  const keyword = pointQuery.value.trim().toLowerCase()
  return !keyword || [point.name, point.pointKey, pointAddress(point), selectedCollector.value?.name].filter(Boolean).join(' ').toLowerCase().includes(keyword)
}))
const failedCollectors = computed(() => collectors.value.filter(item => ['failed', 'collectionError', 'unavailable', 'recentError'].includes(stateValue(objectDisplayState(item)))).length)
const failedChannels = computed(() => channels.value.filter(item => ['failed', 'collectionError', 'unavailable', 'recentError'].includes(stateValue(objectDisplayState(item)))).length)
const failedPoints = computed(() => allPoints.value.filter(point => pointStateTone(point) !== 'ok').length)
const rateStats = computed(() => {
  const sum = (key: 'sampleRate' | 'filteredRate' | 'outputRate') => {
    const values = collectors.value.map(item => item.monitoring?.[key]).filter((value): value is number => value != null)
    return values.length ? values.reduce((total, value) => total + value, 0) : undefined
  }
  return { received: sum('sampleRate'), filtered: sum('filteredRate'), output: sum('outputRate') }
})
const pointDistribution = computed(() => {
  const rows = new Map<string, { id: string; name: string; total: number; attention: number }>()
  for (const point of allPoints.value) {
    const id = point.channelId || 'unknown'
    const row = rows.get(id) || { id, name: channelName(point.channelId) || $t('collectorGatewayWorkbench.unknownChannel'), total: 0, attention: 0 }
    row.total += 1
    if (pointStateTone(point) !== 'ok') row.attention += 1
    rows.set(id, row)
  }
  return [...rows.values()].sort((left, right) => right.attention - left.attention || right.total - left.total).slice(0, 10)
})
const resourceItems = computed(() => {
  const snapshot = resources.value
  const formatDetail = (usage?: number, total?: number) => usage == null || total == null ? '' : `${(total / 1024).toFixed(1)} GB`
  return [
    { key: 'cpu', icon: 'DashboardOutlined', label: 'collectorGatewayWorkbench.cpuUsage', usage: resources.value?.cpu?.systemUsage, detail: '' },
    { key: 'memory', icon: 'DatabaseOutlined', label: 'collectorGatewayWorkbench.memoryUsage', usage: snapshot?.memory?.systemUsage, detail: formatDetail(snapshot?.memory?.systemUsage, snapshot?.memory?.systemTotal) },
    { key: 'jvm', icon: 'DeploymentUnitOutlined', label: 'collectorGatewayWorkbench.jvmUsage', usage: snapshot?.memory?.jvmHeapUsage, detail: formatDetail(snapshot?.memory?.jvmHeapUsage, snapshot?.memory?.jvmHeapTotal) },
    { key: 'disk', icon: 'HddOutlined', label: 'collectorGatewayWorkbench.diskUsage', usage: snapshot?.disk?.usage, detail: formatDetail(snapshot?.disk?.usage, snapshot?.disk?.total) },
  ]
})
const volumeBars = computed(() => {
  const maximum = Math.max(...volumeSamples.value, 1)
  return volumeSamples.value.map(value => value ? Math.max(12, Math.round(value / maximum * 100)) : 0)
})
const volumeTotal = computed(() => volumeSamples.value.reduce((total, value) => total + value, 0).toLocaleString())
const averageVolume = computed(() => volumeSamples.value.length ? Math.round(volumeSamples.value.reduce((total, value) => total + value, 0) / volumeSamples.value.length).toLocaleString() : '0')
const updatedAtText = computed(() => new Date(updatedAt.value).toLocaleTimeString())
const historyColumns = computed(() => [
  { title: $t('collectorHistory.time'), dataIndex: 'time', width: 204 },
  { title: $t('collectorHistory.value'), dataIndex: 'value', ellipsis: true },
  { title: $t('collectorHistory.reason'), dataIndex: 'reason', width: 132 },
])
const historyReasons = computed<Record<string, string>>(() => ({
  normal: $t('collectorHistory.normal'),
  outlier: $t('PointHistoryData.Table.400159-0'),
  deadband: $t('PointHistoryData.Table.400159-1'),
}))

function channelName(id?: string) { return channels.value.find(item => item.id === id)?.name }
function stateText(item: CollectorObject) { const state = stateValue(objectDisplayState(item)); return state === 'running' ? $t('collectorGatewayWorkbench.running') : state === 'disabled' ? $t('collectorGatewayWorkbench.disabled') : state === 'pending' ? $t('collectorGatewayWorkbench.pending') : $t('collectorGatewayWorkbench.attention') }
function stateClass(item: CollectorObject) { return stateTone(objectDisplayState(item)) }
function pointSample(point: PointRow) { return point.latest }
function pointValue(point: PointRow) { return formatPointData(pointSample(point), '—').replace(/\([^)]*\)$/, '') }
function pointTime(point: PointRow) { const time = pointSample(point)?.timestamp; return time ? new Date(time).toLocaleTimeString() : '—' }
function pointStateTone(point: PointRow) { return point.runtime?.available === false || point.runtime?.currentFailure ? 'bad' : pointSample(point) ? 'ok' : 'warn' }
function pointStateText(point: PointRow) { return pointStateTone(point) === 'bad' ? $t('collectorGatewayWorkbench.attention') : pointSample(point) ? $t('collectorGatewayWorkbench.collecting') : $t('collectorGatewayWorkbench.waiting') }
function canWrite(point: PointRow) { return (point.accessModes || []).some(mode => stateValue(mode) === 'write') }
function trend(point: PointRow) { const values = (histories.value[point.id] || []).map(item => Number('parsedData' in item ? item.parsedData : item.parseData)).filter(Number.isFinite); if (values.length < 2) return '0,20 100,20'; const min = Math.min(...values); const max = Math.max(...values); return values.map((value, index) => `${(index * 100 / (values.length - 1)).toFixed(1)},${(max === min ? 15 : 27 - (value - min) / (max - min) * 22).toFixed(1)}`).join(' ') }

function applyObservation(rows: PointRow[], index: Map<string, PointRow>, frame: CollectorObservation) {
  if (frame.data) {
    applyObservedValues(index, frame.data)
    if (!props.standalone) {
      volumeSamples.value = [...volumeSamples.value.slice(1), frame.data.length]
      for (const item of frame.data) {
        if (item.pointId) histories.value[item.pointId] = [...(histories.value[item.pointId] || []), item].slice(-12)
      }
    }
    return
  }
  // 首轮快照携带上次成功采样。后续数据增量在原行上更新，保留关注和选中状态。
  for (const point of observedPoints(rows, frame)) {
    const row = index.get(point.id)!
    row.runtime = point.runtime
    row.monitoring = point.monitoring
    row.latest = point.latest
  }
}

function stopPointObservations() {
  pointTrial.reset()
  observation?.unsubscribe()
  observation = undefined
}

function startPointObservations(target: PointRow[]) {
  stopPointObservations()
  const groups = new Map<string, PointRow[]>()
  for (const point of target) {
    if (!point.collectorId || point.id.startsWith('_new:')) continue
    const group = groups.get(point.collectorId) || []
    group.push(point)
    groups.set(point.collectorId, group)
  }
  // 每批最多 200 个点位。所有批次共用平台 WebSocket，避免长期占用历史和页面加载所需的 HTTP 连接。
  const metrics = ['scheduledHere', 'scheduledSamples', 'expectedIntervalMillis', 'scheduledAgeNanos']
  const subscriptions = [...groups].flatMap(([collectorId, group]) => chunk(group, 200).map(rows => {
    const index = new Map(rows.map(point => [point.id, point]))
    return observeCollectionWorkspace({
      monitoring: [],
      observation: {
        id: collectorId, pointIds: [...index.keys()], interval: 2000,
        pointMetrics: metrics, metrics: [], channelMetrics: [],
        includeRawData: true, includeData: true, includeObjects: false,
      },
    }).subscribe({
      next: ({ observation }) => {
        if (observation) applyObservation(rows, index, observation)
      },
      error: () => {
        for (const point of rows) point.runtime = { id: point.id, serverId: '', available: false }
        onlyMessage($t('collectorGatewayWorkbench.loadFailed'), 'error')
      },
    })
  }))
  if (subscriptions.length) observation = { unsubscribe: () => subscriptions.forEach(item => item.unsubscribe()) }
}

function stopMonitoring() {
  monitoringObservation?.unsubscribe()
  monitoringObservation = undefined
  runningHistory.value = []
  monitoringPrevious = undefined
  monitoringPreviousChannels = undefined
}

function stopResources() {
  resourceObservation?.unsubscribe()
  resourceObservation = undefined
  resources.value = undefined
  resourceLoading.value = false
}

async function startResources(currentRevision: number) {
  stopResources()
  resourceLoading.value = true
  try {
    const response = await request.get<{ id?: string }[]>('/dashboard/cluster/nodes', {}, { hiddenError: true })
    if (revision !== currentRevision) return
    const nodeId = response.result?.[0]?.id
    if (!nodeId) { resourceLoading.value = false; return }
    resourceObservation = wsClient.getWebSocket(`collector-workbench-system-${nodeId}`, '/dashboard/systemMonitor/stats/info/realTime', { type: 'all', serverNodeId: nodeId, interval: '1s', agg: 'avg' }).subscribe({
      next: (message: { payload?: { value?: SystemSnapshot } }) => { resources.value = message.payload?.value; resourceLoading.value = false },
      error: () => { resourceLoading.value = false },
    })
  } catch {
    resourceLoading.value = false
  }
}

function startMonitoring() {
  stopMonitoring()
  if (!collectors.value.length) return
  const ids = collectors.value.map(item => item.id)
  const channelIds = props.standalone ? [] : channels.value.map(item => item.id)
  const batches: Observable<CollectorMonitoringSnapshot>[] = []
  for (let offset = 0; offset < Math.max(ids.length, channelIds.length); offset += 100) {
    batches.push(observeCollectionWorkspace({
      monitoring: [{
        ids: ids.slice(offset, offset + 100), channelIds: channelIds.slice(offset, offset + 100),
        interval: 2000, metrics: null,
      }],
    }).pipe(map(frame => frame.monitoring), filter(Boolean)))
  }
  // 每批各取一帧形成同一轮，避免同一采集器重复计入并发和速率。
  monitoringObservation = zip(batches).subscribe({
    next: frames => {
      const timestamp = Math.max(...frames.map(frame => frame.timestamp))
      const round = { timestamp, snapshots: frames.flatMap(frame => frame.collectors) }
      const updated = monitoredObjects(collectors.value, round, monitoringPrevious || undefined)
      collectors.value = updated
      // running 只统计执行中的周期任务。按活跃实例汇总，缺失指标的轮次保留空位。
      const running = updated.flatMap(item => executingRuntimes(item.monitoring?.nodes || []))
        .map(node => node.metrics?.values.running)
      const total = running.length && running.every(metric => metric?.available && metric.value != null)
        ? running.reduce((sum, metric) => sum + Number(metric!.value), 0)
        : undefined
      runningHistory.value = [...runningHistory.value.slice(-11), total]
      monitoringPrevious = round
      if (channelIds.length) {
        const channelRound = { timestamp, snapshots: frames.flatMap(frame => frame.channels || []) }
        channels.value = monitoredObjects(channels.value, channelRound, monitoringPreviousChannels, 'channel')
        monitoringPreviousChannels = channelRound
      }
    },
    error: () => {
      runningHistory.value = []
      collectors.value = collectors.value.map(item => ({ ...item, monitoring: undefined }))
      onlyMessage($t('collectorGatewayWorkbench.loadFailed'), 'error')
    },
  })
}

function openPointOverview() {
  overviewOpen.value = true
  startPointObservations(allPoints.value)
}

function closePointOverview() {
  overviewOpen.value = false
  startPointObservations(points.value)
}

function toggleFavorite(id: string) {
  const next = new Set(favorites.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  favorites.value = next
  if (favoriteScope) savePointFavorites(favoriteScope, next)
}

async function reload() {
  if (!active) return
  const currentRevision = ++revision
  loading.value = true
  updatedAt.value = Date.now()
  stopPointObservations()
  stopMonitoring()
  stopResources()
  try {
    const [collectorResponse, channelResponse, pointResponse] = await Promise.all([
      listWorkspaceCollectors({ paging: false }),
      listWorkspaceChannels({ paging: false }),
      listWorkspacePoints({ paging: false }),
    ])
    if (revision !== currentRevision) return
    collectors.value = collectorResponse.result || []
    channels.value = channelResponse.result || []
    allPoints.value = pointResponse.result || []
    collectors.value = collectors.value.map(item => ({ ...item, pointNumber: allPoints.value.filter(point => point.collectorId === item.id).length }))
    favoriteScope = pointFavoritesScope(props.device.id)
    favorites.value = loadPointFavorites(favoriteScope)
    const current = selectedCollectorId.value && collectors.value.some(item => item.id === selectedCollectorId.value) ? selectedCollectorId.value : collectors.value[0]?.id
    if (current) selectCollector(current)
    else { points.value = []; selectedCollectorId.value = '' }
    startMonitoring()
    if (!props.standalone) void startResources(currentRevision)
  } catch (error) {
    if (revision === currentRevision) onlyMessage(error instanceof Error ? error.message : $t('collectorGatewayWorkbench.loadFailed'), 'error')
  } finally {
    if (revision === currentRevision) loading.value = false
  }
}
function selectCollector(id: string) {
  selectedCollectorId.value = id
  volumeSamples.value = Array.from({ length: 12 }, () => 0)
  points.value = allPoints.value.filter(point => point.collectorId === id)
  startPointObservations(overviewOpen.value ? allPoints.value : points.value)
}
async function readPointValue(point: PointRow) {
  const trial = await pointTrial.readPoint(point.collectorId || selectedCollectorId.value, point.id)
  if (!trial || trial.cancelled) return
  if (trial.error) onlyMessage(trial.error, 'error')
  else if (!trial.completed) onlyMessage($t('collectorTrial.single.partial'), 'warning')
  else onlyMessage($t('collectorGatewayWorkbench.readSuccess'), 'success')
}
function openWrite(point: PointRow) { writeTarget.value = point; writeValue.value = pointValue(point); writeOpen.value = true }
async function confirmWrite() {
  if (!writeTarget.value) return
  writeLoading.value = true
  try { await writePoint(writeTarget.value.collectorId || selectedCollectorId.value, [{ pointId: writeTarget.value.id, value: writeValue.value }]); writeOpen.value = false; await readPointValue(writeTarget.value); onlyMessage($t('collectorGatewayWorkbench.writeSuccess'), 'success') } catch (error) { onlyMessage(error instanceof Error ? error.message : $t('collectorGatewayWorkbench.writeFailed'), 'error') } finally { writeLoading.value = false }
}
function closeHistory() {
  historyRequest?.abort()
  historyRequest = undefined
  historyTarget.value = undefined
  historyLoading.value = false
}
function openHistory(point: PointRow) {
  // 固定本次查看的截止时间，避免连续采集时新样本挤动后续页。
  historyTarget.value = {
    collectorId: point.collectorId || selectedCollectorId.value, pointId: point.id,
    title: `${point.name} · ${$t('collectorGatewayWorkbench.history')}`, until: Date.now(),
  }
  historyRows.value = []
  historyPage.value = 1
  historyTotal.value = 0
  void loadHistoryPage(1)
}
async function loadHistoryPage(page: number) {
  const target = historyTarget.value
  if (!target) return
  historyRequest?.abort()
  const controller = new AbortController()
  historyRequest = controller
  historyLoading.value = true
  try {
    const response = await queryPointHistory(target.collectorId, {
      pageIndex: page - 1, pageSize: historyPageSize,
      sorts: [{ name: 'timestamp', order: 'desc' }, { name: 'id', order: 'desc' }],
      terms: [{ column: 'pointId', value: target.pointId }, { column: 'timestamp', termType: 'lte', value: target.until }],
    }, controller.signal)
    if (controller.signal.aborted) return
    if (!response.success || !Array.isArray(response.result?.data)) {
      throw new Error(response.message || $t('collectorGatewayWorkbench.historyFailed'))
    }
    historyRows.value = response.result.data.map((item: StoredPointData, index: number) => ({
      id: item.id || String(index),
      time: dayjs(Number(item.timestamp)).format('YYYY-MM-DD HH:mm:ss.SSS'),
      value: formatPointValue(item.value, '—'),
      reason: item.reason,
    }))
    historyPage.value = page
    historyTotal.value = Number(response.result.total)
  } catch (error) {
    if (controller.signal.aborted) return
    onlyMessage(error instanceof Error ? error.message : $t('collectorGatewayWorkbench.historyFailed'), 'error')
  } finally {
    if (historyRequest === controller) {
      historyRequest = undefined
      historyLoading.value = false
    }
  }
}
function focusPointSearch() { scrollTo('point-panel'); nextTick(() => pointSearchRef.value?.focus?.()) }
function scrollTo(id: string) { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
function openCollectorWorkspace() { menu.jumpPage('data-collect') }

reload()
watch(() => props.device.id, () => reload())
function suspend() {
  active = false
  revision++
  closeHistory()
  stopPointObservations()
  stopMonitoring()
  stopResources()
}
onDeactivated(suspend)
onScopeDispose(suspend)
onActivated(() => {
  if (active) return
  active = true
  void reload()
})
</script>

<style scoped lang="less">
.point-history { font-variant-numeric: tabular-nums; }
.point-history :deep(.ant-table) { font-size: 13px; }
.history-reason { font-size: 12px; color: var(--text-color-secondary); }
.history-reason.outlier { color: var(--jet-theme-warning); }
.history-pagination { margin-top: 16px; }
.collector-gateway-workbench { min-height: 100%; padding: clamp(18px, 2.4vw, 32px) clamp(16px, 3vw, 48px) 36px; color: var(--text-color, #172640); background: var(--page-background, #f5f7fa); font-variant-numeric: tabular-nums; }
.collector-gateway-workbench.overview-mode { padding: 0; background: transparent; }
.page-head, .panel-head, .update, .gateway-name-row, .serial, .metric-head, .volume-axis, .chart-info, .issue-info { display: flex; align-items: center; }
.page-head, .panel-head { justify-content: space-between; gap: 16px; }.page-head { max-width: 1720px; margin: 0 auto 20px; }.page-head h1 { margin: 0; font-size: 26px; line-height: 34px; font-weight: 650; }.page-head p { margin-top: 4px; color: var(--text-color-secondary, #667890); font-size: 13px; }.update { gap: 14px; color: var(--text-color-secondary, #667890); font-size: 12px; }.stamp { white-space: nowrap; }.gateway-status { display: inline-flex; align-items: center; gap: 6px; color: #16855e; }.gateway-status.is-offline { color: #c4513e; }.gateway-status i, .state i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; display: inline-block; }
.home-grid { display: grid; max-width: 1720px; margin: 0 auto; grid-template-columns: minmax(0, 1.87fr) minmax(374px, 1fr); gap: 16px; }.surface { border: 1px solid #e3e9f1; border-radius: 14px; background: #fff; box-shadow: 0 5px 18px rgba(22, 48, 82, .04); }.gateway-card { grid-column: 1; overflow: hidden; }.gateway-identity { padding: 23px 26px 20px; min-height: 194px; background: linear-gradient(125deg, #f8fbff, #edf5ff); }.gateway-illustration { float: right; width: 210px; height: 100px; display: grid; place-items: center; opacity: .9; }.gateway-illustration img { max-width: 180px; max-height: 94px; object-fit: contain; }.gateway-name-row { gap: 12px; }.gateway-name-row h2 { margin: 0; font-size: 22px; line-height: 30px; }.state { display: inline-flex; align-items: center; gap: 6px; color: #16855e; font-size: 12px; }.serial { gap: 8px; margin-top: 8px; color: #75859b; font-size: 12px; }.serial span { color: #243b5b; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }.facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; margin: 22px 0 0; }.facts dt { color: #75859b; font-size: 12px; }.facts dd { margin: 5px 0 0; color: #253a59; font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid #e9eef5; }.metric { min-width: 0; padding: 18px 24px; border: 0; background: transparent; text-align: left; cursor: pointer; }.metric + .metric { border-left: 1px solid #e9eef5; }.metric:hover { background: #f8fbff; }.metric-head { gap: 7px; color: #647690; font-size: 13px; }.metric-head :deep(.anticon) { color: #3f7de4; }.metric-head > .overview-link { margin-left: auto; color: #1767d7; font-size: 12px; }.metric > strong { display: inline-block; margin-top: 9px; font-size: 30px; line-height: 34px; color: #173e78; }.metric > small { margin-left: 5px; color: #8290a4; }.metric > em { display: block; margin-top: 6px; color: #15936b; font-size: 12px; font-style: normal; }.metric > em.bad { color: #c6533d; }.resources-card { grid-column: 2; padding: 22px 24px; }.panel-head h2 { margin: 0; font-size: 17px; }.panel-head > span { color: #76869b; font-size: 12px; }.resource-list { display: grid; gap: 17px; margin-top: 22px; }.resource-item > div { display: flex; justify-content: space-between; align-items: center; gap: 10px; }.resource-item > div span { display: inline-flex; align-items: center; gap: 7px; color: #596f8d; font-size: 13px; }.resource-item strong { color: #253e63; font-size: 14px; }.resource-item small { color: #8a97a8; font-size: 11px; }.resource-item :deep(.ant-progress) { margin: 7px 0 2px; }.volume-card, .issues-card { min-height: 360px; padding: 22px 24px; }.volume-card { grid-column: 1; }.issues-card { grid-column: 2; }.chart-info { gap: 6px; margin: 22px 0 8px; }.chart-info strong { color: #1b4f9d; font-size: 28px; }.chart-info span { color: #7b8ba0; font-size: 12px; }.chart-info small { margin-left: auto; color: #7b8ba0; font-size: 12px; }.volume-chart { height: 220px; display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); align-items: end; gap: 9px; padding: 12px 4px 0; border-bottom: 1px solid #e7edf5; background: repeating-linear-gradient(to bottom, transparent 0, transparent 43px, #edf2f8 44px); }.volume-chart i { display: block; min-height: 4px; border-radius: 5px 5px 0 0; background: linear-gradient(#8cb9fa, #2e73df); }.volume-chart i:nth-last-child(-n+3) { background: linear-gradient(#5c9df5, #1764d1); }.volume-axis { justify-content: space-between; margin-top: 7px; color: #8896a8; font-size: 11px; }.issue-info { min-height: 30px; margin: 18px 0 10px; color: #71839a; font-size: 12px; }.distribution-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 20px; }.distribution-item { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 4px 8px; min-width: 0; padding: 7px 0; border: 0; border-bottom: 1px solid #eef2f7; background: transparent; text-align: left; cursor: pointer; }.distribution-item > span { display: inline-flex; align-items: center; gap: 6px; min-width: 0; color: #5c7190; }.distribution-item strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 500; }.distribution-item b { color: #27856c; font-size: 14px; }.distribution-item b.bad { color: #c6533d; }.distribution-item small { color: #9aa6b5; }.distribution-item :deep(.ant-progress) { grid-column: 1 / -1; }.issues-card :deep(.ant-btn-link) { padding-right: 0; }
@media (max-width: 1050px) { .home-grid { grid-template-columns: minmax(0, 1fr); }.gateway-card, .resources-card, .volume-card, .issues-card { grid-column: 1; }.resources-card { min-height: 0; }.resource-list { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 680px) { .collector-gateway-workbench { padding-inline: 12px; }.page-head { align-items: flex-start; flex-direction: column; }.update { flex-wrap: wrap; }.gateway-illustration { display: none; }.facts { gap: 10px; }.metrics { grid-template-columns: 1fr; }.metric + .metric { border-left: 0; border-top: 1px solid #e9eef5; }.resource-list, .distribution-grid { grid-template-columns: 1fr; }.volume-card, .issues-card, .resources-card { padding: 16px; } }
</style>
