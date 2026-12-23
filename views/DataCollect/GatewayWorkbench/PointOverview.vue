<template>
  <section class="point-overview" :class="{ standalone }">
    <header v-if="!standalone" class="overview-title">
      <h2>{{ t('collectorGatewayWorkbench.pointOverview') }}</h2>
      <a-button @click="$emit('back')">
        <LeftOutlined />{{ t('collectorGatewayWorkbench.backWorkbench') }}
      </a-button>
    </header>

    <a-spin :spinning="loading">
      <section class="summary">
        <article class="surface total">
          <div class="metric">
            <span>{{ t('collectorGatewayWorkbench.totalPointsLabel') }}</span>
            <strong>{{ points.length }}</strong>
          </div>
          <div class="counts">
            <div><span><i class="dot" />{{ t('collectorGatewayWorkbench.normalPoints') }}</span><b>{{ points.length - issues.length }}</b></div>
            <a-button type="text" :disabled="!issues.length" @click="openPoints('attention')">
              <span><i class="dot" :class="{ stale: issues.length }" />{{ t('collectorGatewayWorkbench.attentionPoints') }}</span>
              <b>{{ issues.length }}</b>
            </a-button>
          </div>
        </article>
        <article class="surface concurrency">
          <div class="metric">
            <span>
              {{ t('collectorGatewayWorkbench.collectorRate') }}
              <a-tooltip :title="t('collectorGatewayWorkbench.runningHint')"><InfoCircleOutlined /></a-tooltip>
            </span>
            <strong>{{ runningHistory.at(-1) ?? '—' }}<small>{{ t('collectorGatewayWorkbench.taskUnit') }}</small></strong>
          </div>
          <div class="bars" :aria-label="t('collectorGatewayWorkbench.runningHint')" role="img">
            <i v-for="(value, index) in runningHistory" :key="index" :style="{
              gridColumn: 13 - runningHistory.length + index,
              height: value == null ? '0' : Math.max(5, value / peak * 100) + '%',
            }" :title="String(value ?? '—')" />
          </div>
        </article>
        <article class="surface rates">
          <div v-for="rate in rates" :key="rate.key" class="metric">
            <span><component :is="rate.icon" />{{ t(rate.label) }}</span>
            <strong>{{ formatRate(rateStats[rate.key]) }}<small>{{ t('collectorGatewayWorkbench.rateUnit') }}</small></strong>
          </div>
        </article>
      </section>

      <div ref="grid" class="dashboard" :class="{ 'side-by-side': sideBySide }"
        :style="{ '--card-height': cardHeight + 'px', '--columns': columns, '--rows': rows, '--issue-width': issueWidth + 'px' }">
        <section class="live">
          <div ref="toolbar" class="section-head">
            <h3>{{ t('collectorGatewayWorkbench.realtimePoints') }}</h3>
            <a-segmented v-model:value="scope" :options="scopeOptions" />
            <ConditionFilter v-model="searchTerms" class="point-search" :fields="searchFields"
              :placeholder="t('collectorGatewayWorkbench.searchPointOverview')" />
            <a-button type="link" class="all-points" @click="openPoints('all')">
              {{ t('collectorGatewayWorkbench.allPointList') }}<RightOutlined />
            </a-button>
          </div>
          <div class="point-grid">
            <article v-for="point in pagedPoints" :key="point.id" class="surface point-card"
              :class="{ stale: needsAttention(point) }" @click="openPoint(point)">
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
                <span v-if="needsAttention(point)" class="warning">{{ issueLabel(point) }}</span>
                <span class="ellipsis" :title="owner(point)">{{ owner(point) }}</span>
              </div>
              <div class="sample">
                <PointValueDisplay :point="point" :unit="point.unit" empty-text="—" preview-bytes="inline" />
              </div>
              <div class="meta">
                <i class="dot" :class="{ stale: needsAttention(point) }" />
                <time :title="sampleTime(point, true)">{{ sampleTime(point) }}</time>
                <span>{{ period(point) }}</span>
              </div>
              <PointIo :point="point" :parent-enabled="parentEnabled(point)"
                :trial="pointTrial.singles.get(point.id)?.state.value"
                @stop="pointTrial.singles.get(point.id)?.stop()"
                @read="$emit('read', point)" @write="$emit('write', point)" @history="$emit('history', point)" />
            </article>
            <a-empty v-if="!loading && !pagedPoints.length" class="empty-points" :description="t('collectorGatewayWorkbench.emptyPoint')" />
          </div>
          <CorePagination v-if="filteredPoints.length > pageSize" v-model:current="page" size="small"
            :page-size="pageSize" :total="filteredPoints.length" :show-size-changer="false" />
        </section>

        <aside v-if="issues.length" class="surface issues">
          <header class="issue-head">
            <h3>{{ t('collectorGatewayWorkbench.issues') }}</h3>
            <span class="badge">{{ issues.length }}</span>
            <a-button type="link" @click="openPoints('attention')">
              {{ t('collectorGatewayWorkbench.viewAll') }}<RightOutlined />
            </a-button>
          </header>
          <div class="incidents">
            <a-button v-for="point in issues.slice(0, 12)" :key="point.id" type="text" class="incident"
              :title="point.runtime?.currentFailure?.reason || point.name" @click="openPoint(point)">
              <span class="incident-icon"><WarningOutlined /></span>
              <span class="identity">
                <b class="ellipsis">{{ point.name }}</b>
                <small class="ellipsis" :title="owner(point)">{{ owner(point) }}</small>
              </span>
              <span class="warning">{{ issueAge(point) }}</span>
              <RightOutlined />
            </a-button>
          </div>
        </aside>
      </div>
    </a-spin>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useElementBounding, useElementSize, useWindowSize } from '@vueuse/core'
import {
  DownloadOutlined, ExportOutlined, FilterOutlined, InfoCircleOutlined, WarningOutlined,
  LeftOutlined, RightOutlined, StarFilled, StarOutlined,
} from '@ant-design/icons-vue'
import ConditionFilter, { type ConditionFilterField, type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import CorePagination from '@jetlinks-web-core/components/CorePagination'
import { useMenuStore } from '@jetlinks-web-core/store/menu'
import { onlyMessage } from '@jetlinks-web/utils'
import { objectTone, pointAddress, stateValue, type CollectorObject, type PointRow } from '../../../types/workspace'
import { workspaceSearch } from '../../../utils/workspaceList'
import PointValueDisplay from '../../data-collect/components/workspace/PointValueDisplay.vue'
import PointIo from '../../data-collect/components/workspace/PointIo.vue'
import type { usePointTrial } from '../../data-collect/hook/usePointTrial'

const props = defineProps<{
  points: PointRow[]
  pointTrial: ReturnType<typeof usePointTrial>
  collectors: CollectorObject[]
  channels: CollectorObject[]
  favorites: Set<string>
  loading: boolean
  runningHistory: Array<number | undefined>
  rateStats: { received?: number; filtered?: number; output?: number }
  standalone?: boolean
}>()
defineEmits<{
  back: []
  'toggle-favorite': [id: string]
  read: [point: PointRow]
  write: [point: PointRow]
  history: [point: PointRow]
}>()

const { t } = useI18n()
const menu = useMenuStore()
const rates = [
  { key: 'received', label: 'collectorGatewayWorkbench.receivedRate', icon: DownloadOutlined },
  { key: 'filtered', label: 'collectorGatewayWorkbench.filteredRate', icon: FilterOutlined },
  { key: 'output', label: 'collectorGatewayWorkbench.outputRate', icon: ExportOutlined },
] as const
const peak = computed(() => Math.max(1, ...props.runningHistory.map(value => value ?? 0)))
const formatRate = (value?: number) => value == null ? '—' : String(Number(value.toFixed(2)))

const searchTerms = ref<ConditionFilterTerm[]>([])
const searchFields = computed<ConditionFilterField[]>(() => [
  { dataIndex: 'name', title: t('collectorGatewayWorkbench.points'), search: { type: 'string', termTypeOptions: ['like', 'eq'] } },
  { dataIndex: 'pointKey', title: t('collectorWorkspace.identifier'), search: { type: 'string', termTypeOptions: ['like', 'eq'] } },
  { dataIndex: 'address', title: t('collectorGatewayWorkbench.collectorAddress'), search: { type: 'string', termTypeOptions: ['like'] } },
])
const scope = ref<'all' | 'favorite'>('all')
const page = ref(1)
const byCollector = computed(() => new Map(props.collectors.map(item => [item.id, item])))
const byChannel = computed(() => new Map(props.channels.map(item => [item.id, item.name])))
const favoriteCount = computed(() => props.points.filter(point => props.favorites.has(point.id)).length)
const scopeOptions = computed(() => [
  { label: t('collectorGatewayWorkbench.allPoints'), value: 'all' },
  { label: t('collectorGatewayWorkbench.onlyFavorites') + ' ' + favoriteCount.value, value: 'favorite', disabled: !favoriteCount.value },
])

function collectorName(point: PointRow) {
  return byCollector.value.get(point.collectorId || '')?.name || byChannel.value.get(point.channelId || '') || '—'
}
function owner(point: PointRow) {
  return collectorName(point) + ' · ' + pointAddress(point)
}
function parentEnabled(point: PointRow) {
  return stateValue(byCollector.value.get(point.collectorId || '')?.state) === 'enabled'
}
function needsAttention(point: PointRow) {
  if (!point.latest || objectTone(point) !== 'ok') return true
  const cadence = point.monitoring?.cadence
  if (!cadence) return false
  // 与网关 PointRuntimeSummary 的 longGap 口径保持一致，手动试读不刷新周期采集时间。
  return !cadence.count || (cadence.ageNanos != null && Math.floor(cadence.ageNanos / 2_000_000) > cadence.expectedMillis)
}
function issueLabel(point: PointRow) {
  if (['disabled', 'paused', 'stopped'].includes(stateValue(point.state))) return t('collectorGatewayWorkbench.disabled')
  if (point.runtime?.currentFailure || point.runtime?.available === false) return t('collectorGatewayWorkbench.attentionPoints')
  if (point.latest && point.monitoring?.cadence?.count !== 0) return t('collectorGatewayWorkbench.attentionPoints')
  return t('collectorGatewayWorkbench.waiting')
}
function issueAge(point: PointRow) {
  const timestamp = point.latest?.timestamp
  const now = byCollector.value.get(point.collectorId || '')?.monitoring?.timestamp
  const cadence = point.monitoring?.cadence
  if (cadence?.count === 0) return t('collectorGatewayWorkbench.waiting')
  if (!timestamp || !now) return issueLabel(point)
  const age = cadence?.ageNanos == null ? now - timestamp : cadence.ageNanos / 1_000_000
  const seconds = Math.max(0, Math.floor(age / 1000))
  if (seconds < 60) return seconds + ' s'
  return seconds < 3600 ? Math.floor(seconds / 60) + ' min' : Math.floor(seconds / 3600) + ' h'
}
function sampleTime(point: PointRow, full = false) {
  if (!point.latest?.timestamp) return '—'
  const time = new Date(Number(point.latest.timestamp))
  return full ? time.toLocaleString() : time.toLocaleTimeString()
}
function period(point: PointRow) {
  return point.interval ? t('collectorGatewayWorkbench.everySeconds', { count: point.interval / 1000 }) : t('collectorGatewayWorkbench.realtime')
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

const issues = computed(() => props.points.filter(needsAttention))
const matchPoint = computed(() => workspaceSearch(searchTerms.value))
const filteredPoints = computed(() => {
  const pinned: PointRow[] = []
  const healthy: PointRow[] = []
  const stale: PointRow[] = []
  for (const point of props.points) {
    if (matchPoint.value && !matchPoint.value(point, [owner(point), byChannel.value.get(point.channelId || '')].join(' '))) continue
    if (props.favorites.has(point.id)) pinned.push(point)
    else if (scope.value === 'all') (needsAttention(point) ? stale : healthy).push(point)
  }
  return pinned.concat(healthy, stale)
})

// 侧栏、异常栏或窗口尺寸变化时，以首个可见点位为锚点，按完整行分页。
const grid = ref<HTMLElement>()
const toolbar = ref<HTMLElement>()
const { width, top } = useElementBounding(grid, { windowScroll: false })
const { height: toolbarHeight } = useElementSize(toolbar)
const { height } = useWindowSize()
const gap = 14
const issueWidth = 360
const minCardHeight = 180
const sideBySide = computed(() => width.value > 1120 && issues.value.length > 0)
const pointWidth = computed(() => sideBySide.value ? width.value - issueWidth - gap : width.value)
const columns = computed(() => Math.max(1, Math.floor((pointWidth.value + gap) / (212 + gap))))
const available = computed(() => height.value - top.value - toolbarHeight.value - gap - 66)
const rows = computed(() => columns.value === 1 ? 4 : Math.max(2, Math.min(4, Math.floor((available.value + gap) / (minCardHeight + gap)))))
const cardHeight = computed(() => Math.min(210, Math.max(minCardHeight, Math.floor((available.value + gap) / rows.value) - gap)))
const pageSize = computed(() => columns.value * rows.value)
const pagedPoints = computed(() => filteredPoints.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch([searchTerms, scope], () => { page.value = 1 })
watch(favoriteCount, count => { if (!count) scope.value = 'all' })
watch(pageSize, (size, previous) => { page.value = Math.floor((page.value - 1) * previous / size) + 1 })
watch(() => filteredPoints.value.length, count => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(count / pageSize.value)))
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
  min-width: 0;
  min-height: 100%;
  padding: 16px;
  background: var(--page-background, #f4f5f8);
  border-radius: 18px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  &.standalone { padding: 0; background: transparent; }
  h2, h3 { margin: 0; color: inherit; font-weight: 600; }
  h2 { font-size: 24px; line-height: 34px; }
  h3 { font-size: 18px; line-height: 26px; white-space: nowrap; }
  small, .owner, .meta { font-size: 12px; color: var(--sub); }
  .ellipsis { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
.warning { color: var(--alert, #c55129); font-size: 12px; white-space: nowrap; }
.overview-title, .section-head, .card-title, .owner, .meta, .counts span, .metric > span, .metric strong {
  display: flex;
  align-items: center;
}
.overview-title { justify-content: space-between; margin-bottom: 16px; }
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
  .ant-btn:disabled .dot { background: #a6b6ca; }
  .ant-btn:not(:disabled):hover { color: var(--accent); background: transparent; }
}
.dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #13b687; }
.dot.stale { background: #f27b48; }
.bars {
  display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); align-items: end;
  gap: 4px; width: 49%; max-width: 200px; height: 49px;
  i { border-radius: 5px; background: #90befb; transition: height .3s ease; }
  i:nth-last-child(-n+3) { background: #498ef4; }
  i:last-child { background: #156ce2; }
}
.dashboard {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  margin-top: clamp(18px, 2.4vh, 28px);
  .live, .issues { min-width: 0; }
}
.section-head {
  --shell-control-bg: color-mix(in srgb, var(--accent) 9%, var(--surface));
  --shell-input-bg: color-mix(in srgb, var(--accent) 5%, var(--surface));
  --shell-input-hover-bg: var(--shell-control-bg);
  --shell-btn-disabled-ink: var(--sub);
  gap: 12px;
  margin-bottom: var(--gap);
  .ant-segmented, .all-points { flex: none; }
  .point-search { flex: 1 1 0; min-width: 0; width: auto; }
  .ant-segmented :deep(.ant-segmented-item-selected) { color: var(--accent); }
}
.point-grid {
  display: grid;
  grid-template-columns: repeat(var(--columns, 1), minmax(0, 1fr));
  gap: var(--gap);
}
.point-card {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-height: var(--card-height);
  height: 100%;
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
  .sample :deep(.cw-value-trigger) { order: 1; min-height: 30px; }
  .sample :deep(.cw-value-display:not(.cw-long-value) .cw-value-trigger:not(.is-empty) .cw-reading) {
    font-size: 24px; font-weight: 600; line-height: 30px;
  }
  .sample :deep(.cw-reading small) { margin-inline-start: 3px; color: var(--sub); font-size: 12px; font-weight: 400; }
  .sample :deep(.cw-sample-bytes) {
    order: 2; display: flex; align-items: baseline; gap: 4px; padding: 0; border: 0;
    line-height: 18px;
  }
  .sample :deep(.cw-sample-label) { color: var(--sub); font-size: 12px; line-height: 18px; }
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
.dashboard:not(.side-by-side) .incidents { max-height: 340px; }
@container (max-width: 399px) {
  .incidents .incident { grid-template-columns: 28px minmax(0, 1fr) auto 12px; gap: 8px; }
  .incidents .incident-icon { width: 28px; height: 28px; }
}
.dashboard.side-by-side {
  grid-template-columns: minmax(0, 1fr) var(--issue-width);
  gap: var(--gap);
  .live { display: contents; }
  .section-head { grid-area: 1 / 1 / 2 / -1; margin-bottom: 0; }
  .point-grid { grid-area: 2 / 1; grid-template-rows: repeat(var(--rows), minmax(var(--card-height), auto)); }
  .empty-points { grid-area: 1 / 1 / -1 / -1; align-self: center; }
  .issues { grid-area: 2 / 2; contain: size; }
  .jtable-pagination { grid-column: 1; margin-top: 0; }
}
@container (max-width: 1120px) {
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
  .overview-title h2 { font-size: 21px; }
  .dashboard .section-head { gap: 8px; }
}
</style>
