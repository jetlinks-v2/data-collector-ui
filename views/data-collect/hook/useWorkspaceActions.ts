import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { onlyMessage } from '@jetlinks-web/utils'
import { useI18n } from 'vue-i18n'
import { enablePoints, disablePoints, deletePoints } from '../../../api/data-collect/collector'
import { batchTargets, pointBatchQuery, savedPointIds, type PointBatchAction } from '../../../utils/workspaceList'
import { stateValue } from '../../../types/workspace'
import { queryWorkspacePointTargets } from './useWorkspacePointPaging'
import type { useWorkspaceData } from './useWorkspaceData'

type PointTarget = Awaited<ReturnType<typeof queryWorkspacePointTargets>>[number]

/** Selection covers the filtered directory, independent of the virtual viewport or open editor. */
export function useWorkspaceActions(data: ReturnType<typeof useWorkspaceData>, hasDraft: Ref<boolean>, stateChanging: Ref<boolean>) {
  const { t } = useI18n()
  const keys = ref<string[]>([]), selecting = ref(false), busy = ref(false), feedback = ref(''), failed = ref(false)
  const resolving = ref(false), selected = shallowRef(new Map<string, PointTarget>())
  let resolveRevision = 0, resolveRequest: AbortController | undefined
  const ids = computed(() => savedPointIds(data.ordinaryPoints.value ? data.points.value : data.filteredPoints.value))
  const selectedTargets = computed(() => keys.value.flatMap(id => selected.value.has(id) ? [selected.value.get(id)!] : []))
  const state = computed(() => ({ selecting: selecting.value, keys: keys.value, total: data.ordinaryPoints.value ? data.pointTotal.value ?? 0 : ids.value.length, busy: stateChanging.value || busy.value || resolving.value || data.trialState.value.running || !!data.pointTrial?.singles.size, blocked: hasDraft.value, feedback: feedback.value, failed: failed.value }))
  function start() { if (!state.value.busy && !hasDraft.value && state.value.total) selecting.value = true }
  function clear() { if (data.ordinaryPoints.value ? !state.value.busy : !busy.value) { selecting.value = false; keys.value = []; selected.value = new Map(); feedback.value = '' } }
  function cancelResolution() { ++resolveRevision;resolveRequest?.abort();resolveRequest=undefined;resolving.value=false }
  function resetForQuery() {
    cancelResolution()
    if (!busy.value) { selecting.value=false;keys.value=[];selected.value=new Map();feedback.value='' }
  }
  function requireTarget(point: PointTarget): PointTarget {
    if (!point.id || !point.collectorId || !stateValue(point.state)) throw new Error(t('collectorWorkspace.loadFailed'))
    return point
  }
  function replaceSelection(rows: PointTarget[]) {
    const next = new Map(rows.map(point => [point.id, requireTarget(point)]))
    selected.value = next
    keys.value = [...next.keys()]
  }
  function check(value: string[]) {
    if (state.value.busy || !selecting.value) return
    const allowed = new Set(ids.value)
    if (data.ordinaryPoints.value) {
      try {
        const rows = [...new Set(value)].map(id => {
          const point = selected.value.get(id) || (allowed.has(id) ? data.pointsById.value.get(id) : undefined)
          if (!point) throw new Error(t('collectorWorkspace.loadFailed'))
          return requireTarget({ id: point.id, collectorId: point.collectorId, state: point.state, pointKey: point.pointKey })
        })
        replaceSelection(rows);failed.value=false;feedback.value=''
      } catch (cause) { failed.value=true;feedback.value=cause instanceof Error ? cause.message : String(cause) }
      return
    }
    keys.value = [...new Set(value)].filter(id => allowed.has(id)); feedback.value = ''
  }
  function toggle(id: string) { check(keys.value.includes(id) ? keys.value.filter(key => key !== id) : [...keys.value, id]) }
  async function all() {
    if (!data.ordinaryPoints.value) { check(keys.value.length === ids.value.length ? [] : ids.value);return }
    if (state.value.busy || !selecting.value) return
    if (keys.value.length === state.value.total) { replaceSelection([]);failed.value=false;feedback.value='';return }
    const identity=data.pointQuery.value, frozen=data.freezePointQuery()
    try {
      const rows=await resolveQueryTargets()
      if (!frozen || data.pointQuery.value !== identity || data.pointTotal.value !== frozen.total || !selecting.value) throw new Error(t('collectorWorkspace.loadFailed'))
      replaceSelection(rows);failed.value=false;feedback.value=''
    }
    catch (cause) { if (identity && data.pointQuery.value === identity) { failed.value=true;feedback.value=cause instanceof Error ? cause.message : String(cause) } }
  }
  watch([() => data.collector.value?.id, data.selectedChannelId], resetForQuery, {flush:'sync'})
  // Directory refresh and live sorting must not cancel an explicit selection session.
  // Removed points leave the selection; newly arriving points are never selected implicitly.
  watch(ids, value => {
    if (data.ordinaryPoints.value || busy.value || !selecting.value || !keys.value.length) return
    const allowed = new Set(value)
    // 删除确认绑定当前选区，实时数据刷新时保留成员未变的选区。
    const remaining = keys.value.filter(id => allowed.has(id))
    if (remaining.length !== keys.value.length) keys.value = remaining
  })
  watch([data.pointSort, data.pointState, data.pointSearch], resetForQuery, {flush:'sync'})
  watch(data.pointQuery, (value, previous) => { if (previous && value !== previous) cancelResolution() }, {flush:'sync'})
  onScopeDispose(cancelResolution)

  async function resolveQueryTargets(): Promise<PointTarget[]> {
    if (busy.value || resolving.value || hasDraft.value) throw new Error(t('collectorWorkspace.loadFailed'))
    const frozen=data.freezePointQuery(), identity=data.pointQuery.value, owner=data.collector.value?.id
    if (!frozen || !identity) throw new Error(t('collectorWorkspace.loadFailed'))
    const revision=++resolveRevision, request=new AbortController()
    resolveRequest=request;resolving.value=true
    try {
      const rows=await queryWorkspacePointTargets(frozen.terms, request.signal)
      if (request.signal.aborted || revision !== resolveRevision || !data.ordinaryPoints.value || data.pointQuery.value !== identity || data.pointQuery.value?.key !== frozen.key || data.pointTotal.value !== frozen.total || rows.length !== frozen.total) throw new Error(t('collectorWorkspace.loadFailed'))
      return rows.map(point=>{
        requireTarget(point)
        if (owner && point.collectorId !== owner) throw new Error(t('collectorWorkspace.loadFailed'))
        return point
      })
    } finally { if (resolveRequest === request) { resolveRequest=undefined;resolving.value=false } }
  }
  async function resolveIds(targetIds: string[], allowMissing=false): Promise<PointTarget[]> {
    const unique=[...new Set(targetIds)]
    if (!unique.length) return []
    const identity=data.pointQuery.value, owner=data.collector.value?.id
    if (!identity || !data.ordinaryPoints.value) throw new Error(t('collectorWorkspace.loadFailed'))
    const revision=++resolveRevision,request=new AbortController(), found=new Map<string,PointTarget>()
    resolveRequest=request;resolving.value=true
    try {
      for (let offset=0;offset<unique.length;offset+=100) {
        const chunk=unique.slice(offset,offset+100), allowed=new Set(chunk)
        const rows=await queryWorkspacePointTargets([...(owner ? [{column:'collectorId',value:owner}] : []),{column:'id',termType:'in',value:chunk}],request.signal)
        if (request.signal.aborted || revision !== resolveRevision || data.pointQuery.value !== identity || !data.ordinaryPoints.value) throw new Error(t('collectorWorkspace.loadFailed'))
        for (const row of rows) {
          requireTarget(row)
          if (!allowed.has(row.id) || found.has(row.id) || owner && row.collectorId !== owner) throw new Error(t('collectorWorkspace.loadFailed'))
          found.set(row.id,row)
        }
      }
      if (!allowMissing && found.size !== unique.length) throw new Error(t('collectorWorkspace.loadFailed'))
      return unique.flatMap(id=>found.has(id) ? [found.get(id)!] : [])
    } finally { if (resolveRequest === request) { resolveRequest=undefined;resolving.value=false } }
  }
  /** 编辑已选使用明确 ID；无选区时冻结同一服务端筛选范围。 */
  async function resolveBatchTargets(): Promise<PointTarget[]> {
    if (state.value.busy || hasDraft.value) throw new Error(t('collectorWorkspace.loadFailed'))
    if (data.ordinaryPoints.value) {
      const identity=data.pointQuery.value, selectedIds=[...keys.value], frozen=selectedIds.length ? undefined : data.freezePointQuery()
      const rows=selectedIds.length ? await resolveIds(selectedIds) : await resolveQueryTargets()
      if (!identity || data.pointQuery.value !== identity || selectedIds.length !== keys.value.length || selectedIds.some((id,index)=>id !== keys.value[index]) || frozen && data.pointTotal.value !== frozen.total) throw new Error(t('collectorWorkspace.loadFailed'))
      return rows
    }
    const targetIds=keys.value.length ? new Set(keys.value) : undefined
    return data.filteredPoints.value.filter(point=>!point.id.startsWith('_new:') && (!targetIds || targetIds.has(point.id)))
  }
  async function run(action: PointBatchAction, pointId?: string) {
    const collectorId = data.collector.value?.id
    if ((!collectorId && !data.pointScope.value) || state.value.busy || state.value.blocked) return
    const single = pointId !== undefined
    if (single && selecting.value) return
    const targetIds = single ? [pointId] : [...keys.value]
    if (!targetIds.length) return
    if (data.ordinaryPoints.value) { await runOrdinary(action, targetIds, single, collectorId);return }
    const targets = batchTargets(data.points.value, targetIds, action)
    if (!targets.length) { failed.value = false; feedback.value = t('collectorList.noChange'); return }
    busy.value = true; feedback.value = ''; failed.value = false
    try {
      if (action === 'read') {
        // The shared trial feedback owns progress, partial results, cancellation and errors.
        await data.trial(targets)
      } else {
        const response = await { enable: enablePoints, disable: disablePoints, delete: deletePoints }[action](
          collectorId ? pointBatchQuery(collectorId, targets)
            : { terms: [{ column: 'id', termType: 'in', value: targets }] }
        )
        if (!response.success) throw new Error(response.message || t('collectorWorkspace.saveFailed'))
        const count = Number(response.result)
        failed.value = count !== targets.length
        // 单点操作直接在原位切换启停按钮，异常仍沿用工具栏反馈。
        if (action === 'delete') {
          const message = t('collectorPointDelete.result', { count, total: targets.length })
          if (failed.value) feedback.value = message
          else if (!single) onlyMessage(message)
        } else if (!single || failed.value) {
          const key = failed.value ? 'collectorList.partial'
            : action === 'enable' ? 'collectorList.enabledDone' : 'collectorList.disabledDone'
          feedback.value = t(key, { count, total: targets.length })
        }
        // Refresh actual state even when fewer rows were changed; never invent per-row success.
        if (data.collector.value?.id === collectorId) await data.loadPoints()
        if (single) return
        if (!failed.value) keys.value = []
        else if (action === 'delete') {
          const remaining = new Set(ids.value)
          keys.value = keys.value.filter((id) => remaining.has(id))
        }
        if (action === 'delete' && !keys.value.length) selecting.value = false
      }
    } catch (cause) {
      failed.value = true
      feedback.value = cause instanceof Error ? cause.message : String(cause)
    } finally { busy.value = false }
  }
  async function runOrdinary(action: PointBatchAction, targetIds: string[], single: boolean, collectorId?: string) {
    const identity=data.pointQuery.value
    let refreshed=false, started=false, writeAccepted=false
    feedback.value='';failed.value=false
    try {
      const rows=await resolveIds(targetIds)
      if (!identity || data.pointQuery.value !== identity || busy.value || !single && (targetIds.length !== keys.value.length || targetIds.some((id,index)=>id !== keys.value[index]))) throw new Error(t('collectorWorkspace.loadFailed'))
      const targetState=action === 'enable' ? 'enabled' : 'disabled'
      const targets=rows.filter(point=>action === 'read' || action === 'delete' || stateValue(point.state) !== targetState)
      if (!targets.length) { feedback.value=t('collectorList.noChange');return }
      busy.value=true;started=true
      const ids=targets.map(point=>point.id)
      if (action === 'read') {
        if (collectorId) await data.trial(ids)
        else {
          const groups=new Map<string,string[]>()
          for (const point of targets) {
            const owner=point.collectorId!, group=groups.get(owner) || []
            group.push(point.id);groups.set(owner,group)
          }
          for (const [owner, group] of groups) {
            await data.pointTrial.run(owner, group)
            if (identity !== data.pointQuery.value || data.trialState.value.cancelled || data.trialState.value.error || data.trialState.value.completed !== group.length) break
          }
        }
        return
      }
      const response=await {enable:enablePoints,disable:disablePoints,delete:deletePoints}[action](
        collectorId ? pointBatchQuery(collectorId,ids) : {terms:[{column:'id',termType:'in',value:ids}]},
      )
      if (identity !== data.pointQuery.value) return
      if (!response.success) throw new Error(response.message || t('collectorWorkspace.saveFailed'))
      writeAccepted=true
      const count=Number(response.result)
      failed.value=count !== ids.length
      if (action === 'delete') {
        const message=t('collectorPointDelete.result',{count,total:ids.length})
        if (failed.value) feedback.value=message
        else if (!single) onlyMessage(message)
      } else if (!single || failed.value) {
        const key=failed.value ? 'collectorList.partial' : action === 'enable' ? 'collectorList.enabledDone' : 'collectorList.disabledDone'
        feedback.value=t(key,{count,total:ids.length})
      }
      if (!single && action === 'delete' && failed.value) {
        const remaining=await resolveIds(ids,true)
        if (identity !== data.pointQuery.value) return
        replaceSelection(remaining)
      }
      else if (!single && !failed.value) replaceSelection([])
      if (!single && action === 'delete' && !keys.value.length) selecting.value=false
      if (data.collector.value?.id === collectorId) { refreshed=true;await (action === 'delete' ? data.refreshPointsAfterWrite() : data.loadPoints()) }
    } catch (cause) {
      if (identity && data.pointQuery.value === identity) {
        failed.value=true;feedback.value=cause instanceof Error ? cause.message : String(cause)
        if (writeAccepted && data.collector.value?.id === collectorId) { refreshed=true;await (action === 'delete' ? data.refreshPointsAfterWrite() : data.loadPoints()) }
      }
    } finally {
      if (started) {
        busy.value=false
        if (identity !== data.pointQuery.value && !(refreshed && identity?.key === data.pointQuery.value?.key && data.collector.value?.id === collectorId)) resetForQuery()
      }
    }
  }
  return { state, busy:computed(()=>busy.value || resolving.value), selectedTargets, resolveBatchTargets, start, check, toggle, all, clear, run }
}
