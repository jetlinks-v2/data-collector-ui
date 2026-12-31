import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import type { CollectorObject, PointRow } from '../types/workspace'
import { workspaceObjectRuntime } from './workspaceObjectStatus'
import { objectDisplayState, objectTone, stateTone, stateValue } from '../types/workspace'

export type WorkspaceSort = 'newest' | 'name' | 'pointKey' | 'attention' | 'duration' | 'gap' | 'filtered' | 'favorite'
/** A query-time index contains scalar summaries, never the latest value or per-node metric trees. */
export interface WorkspaceRuntimeIndex { state: string; priority: number; attention?: boolean; duration?: number; gap?: number; filtered?: number }
const filterMetrics = ['filteredOutlierSamples', 'filteredUnchangedSamples', 'filteredDeadbandSamples', 'filteredConversionSamples']
export const pointAttentionMetrics = ['lastDataTime', 'scheduledHere', 'scheduledSamples', 'expectedIntervalMillis', 'scheduledAgeNanos']
export const pointIndexMetrics = ['lastCollectionTimeNanos', 'receivedAgeNanos', 'lastReceivedIntervalNanos', ...pointAttentionMetrics, ...filterMetrics]
export const collectorIndexMetrics = ['lastTaskTimeNanos', 'pending', ...filterMetrics]

/** 首帧到达前只识别已停用的点位。全量索引只取最后一次有效采样时间，不下载点值。 */
export function pointNeedsAttention(point: PointRow) {
  if (['disabled', 'paused', 'stopped'].includes(stateValue(point.state))) return true
  if (!point.runtime) return false
  if (objectTone(point) !== 'ok') return true
  const nodes = point.monitoring?.nodes || [point.runtime]
  if (!point.latest && !nodes.some(node => {
    const time = node.metrics?.values.lastDataTime
    return node.available && time?.available && time.value != null
  })) return true
  const cadence = point.monitoring?.cadence
  // 仅按周期采样判断超时，手动试读不会重置周期时间。
  return !!cadence && (!cadence.count || (cadence.ageNanos != null && Math.floor(cadence.ageNanos / 2_000_000) > cadence.expectedMillis))
}

export const runtimeSort = (sort: WorkspaceSort) => ['attention', 'duration', 'gap', 'filtered'].includes(sort)
export const runtimeFilter = (state: string) => !!state && !['enabled', 'disabled'].includes(state)

function matchesState(object:CollectorObject, state:string, index:Map<string,WorkspaceRuntimeIndex>) {
  if(!state || object.id.startsWith('_new:'))return true
  if(!runtimeFilter(state))return stateValue(object.state) === state
  const value=index.get(object.id)
  if(!value)return false
  if(state === 'attention')return value.attention ?? (value.priority <= 1)
  if(state === 'running')return ['running','recovered'].includes(value.state)
  if(state === 'protection')return ['open','retrying','halfOpen'].includes(value.state)
  return value.state === state
}

type WorkspaceMatch = (object: CollectorObject, address?: string) => boolean

/** 用组件的原始值做本地匹配，保留字面量 % 和反斜杠。组内先算 AND，再算 OR。 */
export function workspaceSearch(terms: ConditionFilterTerm[]): WorkspaceMatch | undefined {
  const groups: WorkspaceMatch[][] = []
  for (const term of terms) {
    let match: WorkspaceMatch | undefined
    if (term.terms?.length) {
      match = workspaceSearch(term.terms)
    } else {
      const column = term.column
      const text = String(term.value ?? '').trim()
      if (!text || !column) continue
      const lower = text.toLocaleLowerCase()
      const test = term.termType === 'eq'
        ? (value: unknown) => String(value ?? '') === text
        : (value: unknown) => String(value ?? '').toLocaleLowerCase().includes(lower)
      if (column === 'address') {
        match = (row, address = row.address) => test(address)
      } else if (column === 'name' || column === 'pointKey' || column === 'id') {
        match = row => test(row[column])
      }
    }
    if (!match) continue
    if (!groups.length || term.type === 'or') groups.push([])
    groups[groups.length - 1].push(match)
  }
  if (!groups.length) return
  return (row, address) => groups.some(group => group.every(match => match(row, address)))
}

/** 数量与实际筛选共用规则；目录尚未观测完整时不把未知数量显示为零。 */
export function workspaceStateCounts(objects:CollectorObject[],search:WorkspaceMatch | undefined,index:Map<string,WorkspaceRuntimeIndex>) {
  const rows=objects.filter(object=>!search || object.id.startsWith('_new:') || search(object))
  const counts:Record<string,number>={}
  const complete=rows.every(object=>object.id.startsWith('_new:') || index.has(object.id))
  for(const state of ['', 'enabled', 'disabled', ...(complete ? ['attention','running','protection','unavailable'] : [])]) {
    counts[state]=rows.reduce((count,object)=>count+Number(matchesState(object,state,index)),0)
  }
  return counts
}

export function workspaceRuntimeIndex(object: CollectorObject, kind: 'collector' | 'point' = 'collector'): WorkspaceRuntimeIndex {
  const monitoring = object.monitoring
  const interval = monitoring?.receivedIntervalNanos
  const age = monitoring?.receivedAgeNanos
  const expected = monitoring?.expectedIntervalMillis
  const counts = monitoring?.pointSummary?.states || {}
  const state = kind === 'point' ? stateValue(objectDisplayState(object)) : workspaceObjectRuntime(object)
  const tone = kind === 'point' ? objectTone(object) : stateTone(state)
  const inactive = ['disabled', 'stopped', 'paused'].includes(stateValue(object.state))
  const priority = inactive ? 4 : tone === 'bad' || Object.entries(counts).some(([state, count]) => count > 0 && ['collectionError', 'failed', 'open'].includes(state)) ? 0
    : tone === 'warn' || monitoring?.pending || monitoring?.pointSummary?.longGap ? 1 : tone === 'gray' ? 2 : 3
  return { state, priority, duration: monitoring?.durationNanos,
    attention: kind === 'point' ? pointNeedsAttention(object) : undefined,
    gap: expected && interval != null ? Math.max(interval, age || 0) / (expected * 1e6) : undefined, filtered: monitoring?.filteredTotal }
}

/** Missing runtime measurements sort last; IDs break ties without relying on database page boundaries. */
export function workspaceOrder(objects: CollectorObject[], sort: WorkspaceSort, search: WorkspaceMatch | undefined, state: string, index: Map<string, WorkspaceRuntimeIndex>, favorites?: ReadonlySet<string>): string[] {
  const visible = objects.filter(object => {
    if (object.id.startsWith('_new:')) return true
    return (!search || search(object)) && matchesState(object,state,index)
  })
  const numeric = (a: number | undefined, b: number | undefined, ascending = false) => a == null ? b == null ? 0 : 1 : b == null ? -1 : ascending ? a - b : b - a
  return visible.sort((a, b) => {
    if (a.id.startsWith('_new:') !== b.id.startsWith('_new:')) return a.id.startsWith('_new:') ? -1 : 1
    if (sort === 'favorite') {
      const pinned = Number(!!favorites?.has(b.id)) - Number(!!favorites?.has(a.id))
      return pinned || Number(b.createTime || 0) - Number(a.createTime || 0) || a.id.localeCompare(b.id)
    }
    const left = index.get(a.id), right = index.get(b.id)
    const compared = sort === 'attention' ? numeric(left?.priority, right?.priority, true)
      : runtimeSort(sort) ? numeric(left?.[sort as 'duration' | 'gap' | 'filtered'], right?.[sort as 'duration' | 'gap' | 'filtered'])
      : sort === 'newest' ? Number(b.createTime || 0) - Number(a.createTime || 0)
      : String(sort === 'pointKey' ? a.pointKey || '' : a.name).localeCompare(String(sort === 'pointKey' ? b.pointKey || '' : b.name), undefined, { numeric: true })
    return compared || a.id.localeCompare(b.id)
  }).map(object => object.id)
}
export type PointBatchAction = 'enable' | 'disable' | 'read' | 'delete'
export interface PointSelection {
  selecting: boolean
  keys: string[]
  total: number
  busy: boolean
  blocked: boolean
  feedback: string
  failed: boolean
}

/** Sort the whole query, with a unique tie-breaker for rows created together. */
export function workspaceSorts(sort: Exclude<WorkspaceSort, 'favorite'>) {
  return [{ name: sort === 'newest' ? 'createTime' : sort, order: sort === 'newest' ? 'desc' : 'asc' }, { name: 'id', order: 'asc' }]
}

export function savedPointIds(points: PointRow[]) {
  return points.filter(point => !point.id.startsWith('_new:')).map(point => point.id)
}

export function batchTargets(points: PointRow[], keys: string[], action: PointBatchAction) {
  const checked = new Set(keys)
  const targetState = action === 'enable' ? 'enabled' : 'disabled'
  return points
    .filter(
      (point) =>
        checked.has(point.id) &&
        !point.id.startsWith('_new:') &&
        (action === 'read' || action === 'delete' || stateValue(point.state) !== targetState)
    )
    .map((point) => point.id)
}

/** Never submit an empty query: it could change every point. */
export function pointBatchQuery(collectorId: string, ids: string[]) {
  if (!collectorId || !ids.length) throw new Error('A collector and point IDs are required')
  return { terms: [{ column: 'collectorId', value: collectorId }, { column: 'id', termType: 'in', value: ids }] }
}
