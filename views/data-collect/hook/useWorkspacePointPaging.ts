import { onScopeDispose, ref, shallowReactive, shallowRef, type Ref } from 'vue'
import { request } from '@jetlinks-web/core'
import type { AxiosResponseRewrite } from '@jetlinks-web/types'
import type { Page } from '../../../api/data-collect/workspace'
import { queryPointCount } from '../../../api/data-collect/collector'
import type { PointRow } from '../../../types/workspace'
import { buildQueryFilter, type ConditionFilterField, type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'

type PointFields = Pick<PointRow, 'id' | 'accessModes' | 'features'>
type PointTarget = Pick<PointRow, 'id' | 'collectorId' | 'state' | 'pointKey'>

const pointSearchFields: ConditionFilterField[] = ['name', 'pointKey'].map(dataIndex => ({
  dataIndex, title: dataIndex,
  search: { type: 'string', defaultTermType: 'like', termTypeOptions: ['like', 'eq'] },
}))

export function supportsOrdinaryPointSearch(terms: ConditionFilterTerm[]): boolean {
  return terms.every(term => term.terms?.length ? supportsOrdinaryPointSearch(term.terms)
    : !term.column || ['name', 'pointKey'].includes(term.column) && (!term.termType || ['like', 'eq'].includes(term.termType)))
}

/** 普通搜索组合整体与采集器及保存状态相交。 */
export function ordinaryPointTerms(search: ConditionFilterTerm[], collectorId?: string, state = ''): object[] {
  if (!supportsOrdinaryPointSearch(search) || state && !['enabled', 'disabled'].includes(state)) {
    throw new Error('Unsupported ordinary point query')
  }
  const encodeSearch = (terms: ConditionFilterTerm[]): ConditionFilterTerm[] => terms.flatMap(term => {
    if (term.terms?.length) {
      const children = encodeSearch(term.terms)
      return children.length ? [{ ...term, terms: children }] : []
    }
    if (!term.column) return []
    const value = String(term.value ?? '').trim()
    if (!value) return []
    return [{ ...term, value, termType: term.termType === 'eq' ? 'eq' : 'like$ignoreCase$literal$startWith$endWith' }]
  })
  const searchTerms = buildQueryFilter(encodeSearch(search), pointSearchFields).terms
  return [
    ...(searchTerms.length ? [{ terms: searchTerms }] : []),
    ...(collectorId ? [{ column: 'collectorId', value: collectorId }] : []),
    ...(['enabled', 'disabled'].includes(state) ? [{ column: 'state', value: state }] : []),
  ]
}

/** 显式批量操作读取冻结范围，完整读取前不返回目标。 */
export async function queryWorkspacePointTargets(queryTerms: object[], signal: AbortSignal): Promise<PointTarget[]> {
  const terms = JSON.parse(JSON.stringify(queryTerms))
  const rows: PointTarget[] = [], ids = new Set<string>()
  let total: number | undefined
  for (let pageIndex = 0; total === undefined || rows.length < total; pageIndex++) {
    const response: AxiosResponseRewrite<Page<PointTarget>> = await request.post('/data-collect/point/_query', {
      paging: true, pageIndex, pageSize: 100, terms,
      includes: ['id', 'collectorId', 'state', 'pointKey'],
      sorts: [{ name: 'id', order: 'asc' }],
    }, { signal })
    if (!response.success || !response.result) throw new Error(response.message || 'Failed to load point targets')
    if (!Number.isSafeInteger(response.result.total) || response.result.total < 0) throw new Error('Invalid point target total')
    if (total === undefined) total = response.result.total
    else if (total !== response.result.total) throw new Error('Point target range changed while loading')
    const page = response.result.data || []
    if (!page.length && rows.length < total) throw new Error('Point target range is incomplete')
    for (const point of page) {
      if (!point.id || ids.has(point.id)) throw new Error('Point target range changed while loading')
      ids.add(point.id)
      rows.push(point)
    }
    if (rows.length > total) throw new Error('Point target range changed while loading')
  }
  return rows
}

/** 点位分页读取器：查询范围由工作区确定，目录转换只处理当前页的 ID。 */
export function useWorkspacePointPaging(rows: Ref<PointRow[]>) {
  const total = ref<number>(), loading = ref(false)
  const error = shallowRef<unknown>(), hasMore = ref(false)
  let generation = 0, terms: object[] = [], favoriteIds: string[] = []
  let cursor = { pinned: false, pageIndex: 0, done: false, remaining: [] as PointFields[] }
  let controller: AbortController | undefined
  const pageSize = 100

  function cancel() {
    ++generation
    controller?.abort()
    controller = undefined
    loading.value = false
    hasMore.value = false
    total.value = undefined
    error.value = undefined
  }

  async function next() {
    if (loading.value || !hasMore.value || error.value) return
    const revision = generation, queryTerms = terms, idsToPin = favoriteIds
    let { pinned, pageIndex, done, remaining } = cursor
    let nextTotal = total.value
    const current = new AbortController()
    controller = current
    loading.value = true
    error.value = undefined
    try {
      // 两段各自分页。暂存交界余量，目录转换成功后才提交游标。
      const readPage = async () => {
        while (remaining.length < pageSize && !done) {
          const segmentTerms = idsToPin.length
            ? [...(queryTerms.length ? [{ terms: queryTerms }] : []), { column: 'id', termType: pinned ? 'in' : 'nin', value: idsToPin, type: 'and' }]
            : queryTerms
          const page: AxiosResponseRewrite<Page<PointFields>> = await request.post('/data-collect/point/_query', {
            paging: true, pageIndex, pageSize, terms: segmentTerms, includes: ['id', 'accessModes', 'features'],
            sorts: [{ name: 'createTime', order: 'desc' }, { name: 'id', order: 'asc' }],
          }, { signal: current.signal })
          if (revision !== generation) return
          if (!page.success || !page.result) {
            throw new Error('message' in page && typeof page.message === 'string' ? page.message : 'Failed to load points')
          }
          const { total: segmentTotal, data } = page.result
          if (!Number.isSafeInteger(segmentTotal) || segmentTotal < 0) throw new Error('Invalid point page total')
          const fields = data || []
          if (fields.length > pageSize) throw new Error('Point page exceeds its limit')
          if (fields.length < Math.min(pageSize, segmentTotal - pageIndex * pageSize)) throw new Error('Point page is incomplete')
          if (!idsToPin.length) nextTotal = segmentTotal
          remaining = remaining.concat(fields)
          if (++pageIndex * pageSize >= segmentTotal) {
            if (pinned) { pinned = false; pageIndex = 0 }
            else done = true
          }
        }
      }
      if (idsToPin.length && nextTotal === undefined) {
        const [, count] = await Promise.all([readPage(), queryPointCount({ terms: queryTerms }, current.signal)])
        if (revision !== generation) return
        if (!count.success || !Number.isSafeInteger(count.result) || count.result < 0) throw new Error(count.message || 'Failed to count points')
        nextTotal = count.result
      } else await readPage()
      if (revision !== generation) return
      // 目录接口可乱序返回，由实体查询顺序确定展示顺序。
      const fields = remaining.slice(0, pageSize)
      const ids = fields.map(point => point.id)
      if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error('Invalid point page')
      let directory: PointRow[] = []
      if (ids.length) {
        const response: AxiosResponseRewrite<PointRow[]> = await request.post('/data-collect/point/directory/_query/no-paging', {
          paging: false, terms: [...(queryTerms.length ? [{ terms: queryTerms }] : []), { column: 'id', termType: 'in', value: ids }],
        }, { signal: current.signal })
        if (revision !== generation) return
        if (!response.success || !response.result) throw new Error(response.message || 'Failed to load point directory')
        const byId = new Map(response.result.map(point => [point.id, point]))
        if (response.result.length !== ids.length || byId.size !== ids.length) throw new Error('Point directory changed while loading the page')
        directory = fields.map(point => {
          const row = byId.get(point.id)
          if (!row) throw new Error('Point directory changed while loading the page')
          return shallowReactive({ ...row, accessModes: point.accessModes, features: point.features })
        })
      }
      const seen = new Set(rows.value.map(point => point.id))
      const appended: PointRow[] = []
      for (const point of directory) {
        if (seen.has(point.id)) continue
        seen.add(point.id)
        appended.push(point)
      }
      rows.value = [...rows.value, ...appended]
      cursor = { pinned, pageIndex, done, remaining: remaining.slice(pageSize) }
      total.value = nextTotal
      hasMore.value = !done || cursor.remaining.length > 0
    } catch (cause) {
      current.abort()
      if (revision === generation) error.value = cause
    } finally {
      if (revision === generation) {
        loading.value = false
        controller = undefined
      }
    }
  }

  function reset(queryTerms: object[], drafts: PointRow[] = [], pinnedIds: string[] = []) {
    cancel()
    terms = JSON.parse(JSON.stringify(queryTerms))
    favoriteIds = [...pinnedIds]
    cursor = { pinned: favoriteIds.length > 0, pageIndex: 0, done: false, remaining: [] }
    rows.value = [...drafts]
    total.value = undefined
    error.value = undefined
    hasMore.value = true
    return next()
  }

  function retry() {
    if (loading.value || !error.value) return
    error.value = undefined
    return next()
  }

  onScopeDispose(cancel)
  return { rows, total, loading, error, hasMore, reset, next, retry, cancel }
}
