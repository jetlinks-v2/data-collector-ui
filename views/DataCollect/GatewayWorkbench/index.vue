<template>
  <section class="collector-gateway-workbench">
    <PointOverview
      :points="allPoints"
      :point-trial="pointTrial"
      :collectors="collectors"
      :channels="channels"
      :favorites="favorites"
      :loading="loading"
      :concurrency-history="concurrencyHistory"
      :rate-stats="rateStats"
      :pending-write="pendingWrite"
      @toggle-favorite="toggleFavorite"
      @read="readPointValue"
      @write="openWrite"
      @history="openHistory"
    />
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
    <WritePoint v-if="writeTarget" :key="writeTarget.id" :data="writeTarget" @close="closeWrite" @save="writeCompleted" />
  </section>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onActivated, onDeactivated, onScopeDispose, ref, shallowRef } from 'vue'
import { filter, map, zip, type Observable, type Subscription } from 'rxjs'
import { wsClient } from '@jetlinks-web/core'
import { chunk } from 'lodash-es'
import dayjs from 'dayjs'
import { useI18n } from 'vue-i18n'
import CorePagination from '@jetlinks-web-core/components/CorePagination'
import { onlyMessage } from '@jetlinks-web-core/utils/comm'
import { listWorkspaceChannels, listWorkspaceCollectors, listWorkspacePoints, loadWorkspacePoint, observeCollectionWorkspace } from '../../../api/data-collect/workspace'
import { queryPointHistory } from '../../../api/data-collect/collector'
import { accessValues, type CollectorObject, type CollectorMonitoringSnapshot, type CollectorObservation, type PointRow, type RuntimeSnapshot } from '../../../types/workspace'
import { formatPointValue } from '../../../utils/pointValue'
import { pointAttentionMetrics } from '../../../utils/workspaceList'
import type { StoredPointData } from '../../../types/pointHistory'
import { applyObservedValues, observedPoints } from '../../../utils/workspaceObservation'
import { monitoredObjects } from '../../../utils/runtimeMonitoring'
import { loadPointFavorites, pointFavoritesScope, savePointFavorites } from '../../../utils/pointFavorites'
import { usePointTrial } from '../../data-collect/hook/usePointTrial'
import PointOverview from './PointOverview.vue'

const WritePoint = defineAsyncComponent(() => import('../../data-collect/components/Point/components/WritePoint.vue'))
const { t: $t } = useI18n()
const loading = ref(false)
let active = true
let revision = 0
const collectors = ref<CollectorObject[]>([])
const channels = ref<CollectorObject[]>([])
const allPoints = ref<PointRow[]>([])
const pointsById = computed(() => new Map(allPoints.value.map(point => [point.id, point])))
const pointTrial = usePointTrial(samples => applyObservedValues(pointsById.value, samples))
const concurrencyHistory = ref<Array<number | undefined>>([])
let concurrencyObservation: Subscription | undefined
const favorites = ref<Set<string>>(new Set())
let observation: { unsubscribe: () => void } | undefined
let monitoringObservation: { unsubscribe: () => void } | undefined
let monitoringPrevious: { timestamp: number; snapshots: RuntimeSnapshot[] } | undefined
let favoriteScope = ''
const historyTarget = shallowRef<{ collectorId: string; pointId: string; title: string; until: number }>()
const historyPageSize = 12
const historyPage = ref(1)
const historyTotal = ref(0)
const historyLoading = ref(false)
const historyRows = shallowRef<Array<{ id: string; time: string; value: string; reason?: string }>>([])
let historyRequest: AbortController | undefined
const pendingWrite = ref('')
const writeTarget = shallowRef<PointRow>()
let writeRequest: AbortController | undefined

const rateStats = computed(() => {
  const sum = (key: 'sampleRate' | 'filteredRate' | 'outputRate') => {
    const values = collectors.value.map(item => item.monitoring?.[key]).filter((value): value is number => value != null)
    return values.length ? values.reduce((total, value) => total + value, 0) : undefined
  }
  return { received: sum('sampleRate'), filtered: sum('filteredRate'), output: sum('outputRate') }
})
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

function applyObservation(rows: PointRow[], index: Map<string, PointRow>, frame: CollectorObservation) {
  if (frame.data) {
    applyObservedValues(index, frame.data)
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
  const subscriptions = [...groups].flatMap(([collectorId, group]) => chunk(group, 200).map(rows => {
    const index = new Map(rows.map(point => [point.id, point]))
    return observeCollectionWorkspace({
      monitoring: [],
      observation: {
        id: collectorId, pointIds: [...index.keys()], interval: 2000,
        pointMetrics: pointAttentionMetrics, metrics: [], channelMetrics: [],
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
  concurrencyObservation?.unsubscribe()
  concurrencyObservation = undefined
  concurrencyHistory.value = []
  monitoringPrevious = undefined
}

function startMonitoring() {
  stopMonitoring()
  // 与标准工作台共用采集消息量指标，按服务端的采样周期更新趋势。
  concurrencyObservation = wsClient.getWebSocket(
    'collector-overview-concurrency', '/dashboard/collector/pointData/quantity/realTime', {},
  ).subscribe({
    next: (message: { payload?: { value?: unknown } }) => {
      const raw = message.payload?.value
      const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw
      const sample = typeof value === 'number' && Number.isFinite(value) ? value : undefined
      concurrencyHistory.value = [...concurrencyHistory.value.slice(-11), sample]
    },
    error: () => {
      concurrencyHistory.value = []
      onlyMessage($t('collectorGatewayWorkbench.loadFailed'), 'error')
    },
  })
  if (!collectors.value.length) return
  const ids = collectors.value.map(item => item.id)
  const batches: Observable<CollectorMonitoringSnapshot>[] = []
  for (let offset = 0; offset < ids.length; offset += 100) {
    batches.push(observeCollectionWorkspace({
      monitoring: [{
        ids: ids.slice(offset, offset + 100), channelIds: [],
        interval: 2000, metrics: null,
      }],
    }).pipe(map(frame => frame.monitoring), filter(Boolean)))
  }
  // 每批各取一帧形成同一轮，避免同一采集器重复计入速率。
  monitoringObservation = zip(batches).subscribe({
    next: frames => {
      const timestamp = Math.max(...frames.map(frame => frame.timestamp))
      const round = { timestamp, snapshots: frames.flatMap(frame => frame.collectors) }
      collectors.value = monitoredObjects(collectors.value, round, monitoringPrevious)
      monitoringPrevious = round
    },
    error: () => {
      collectors.value = collectors.value.map(item => ({ ...item, monitoring: undefined }))
      onlyMessage($t('collectorGatewayWorkbench.loadFailed'), 'error')
    },
  })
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
  stopPointObservations()
  stopMonitoring()
  try {
    const [collectorResponse, channelResponse, pointResponse] = await Promise.all([
      listWorkspaceCollectors({ paging: false }),
      listWorkspaceChannels({ paging: false }),
      listWorkspacePoints({ paging: false }),
    ])
    if (revision !== currentRevision) return
    if (!collectorResponse.success || !channelResponse.success || !pointResponse.success) {
      throw new Error($t('collectorGatewayWorkbench.loadFailed'))
    }
    collectors.value = collectorResponse.result || []
    channels.value = channelResponse.result || []
    allPoints.value = pointResponse.result || []
    favoriteScope = pointFavoritesScope('edge-runtime')
    favorites.value = loadPointFavorites(favoriteScope)
    startPointObservations(allPoints.value)
    startMonitoring()
  } catch (error) {
    if (revision === currentRevision) onlyMessage(error instanceof Error ? error.message : $t('collectorGatewayWorkbench.loadFailed'), 'error')
  } finally {
    if (revision === currentRevision) loading.value = false
  }
}
async function readPointValue(point: PointRow) {
  if (!point.collectorId) return
  const trial = await pointTrial.readPoint(point.collectorId, point.id)
  if (!trial || trial.cancelled) return
  if (trial.error) onlyMessage(trial.error, 'error')
  else if (!trial.completed) onlyMessage($t('collectorTrial.single.partial'), 'warning')
  else onlyMessage($t('collectorGatewayWorkbench.readSuccess'), 'success')
}
function closeWrite() {
  writeRequest?.abort()
  writeRequest = undefined
  pendingWrite.value = ''
  writeTarget.value = undefined
}
async function openWrite(point: PointRow) {
  if (!point.collectorId || writeRequest || writeTarget.value) return
  const request = new AbortController()
  writeRequest = request
  pendingWrite.value = point.id
  try {
    const response = await loadWorkspacePoint(point.collectorId, point.id, request.signal)
    if (request.signal.aborted) return
    const detail = response.result?.[0]
    if (!response.success || !detail || detail.id !== point.id
      || detail.collectorId !== point.collectorId || !accessValues(detail).includes('write')) {
      throw new Error(response.message || $t('collectorWorkspace.loadFailed'))
    }
    writeTarget.value = detail
  } catch (error) {
    if (!request.signal.aborted) onlyMessage(error instanceof Error ? error.message : $t('collectorWorkspace.loadFailed'), 'error')
  } finally {
    if (writeRequest === request) {
      writeRequest = undefined
      pendingWrite.value = ''
    }
  }
}
function writeCompleted() {
  const point = writeTarget.value
  closeWrite()
  if (point && accessValues(point).includes('read')) void readPointValue(point)
}
function closeHistory() {
  historyRequest?.abort()
  historyRequest = undefined
  historyTarget.value = undefined
  historyLoading.value = false
}
function openHistory(point: PointRow) {
  if (!point.collectorId) return
  // 固定本次查看的截止时间，避免连续采集时新样本挤动后续页。
  historyTarget.value = {
    collectorId: point.collectorId, pointId: point.id,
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

void reload()
function suspend() {
  active = false
  revision++
  closeHistory()
  closeWrite()
  stopPointObservations()
  stopMonitoring()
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
.collector-gateway-workbench { display: flex; flex: 1 0 auto; flex-direction: column; min-width: 0; color: var(--text-color, #172640); font-variant-numeric: tabular-nums; }
</style>
