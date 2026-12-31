<template>
  <FullPage flex :padding="0" class="collector-gateway-workbench">
    <PointOverview
      :points="points"
      :total="total"
      :attention-count="attentionReady ? attention.size : undefined"
      :issues="issues"
      :loading-more="loadingMore"
      :page-error="pageError"
      @filter="filterPoints"
      @range="observeRange"
      @more="loadNextPage"
      :point-trial="pointTrial"
      :collectors="collectors"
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
  </FullPage>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onActivated, onDeactivated, onScopeDispose, ref, shallowReactive, shallowRef } from 'vue'
import { filter, from, map, mergeMap, zip, type Observable, type Subscription } from 'rxjs'
import { request, wsClient } from '@jetlinks-web/core'
import { chunk } from 'lodash-es'
import dayjs from 'dayjs'
import { useI18n } from 'vue-i18n'
import CorePagination from '@jetlinks-web-core/components/CorePagination'
import { onlyMessage } from '@jetlinks-web-core/utils/comm'
import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import { loadWorkspacePoint, observeCollectionWorkspace, observeWorkspace } from '../../../api/data-collect/workspace'
import { queryPoint, queryCollectorDevice, queryPointStatistics, queryPointHistory } from '../../../api/data-collect/collector'
import { accessValues, type CollectorObject, type CollectorMonitoringSnapshot, type CollectorObservation, type PointRow, type RuntimeSnapshot } from '../../../types/workspace'
import { formatPointValue } from '../../../utils/pointValue'
import { pointAttentionMetrics, pointNeedsAttention } from '../../../utils/workspaceList'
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
const pageSize = 30
const points = ref<PointRow[]>([])
const total = ref<number>()
const attention = shallowReactive(new Map<string, PointRow>())
const attentionReady = ref(false)
const issues = computed(() => {
  const preview: PointRow[] = []
  for (const point of attention.values()) {
    preview.push(point)
    if (preview.length === 12) break
  }
  return preview
})
let attentionBatches: Array<{ collectorId: string; rows: PointRow[] }> = []
let attentionQuery: Subscription | undefined
let lastAttentionTime = 0
const loadingMore = ref(false)
const pageError = ref(false)
const pointsById = computed(() => new Map(points.value.map(point => [point.id, point])))
const pointTrial = usePointTrial(samples => applyObservedValues(pointsById.value, samples))
const concurrencyHistory = ref<Array<number | undefined>>([])
let concurrencyObservation: Subscription | undefined
const favorites = ref<Set<string>>(new Set())
const observations = new Map<number, Subscription[]>()
const observedRows = shallowRef<PointRow[]>([])
const liveIds = computed(() => new Set(observedRows.value.filter(row => row.runtime).map(row => row.id)))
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
    updateAttention(point)
  }
}

function stopPointObservations() {
  pointTrial.reset()
  for (const group of observations.values()) group.forEach(item => item.unsubscribe())
  observations.clear()
  observedRows.value = []
}

// 按虚拟行覆盖的页复用订阅，同页内滚动无需重订。移出窗口的页只保留卡片数据。
function observeRange(start: number, end: number) {
  if (!active) return
  const first = Math.floor(start / pageSize)
  const last = Math.ceil(Math.min(end, points.value.length) / pageSize)
  if (last - first === observations.size && observations.has(first) && observations.has(last - 1)) return
  observedRows.value = points.value.slice(first * pageSize, last * pageSize)
  for (const [page, group] of observations) {
    if (page >= first && page < last) continue
    group.forEach(item => item.unsubscribe())
    observations.delete(page)
  }
  for (let page = first; page < last; page++) {
    if (observations.has(page)) continue
    const rows = points.value.slice(page * pageSize, (page + 1) * pageSize)
    // 返回旧页时保留最近值，等待新快照后再显示实时状态。
    for (const row of rows) {
      row.runtime = undefined
      row.monitoring = undefined
    }
    observations.set(page, observePage(rows))
  }
}

function groupPoints(target: PointRow[], groups = new Map<string, PointRow[]>()) {
  for (const point of target) {
    if (!point.collectorId || point.id.startsWith('_new:')) continue
    const group = groups.get(point.collectorId) || []
    group.push(point)
    groups.set(point.collectorId, group)
  }
  return groups
}

function observePage(target: PointRow[]) {
  return [...groupPoints(target)].map(([collectorId, rows]) => {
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
        for (const point of rows) {
          point.runtime = { id: point.id, serverId: '', available: false }
          updateAttention(point)
        }
        onlyMessage($t('collectorGatewayWorkbench.loadFailed'), 'error')
      },
    })
  })
}

function stopMonitoring() {
  attentionQuery?.unsubscribe()
  attentionQuery = undefined
  attentionBatches = []
  monitoringObservation?.unsubscribe()
  monitoringObservation = undefined
  concurrencyObservation?.unsubscribe()
  concurrencyObservation = undefined
  concurrencyHistory.value = []
  monitoringPrevious = undefined
}

function startMonitoring() {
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
      if (attentionReady.value && !document.hidden && Date.now() - lastAttentionTime >= 5000) refreshAttention()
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
  // 取消最后一个关注时，由分段控件切回全部后统一重查。
  if (next.size || !onlyFavorites) resetPages()
}

let searchTerms: ConditionFilterTerm[] = []
let onlyFavorites = false
let pageRevision = 0
let cursor: { pinned: boolean; page: number; done: boolean; remaining: PointRow[] }
const sorts = [{ name: 'name', order: 'asc' }, { name: 'id', order: 'asc' }]

function filterPoints(terms: ConditionFilterTerm[], favorite: boolean) {
  searchTerms = terms
  onlyFavorites = favorite
  if (active) resetPages()
}

function resetPages() {
  pageRevision++
  stopPointObservations()
  points.value = []
  cursor = { pinned: favorites.value.size > 0, page: 0, done: onlyFavorites && !favorites.value.size, remaining: [] }
  loadingMore.value = false
  pageError.value = false
  void loadNextPage()
}

// 两组查询互斥。关注尾页不足 30 条时用普通点位补齐，保留同一次响应的余量。
async function loadNextPage() {
  if (!active || loadingMore.value || !cursor || (cursor.done && !cursor.remaining.length)) return
  const requestRevision = pageRevision
  const ids = [...favorites.value]
  let { pinned, page, done, remaining } = cursor
  loadingMore.value = true
  pageError.value = false
  try {
    while (remaining.length < pageSize && !done) {
      const terms: ConditionFilterTerm[] = searchTerms.length ? [{ terms: searchTerms }] : []
      if (ids.length) terms.push({ column: 'id', termType: pinned ? 'in' : 'nin', value: ids, type: 'and' })
      const response = await queryPoint({ paging: true, pageIndex: page, pageSize, sorts, terms })
      if (requestRevision !== pageRevision) return
      if (!response.success) throw new Error(response.message || $t('collectorGatewayWorkbench.loadFailed'))
      const { data, total } = response.result
      remaining = remaining.concat(data)
      page++
      if (data.length < pageSize || page * pageSize >= total) {
        if (pinned && !onlyFavorites) {
          pinned = false
          page = 0
        } else done = true
      }
    }
    cursor = { pinned, page, done, remaining: remaining.slice(pageSize) }
    points.value.push(...remaining.slice(0, pageSize))
    if (points.value.length && !observations.size) observeRange(0, pageSize)
  } catch (error) {
    if (requestRevision === pageRevision) {
      pageError.value = true
      onlyMessage(error instanceof Error ? error.message : $t('collectorGatewayWorkbench.loadFailed'), 'error')
    }
  } finally {
    if (requestRevision === pageRevision) loadingMore.value = false
  }
}

// 关注列表独立于搜索和收藏。只保留需要关注的点位，滚出视口后由下一轮状态快照接管。
function updateAttention(point: PointRow) {
  if (pointNeedsAttention(point)) attention.set(point.id, point)
  else attention.delete(point.id)
}

// 与数采页使用相同的有限状态查询。可视页已有实时数据，其余点位每批只查判定关注所需的指标。
function refreshAttention() {
  if (attentionQuery && !attentionQuery.closed) return
  attentionQuery = from(attentionBatches).pipe(
    map(({ collectorId, rows }) => ({ collectorId, rows: rows.filter(row => !liveIds.value.has(row.id)) })),
    filter(batch => batch.rows.length > 0),
    mergeMap(({ collectorId, rows }) => observeWorkspace(collectorId, rows.map(row => row.id), 0,
      pointAttentionMetrics, [], false, false, false).pipe(map(frame => observedPoints(rows, frame))), 2),
  ).subscribe({
    next: rows => {
      // 查询期间滚入可视区的点位以实时帧为准。
      for (const point of rows) {
        if (!liveIds.value.has(point.id)) updateAttention(point)
      }
    },
    complete: () => {
      lastAttentionTime = Date.now()
      attentionReady.value = true
    },
    error: () => {
      attentionReady.value = false
      onlyMessage($t('collectorGatewayWorkbench.loadFailed'), 'error')
    },
  })
}

async function loadSummary(current: number) {
  const response = await queryPointStatistics({})
  if (current !== revision) return
  if (!response.success) throw new Error(response.message || $t('collectorGatewayWorkbench.loadFailed'))
  let count: number = response.result.point.total
  total.value = count
  const groups = new Map<string, PointRow[]>()
  // 按权限分页投影目录，避免为全局筛选加载协议配置、原始字节及最新值。
  const size = 200
  for (let pageIndex = 0; pageIndex * size < count; pageIndex++) {
    const result = await request.post<{ data: PointRow[]; total: number }>('/data-collect/point/_query', {
      paging: true, pageIndex, pageSize: size, sorts: [{ name: 'id', order: 'asc' }],
      includes: ['id', 'collectorId', 'name', 'pointKey', 'state', 'runningState'],
    })
    if (current !== revision) return
    if (!result.success) throw new Error(result.message || $t('collectorGatewayWorkbench.loadFailed'))
    count = result.result.total
    groupPoints(result.result.data, groups)
  }
  total.value = count
  attentionBatches = [...groups].flatMap(([collectorId, points]) =>
    chunk(points, size).map(rows => ({ collectorId, rows })))
  refreshAttention()
}

async function loadCollectors(current: number) {
  const rows: CollectorObject[] = []
  for (let pageIndex = 0; ; pageIndex++) {
    const response = await queryCollectorDevice({
      paging: true, pageIndex, pageSize: 100, includes: ['id', 'name', 'state'], sorts: [{ name: 'id', order: 'asc' }],
    })
    if (current !== revision) return
    if (!response.success) throw new Error(response.message || $t('collectorGatewayWorkbench.loadFailed'))
    rows.push(...response.result.data)
    if (response.result.data.length < 100 || rows.length >= response.result.total) break
  }
  collectors.value = rows
  startMonitoring()
}

async function reload() {
  if (!active) return
  const current = ++revision
  stopMonitoring()
  collectors.value = []
  total.value = undefined
  attention.clear()
  attentionReady.value = false
  favoriteScope = pointFavoritesScope('edge-runtime')
  favorites.value = loadPointFavorites(favoriteScope)
  if (!favorites.value.size) onlyFavorites = false
  resetPages()
  const reportError = (error: unknown) => {
    if (current === revision) onlyMessage(error instanceof Error ? error.message : $t('collectorGatewayWorkbench.loadFailed'), 'error')
  }
  void loadSummary(current).catch(reportError)
  loading.value = true
  try {
    await loadCollectors(current)
  } catch (error) {
    reportError(error)
  } finally {
    if (current === revision) loading.value = false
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
  pageRevision++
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
.collector-gateway-workbench { min-width: 0; color: var(--text-color, #172640); font-variant-numeric: tabular-nums; }
</style>
