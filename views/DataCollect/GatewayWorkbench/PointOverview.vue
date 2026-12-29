<template>
  <section class="point-overview">
    <a-spin :spinning="loading || (loadingMore && !points.length)">
      <section class="summary">
        <article class="surface total">
          <div class="metric">
            <span>{{ t('collectorGatewayWorkbench.totalPointsLabel') }}</span>
            <strong>{{ summary?.total ?? '—' }}</strong>
          </div>
          <div class="counts" :title="t('collectorGatewayWorkbench.directoryHint')">
            <div><span><i class="dot" />{{ t('collectorGatewayWorkbench.normalPoints') }}</span><b>{{ summary ? summary.total - summary.abnormal : '—' }}</b></div>
            <a-button type="text" @click="openPoints('attention')">
              <span><i class="dot" :class="{ stale: summary?.abnormal }" />{{ t('collectorGatewayWorkbench.attentionPoints') }}</span>
              <b>{{ summary?.abnormal ?? '—' }}</b>
            </a-button>
          </div>
        </article>
        <article class="surface concurrency" data-metric="collection-concurrency">
          <div class="metric">
            <span>
              {{ t('collectorGatewayWorkbench.collectorRate') }}
              <a-tooltip :title="t('collectorGatewayWorkbench.concurrencyHint')"><InfoCircleOutlined /></a-tooltip>
            </span>
            <strong>{{ formatConcurrency(concurrencyHistory.at(-1)) }}</strong>
          </div>
          <div class="bars" :aria-label="t('collectorGatewayWorkbench.concurrencyHint')" role="img">
            <i v-for="(value, index) in concurrencyHistory" :key="index" :style="{
              gridColumn: 13 - concurrencyHistory.length + index,
              height: value == null ? '0' : Math.max(5, value / peak * 100) + '%',
            }" :title="formatConcurrency(value)" />
          </div>
        </article>
        <article class="surface rates">
          <div v-for="rate in rates" :key="rate.key" class="metric">
            <span><component :is="rate.icon" />{{ t(rate.label) }}</span>
            <strong>{{ formatRate(rateStats[rate.key]) }}<small>{{ t('collectorGatewayWorkbench.rateUnit') }}</small></strong>
          </div>
        </article>
      </section>

      <div class="dashboard" :class="{ 'with-issues': incidents.length }">
        <section class="live">
          <div class="section-head">
            <h3>{{ t('collectorGatewayWorkbench.realtimePoints') }}</h3>
            <a-segmented v-model:value="scope" :options="scopeOptions" />
            <ConditionFilter v-model="searchTerms" class="point-search" :fields="searchFields"
              :placeholder="t('collectorGatewayWorkbench.searchPointOverview')" />
            <a-button type="link" class="all-points" @click="openPoints('all')">
              {{ t('collectorGatewayWorkbench.allPointList') }}<RightOutlined />
            </a-button>
          </div>
          <div ref="pointArea" class="point-area" :style="{ '--columns': columns }">
            <VirtualScroll v-if="pointRows.length" ref="pointScroll" class="point-scroll"
              :data="pointRows" :item-height="rowHeight"
              @range-change="updateRange" @scroll.passive="onScroll">
              <template #renderItem="{ points: row }">
                <div class="point-grid">
                  <article v-for="point in row" :key="point.id" class="surface point-card"
                    :class="{ stale: !!issueLabel(point) }" @click="openPoint(point)">
                    <div class="card-title">
                      <a-button type="text" class="point-link" :title="point.name">
                        {{ point.name }}
                      </a-button>
                      <a-button type="text" size="small" class="favorite" :class="{ saved: favorites.has(point.id) }"
                        :aria-pressed="favorites.has(point.id)"
                        :aria-label="t(favorites.has(point.id) ? 'collectorGatewayWorkbench.unfavorite' : 'collectorGatewayWorkbench.favorite') + ' ' + point.name"
                        @click.stop="$emit('toggle-favorite', point.id)">
                        <StarFilled v-if="favorites.has(point.id)" /><StarOutlined v-else />
                      </a-button>
                    </div>
                    <div class="owner">
                      <span v-if="!!issueLabel(point)" class="warning">{{ issueLabel(point) }}</span>
                      <span class="ellipsis" :title="owner(point)">{{ owner(point) }}</span>
                    </div>
                    <div class="sample">
                      <PointValueDisplay :point="point" :unit="point.unit || point.metadata?.dataType?.unit" empty-text="—" preview-bytes="inline" />
                    </div>
                    <div class="meta">
                      <i class="dot" :class="{ pending: !point.runtime, stale: !!issueLabel(point) }" />
                      <time :title="sampleTime(point, true)">{{ sampleTime(point) }}</time>
                      <span>{{ period(point) }}</span>
                    </div>
                    <PointIo :point="point" :parent-enabled="parentEnabled(point)"
                      :writing="pendingWrite === point.id" :trial="pointTrial.singles.get(point.id)?.state.value"
                      @stop="pointTrial.singles.get(point.id)?.stop()"
                      @read="$emit('read', point)" @write="$emit('write', point)" @history="$emit('history', point)" />
                  </article>
                </div>
              </template>
            </VirtualScroll>
            <a-button v-if="pageError" class="page-retry" @click="emit('more')">{{ t('PointTable.scroll.retry') }}</a-button>
            <a-spin v-else-if="loadingMore && points.length" class="page-loading" size="small" />
            <a-empty v-else-if="!loading && !loadingMore && !points.length" :description="t('collectorGatewayWorkbench.emptyPoint')" />
          </div>
        </section>

        <aside v-if="incidents.length" class="surface issues">
          <header class="issue-head">
            <h3>{{ t('collectorGatewayWorkbench.issues') }}</h3>
            <span v-if="!hasGroupedIssues" class="badge">{{ incidents.length }}{{ (summary?.abnormal ?? 0) > issues.length ? '+' : '' }}</span>
            <a-button type="link" @click="openPoints('attention')">
              {{ t('collectorGatewayWorkbench.viewAll') }}<RightOutlined />
            </a-button>
          </header>
          <div class="incidents">
            <a-button v-for="item in incidents" :key="item.key" type="text" class="incident"
              :title="item.point?.runtime?.currentFailure?.reason || item.subtitle" @click="item.point ? openPoint(item.point) : openCollectorIssues(item.collectorId)">
              <span class="incident-icon"><WarningOutlined /></span>
              <span class="identity">
                <b class="ellipsis">{{ item.title }}</b>
                <small class="ellipsis">{{ item.subtitle }}</small>
              </span>
              <span class="warning">{{ item.label }}</span>
              <RightOutlined />
            </a-button>
          </div>
        </aside>
      </div>
    </a-spin>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useElementSize } from '@vueuse/core'
import { chunk } from 'lodash-es'
import {
  DownloadOutlined, ExportOutlined, FilterOutlined, InfoCircleOutlined, WarningOutlined,
  RightOutlined, StarFilled, StarOutlined,
} from '@ant-design/icons-vue'
import ConditionFilter, { buildQueryFilter, type ConditionFilterField, type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import { useMenuStore } from '@jetlinks-web-core/store/menu'
import { onlyMessage } from '@jetlinks-web-core/utils/comm'
import { objectDisplayState, objectStateText, objectTone, pointAddress, stateTone, stateValue, type CollectorObject, type PointRow } from '../../../types/workspace'
import PointValueDisplay from '../../data-collect/components/workspace/PointValueDisplay.vue'
import PointIo from '../../data-collect/components/workspace/PointIo.vue'
import type { usePointTrial } from '../../data-collect/hook/usePointTrial'

const props = defineProps<{
  points: PointRow[]
  pointTrial: ReturnType<typeof usePointTrial>
  collectors: CollectorObject[]
  summary?: { total: number; abnormal: number }
  issues: PointRow[]
  observedRows: PointRow[]
  pageError: boolean
  loadingMore: boolean
  favorites: Set<string>
  loading: boolean
  concurrencyHistory: Array<number | undefined>
  rateStats: { received?: number; filtered?: number; output?: number }
  pendingWrite: string
}>()
const emit = defineEmits<{
  filter: [terms: ConditionFilterTerm[], favorite: boolean]
  more: []
  range: [start: number, end: number]
  'toggle-favorite': [id: string]
  read: [point: PointRow]
  write: [point: PointRow]
  history: [point: PointRow]
}>()

const { t, te, locale } = useI18n()
const menu = useMenuStore()
const rates = [
  { key: 'received', label: 'collectorGatewayWorkbench.receivedRate', icon: DownloadOutlined },
  { key: 'filtered', label: 'collectorGatewayWorkbench.filteredRate', icon: FilterOutlined },
  { key: 'output', label: 'collectorGatewayWorkbench.outputRate', icon: ExportOutlined },
] as const
const concurrencyFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 0 }))
const formatConcurrency = (value?: number) => value == null ? '—' : concurrencyFormat.value.format(value)
const peak = computed(() => Math.max(1, ...props.concurrencyHistory.map(value => value ?? 0)))
const formatRate = (value?: number) => value == null ? '—' : String(Number(value.toFixed(2)))

const searchTerms = ref<ConditionFilterTerm[]>([])
const searchFields = computed<ConditionFilterField[]>(() => [
  { dataIndex: 'name', title: t('collectorGatewayWorkbench.points'), search: { type: 'string', termTypeOptions: ['like', 'eq'] } },
  { dataIndex: 'pointKey', title: t('collectorWorkspace.identifier'), search: { type: 'string', termTypeOptions: ['like', 'eq'] } },
  { dataIndex: 'collectorName', title: t('collectorGatewayWorkbench.collectorAddress'), search: {
    type: 'string', termTypeOptions: ['like'],
    handleTerms: term => ({
      type: term.type,
      terms: ['collectorName', 'channelName', 'pointKey'].map(column => ({ ...term, column, type: 'or' })),
    }),
  } },
])
const scope = ref<'all' | 'favorite'>('all')
const byCollector = computed(() => new Map(props.collectors.map(item => [item.id, item])))
const favoriteCount = computed(() => props.favorites.size)
const scopeOptions = computed(() => [
  { label: t('collectorGatewayWorkbench.allPoints'), value: 'all' },
  { label: t('collectorGatewayWorkbench.onlyFavorites') + ' ' + favoriteCount.value, value: 'favorite', disabled: !favoriteCount.value },
])

function collectorName(point: PointRow) {
  return byCollector.value.get(point.collectorId || '')?.name || point.channelName || '—'
}
function owner(point: PointRow) {
  return collectorName(point) + ' · ' + pointAddress(point)
}
function parentEnabled(point: PointRow) {
  return stateValue(byCollector.value.get(point.collectorId || '')?.state) === 'enabled'
}
function directoryState(point: PointRow) {
  if (stateValue(point.state) === 'disabled') return t('collectorGatewayWorkbench.disabled')
  const state = stateValue(point.runningState)
  const key = 'collectorRuntime.states.' + state
  return te(key) ? t(key) : t('collectorRuntime.states.unknown')
}

function delayed(point: PointRow) {
  const cadence = point.monitoring?.cadence
  return !!cadence?.count && cadence.ageNanos != null && Math.floor(cadence.ageNanos / 2e6) > cadence.expectedMillis
}

function issueLabel(point: PointRow) {
  if (stateValue(point.state) === 'disabled') return t('collectorGatewayWorkbench.disabled')
  if (!point.runtime) return ''
  if (!point.runtime.available) return t('collectorWorkspace.unavailable')
  if (objectTone(point) !== 'ok') {
    return objectStateText(point, state => {
      const key = 'collectorRuntime.states.' + state
      return te(key) ? t(key) : t('collectorRuntime.states.unknown')
    })
  }
  if (delayed(point)) return t('collectorGatewayWorkbench.delayed')
  if (point.latest || point.monitoring?.nodes?.some(node => node.metrics?.values.lastDataTime?.available &&
    node.metrics.values.lastDataTime.value != null)) return ''
  return t('collectorGatewayWorkbench.waiting')
}
interface Incident {
  key: string
  title: string
  subtitle: string
  label: string
  point?: PointRow
  collectorId: string
}

// 点位实时故障优先。未订阅页只有采集器状态分布，按状态扣除已列出的点位，避免重复展示。
const incidents = computed(() => {
  const entries = new Map<string, Incident>()
  const known = new Map<string, Record<string, number>>()
  function addPoint(point: PointRow, label: string) {
    entries.set(point.id, { key: 'point:' + point.id, title: point.name, subtitle: owner(point), label,
      point, collectorId: point.collectorId || '' })
  }
  for (const point of props.observedRows) {
    if (!point.runtime || !point.collectorId || stateValue(point.state) === 'disabled') continue
    const label = issueLabel(point)
    if (!label) continue
    addPoint(point, label)
    const counts: Record<string, number> = known.get(point.collectorId) || {}
    const state = point.runtime.available ? stateValue(objectDisplayState(point)) : 'unavailable'
    counts[state] = (counts[state] || 0) + 1
    if (delayed(point)) counts.longGap = (counts.longGap || 0) + 1
    known.set(point.collectorId, counts)
  }
  const groups: Incident[] = []
  for (const collector of props.collectors) {
    const summary = collector.monitoring?.pointSummary
    if (!summary) continue
    const counts = known.get(collector.id)
    const labels: string[] = []
    for (const [state, count] of Object.entries(summary.states)) {
      if (state !== 'unavailable' && !['bad', 'warn'].includes(stateTone(state))) continue
      const remaining = count - (counts?.[state] || 0)
      if (remaining <= 0) continue
      const key = state === 'unavailable' ? 'collectorMonitoring.empty.unavailable'
        : 'collectorRuntime.states.' + (state === 'partError' ? 'partialError' : state === 'allError' ? 'failed' : state)
      labels.push(t(key) + ' ' + remaining)
    }
    // 长间隔可与故障重叠，按独立指标展示，不相加为异常点位数。
    const gaps = (summary.longGap || 0) - (counts?.longGap || 0)
    if (gaps > 0) labels.push(t('collectorMonitoring.attentionShort.longGap', { count: gaps }))
    if (labels.length) groups.push({ key: 'collector:' + collector.id, collectorId: collector.id,
      title: collector.name, subtitle: labels.join(' · '), label: t('collectorWorkspace.collector') })
  }
  for (const point of props.issues) {
    if (!entries.has(point.id)) addPoint(point, directoryState(point))
  }
  return [...entries.values(), ...groups]
})
const hasGroupedIssues = computed(() => incidents.value.some(item => !item.point))

function openCollectorIssues(id: string) {
  return menu.jumpPage('data-collect', { query: { scopeType: 'collector', scopeId: id, pointFilter: 'attention' } })
}
function sampleTime(point: PointRow, full = false) {
  if (!point.latest?.timestamp) return '—'
  const time = new Date(Number(point.latest.timestamp))
  return full ? time.toLocaleString() : time.toLocaleTimeString()
}
function period(point: PointRow) {
  return point.interval && point.interval > 0 ? t('collectorGatewayWorkbench.everySeconds', { count: point.interval / 1000 }) : t('collectorGatewayWorkbench.realtime')
}
function openPoints(pointFilter: 'all' | 'attention') {
  return menu.jumpPage('data-collect', { query: { pointFilter } })
}
function openPoint(point: PointRow) {
  if (!point.collectorId) return onlyMessage(t('collectorPointLookup.notFound'), 'warning')
  return menu.jumpPage('data-collect', {
    query: { scopeType: 'collector', scopeId: point.collectorId, pointId: point.id },
  })
}

const pointArea = ref<HTMLElement>()
const pointScroll = ref<{ getScrollTop: () => number; scrollTo: (top: number) => void }>()
const { width, height } = useElementSize(pointArea)
const gap = 14
const minRowHeight = 180 + gap
const maxRowHeight = 210 + gap
const columns = computed(() => Math.max(1, Math.floor((width.value + gap) / (212 + gap))))
const rowHeight = computed(() => {
  const rows = Math.max(1, Math.floor(height.value / minRowHeight))
  return Math.max(minRowHeight, Math.min(maxRowHeight, Math.ceil(height.value / rows)))
})
const pointRows = computed(() => chunk(props.points, columns.value).map(points => ({
  id: points[0].id, points,
})))
function updateRange({ start, end }: { start: number; end: number }) {
  emit('range', start * columns.value, end * columns.value)
}
function onScroll(event: Event) {
  const el = event.target as HTMLElement
  if (!props.loadingMore && !props.pageError && el.scrollHeight - el.scrollTop - el.clientHeight < rowHeight.value / 2) emit('more')
}
// 首屏或放大后的视口可能覆盖整页，此时没有滚动事件。
watch([height, rowHeight, () => pointRows.value.length, () => props.loadingMore], () => {
  if (props.points.length && !props.loadingMore && !props.pageError && height.value >= pointRows.value.length * rowHeight.value) {
    emit('more')
  }
}, { flush: 'post' })
watch(favoriteCount, count => { if (!count) scope.value = 'all' })
watch([searchTerms, scope], () => {
  pointScroll.value?.scrollTo(0)
  emit('filter', buildQueryFilter(searchTerms.value, searchFields.value).terms, scope.value === 'favorite')
}, { deep: true })

// 窗口或异常栏改变列数时，让原首行的第一个点位仍在视野内。
watch([columns, rowHeight], ([count, size], [oldCount, oldSize]) => {
  const top = pointScroll.value?.getScrollTop()
  if (!top) return
  const first = Math.floor(top / oldSize) * oldCount
  void nextTick(() => pointScroll.value?.scrollTo(Math.floor(first / count) * size))
})
</script>

<style scoped lang="less">
.point-overview {
  --ink: var(--text-color, #1b2029);
  --sub: var(--text-color-secondary, #6b7585);
  --wire: var(--border-color-split, #e8ecf1);
  --surface: var(--bg-color-container, #fff);
  --accent: var(--primary-color, #1268d5);
  --alert: #c55129;
  --gap: 14px;
  container-type: inline-size;
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  min-width: 0;
  > :deep(.ant-spin-nested-loading), > :deep(.ant-spin-nested-loading > .ant-spin-container) {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
  }
  background: transparent;
  border-radius: 18px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  h2, h3 { margin: 0; color: inherit; font-weight: 600; }
  h2 { font-size: 24px; line-height: 34px; }
  h3 { font-size: 18px; line-height: 26px; white-space: nowrap; }
  small, .owner, .meta { font-size: 12px; color: var(--sub); }
  .ellipsis { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
.warning { color: var(--alert, #c55129); font-size: 12px; white-space: nowrap; }
.section-head, .card-title, .owner, .meta, .counts span, .metric > span, .metric strong {
  display: flex;
  align-items: center;
}
.surface {
  min-width: 0;
  border: 1px solid color-mix(in srgb, var(--wire) 70%, transparent);
  border-radius: 18px;
  background: var(--surface);
  box-shadow: 0 1px 2px #1c345707, 0 5px 18px #1c345704;
}
.summary {
  display: grid;
  grid-template-columns: 1.02fr .95fr 1.65fr;
  gap: var(--gap);
  article { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: clamp(16px, 2vh, 24px) clamp(18px, 1.55vw, 28px); }
  .metric { min-width: 0; white-space: nowrap; }
  .metric > span { gap: 6px; color: var(--sub); font-size: 13px; font-weight: 500; }
  strong { margin-top: 6px; align-items: baseline; gap: 6px; font-size: clamp(24px, 1.8vw, 30px); font-weight: 600; line-height: 34px; }
  small { font-weight: 400; }
  .total { background: linear-gradient(115deg, #deebff, #edf5ff 74%, #e7f4ff); }
  .total .metric > span { color: #3c6192; }
  .total strong { color: #0b59bf; font-size: clamp(29px, 2.1vw, 35px); }
  .rates { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; padding-inline: 0; }
  .rates .metric { padding-inline: clamp(12px, 1.4vw, 26px) 6px; }
  .rates .metric + .metric { border-inline-start: 1px solid var(--wire); }
  .rates strong { flex-wrap: wrap; gap: 0 6px; }
}
.counts {
  display: grid;
  gap: 8px;
  min-width: 44%;
  > div, > .ant-btn {
    display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 0;
    color: #486082; font-size: 13px; line-height: 21px; height: auto; white-space: nowrap; border: 0;
  }
  span { gap: 7px; }
  b { font-size: 15px; color: #1a3558; }
  .ant-btn:hover { color: var(--accent); background: transparent; }
}
.dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #13b687; }
.dot.pending { background: var(--sub); }
.dot.stale { background: #f27b48; }
.bars {
  display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); align-items: end;
  gap: 4px; width: 49%; max-width: 200px; height: 49px;
  i { border-radius: 5px; background: #90befb; transition: height .3s ease; }
  i:nth-last-child(-n+3) { background: #498ef4; }
  i:last-child { background: #156ce2; }
}
.dashboard {
  flex: 1 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(calc(360px + 2 * var(--gap)), 1fr);
  gap: var(--gap);
  margin-top: clamp(18px, 2.4vh, 28px);
  .live { display: contents; }
  .issues { min-width: 0; }
}
.section-head {
  --shell-control-bg: color-mix(in srgb, var(--accent) 9%, var(--surface));
  --shell-input-bg: color-mix(in srgb, var(--accent) 5%, var(--surface));
  --shell-input-hover-bg: var(--shell-control-bg);
  --shell-btn-disabled-ink: var(--sub);
  grid-column: 1 / -1;
  gap: 12px;
  .ant-segmented, .all-points { flex: none; }
  .point-search { flex: 1 1 0; min-width: 0; width: auto; }
  .ant-segmented :deep(.ant-segmented-item-selected) { color: var(--accent); }
}
.point-area {
  position: relative;
  display: grid;
  place-items: center;
  min-width: 0;
}
.point-area > .point-scroll {
  position: absolute;
  inset: 0;
  overflow-x: hidden;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.page-retry, .page-loading {
  position: absolute;
  bottom: 6px;
  z-index: 1;
}
.point-grid {
  display: grid;
  height: 100%;
  box-sizing: border-box;
  padding-bottom: var(--gap);
  grid-template-columns: repeat(var(--columns, 1), minmax(0, 1fr));
  gap: var(--gap);
}
.point-card {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-height: 0;
  padding: 10px 16px 6px;
  cursor: pointer;
  transition: border-color .18s ease, box-shadow .18s ease;
  &:hover { border-color: color-mix(in srgb, var(--accent) 35%, var(--wire)); box-shadow: 0 6px 20px #1c34570b; }
  .card-title { min-width: 0; min-height: 24px; justify-content: space-between; gap: 8px; }
  .point-link {
    min-width: 0; height: 24px; padding: 0; overflow: hidden; color: var(--ink); font-size: 14px;
    font-weight: 600; line-height: 22px; text-align: left; text-overflow: ellipsis; white-space: nowrap;
  }
  .favorite {
    display: inline-flex; align-items: center; justify-content: center; flex: none;
    width: 24px; height: 24px; padding: 0; border-radius: 7px; color: var(--sub); font-size: 14px;
  }
  .favorite:hover { color: var(--accent); background: color-mix(in srgb, var(--accent) 7%, var(--surface)); }
  .favorite.saved { color: #f0a51a; }
  .owner { min-width: 0; gap: 5px; margin-top: 1px; line-height: 18px; }
  .owner .warning { flex: none; }
  .sample { flex: none; margin-block: auto; padding-block: 7px; }
  .sample :deep(.cw-value-anchor) {
    display: flex; flex-direction: column; align-items: flex-start; gap: 4px; width: 100%;
  }
  .sample :deep(.cw-value-content) { display: flex; align-items: center; width: 100%; min-width: 0; gap: 5px; }
  .sample :deep(.cw-value-trigger) { min-height: 30px; }
  .sample :deep(.cw-value-display:not(.cw-long-value) .cw-value-trigger:not(.is-empty) .cw-reading) {
    font-size: 24px; font-weight: 600; line-height: 30px;
  }
  .sample :deep(.cw-reading small) { margin-inline-start: 3px; color: var(--sub); font-size: 12px; font-weight: 400; }
  .sample :deep(.cw-sample-bytes) {
    order: 2; display: flex; align-items: baseline; gap: 4px; padding: 0; border: 0;
    max-width: 100%; white-space: nowrap;
    line-height: 18px;
  }
  .sample :deep(.cw-sample-bytes button) { min-width: 0; }
  .sample :deep(.cw-sample-bytes b) { overflow: hidden; text-overflow: ellipsis; }
  .sample :deep(.cw-sample-label) { flex: none; color: var(--sub); font-size: 12px; line-height: 18px; }
  .meta { justify-content: flex-start; gap: 5px; min-height: 18px; line-height: 18px; }
  .meta > span { margin-left: auto; }
  > :deep(.cw-point-commands) {
    flex: none; gap: 2px; min-height: 30px; margin-top: 3px; padding-top: 5px; border-top: 1px solid var(--wire);
  }
  > :deep(.cw-point-commands .ant-btn) { height: 25px; padding-inline: 5px; border-radius: 5px; }
}
.issues {
  display: flex; flex-direction: column; min-height: 0; overflow: hidden;
}
.issue-head {
  display: flex; align-items: center; gap: 7px; flex: none; min-height: 44px;
  margin-inline: 16px; border-bottom: 1px solid var(--wire);
  h3 { font-size: 15px; line-height: 22px; }
  .badge { padding: 0 7px; border-radius: 10px; background: #ffebe2; color: #b94720; font-size: 12px; line-height: 20px; font-weight: 600; }
  .ant-btn-link { margin-left: auto; }
}
.incidents {
  display: grid; flex: 1 1 auto; min-height: 0;
  grid-template-columns: minmax(0, 1fr); align-content: start;
  padding-inline: 8px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin;
  .incident {
    position: relative; display: grid; grid-template-columns: 32px minmax(0, 1fr) auto 16px;
    align-items: center; gap: 8px; width: 100%; min-width: 0; height: auto; padding: 12px 8px;
    text-align: left; border: 0; border-radius: 10px;
    & + .incident::after { content: ''; position: absolute; inset: 0 8px auto; height: 1px; background: var(--wire); }
    > .anticon { justify-self: end; margin: 0; font-size: 11px; color: var(--sub); }
  }
  .incident-icon {
    display: grid; place-items: center; width: 32px; height: 32px; border-radius: 11px;
    color: var(--alert); background: color-mix(in srgb, var(--alert) 10%, var(--surface)); font-size: 15px;
  }
  .identity { display: grid; min-width: 0; gap: 4px; }
  b { font-size: 14px; line-height: 19px; font-weight: 600; color: var(--ink); }
  small { line-height: 16px; }
  .warning {
    justify-self: start; padding: 2px 8px; border-radius: 7px; line-height: 18px;
    background: color-mix(in srgb, var(--alert) 8%, var(--surface));
  }
}
@container (min-width: 1121px) {
  .dashboard.with-issues {
    grid-template-columns: minmax(0, 1fr) 360px;
    .issues { grid-area: 2 / 2; contain: size; }
  }
}
@container (max-width: 399px) {
  .incidents .incident { grid-template-columns: 28px minmax(0, 1fr) auto 12px; gap: 8px; }
  .incidents .incident-icon { width: 28px; height: 28px; }
}
@container (max-width: 1120px) {
  .incidents { max-height: 340px; }
  .summary { grid-template-columns: 1fr 1fr; }
  .summary .rates { grid-column: 1 / -1; }
}
@container (max-width: 680px) {
  .section-head { flex-wrap: wrap; }
  .section-head .point-search { order: 1; flex-basis: 100%; }
  .section-head .all-points { margin-left: auto; }
}
@container (max-width: 610px) {
  .summary { grid-template-columns: minmax(0, 1fr); }
  .summary .rates .metric { padding-inline: 8px; }
  .summary .rates .metric > span { font-size: 12px; }
  .summary .rates strong { font-size: 19px; }
  .dashboard .section-head { gap: 8px; }
}
</style>
