import { computed, ref, watch, type Ref } from 'vue'
import { onlyMessage } from '@jetlinks-web/utils'
import { useI18n } from 'vue-i18n'
import { enablePoints, disablePoints, deletePoints } from '../../../api/data-collect/collector'
import { batchTargets, pointBatchQuery, savedPointIds, type PointBatchAction } from '../../../utils/workspaceList'
import type { useWorkspaceData } from './useWorkspaceData'

/** Selection covers the filtered directory, independent of the virtual viewport or open editor. */
export function useWorkspaceActions(data: ReturnType<typeof useWorkspaceData>, hasDraft: Ref<boolean>) {
  const { t } = useI18n()
  const keys = ref<string[]>([]), selecting = ref(false), busy = ref(false), feedback = ref(''), failed = ref(false)
  const ids = computed(() => savedPointIds(data.filteredPoints.value))
  const state = computed(() => ({ selecting: selecting.value, keys: keys.value, total: ids.value.length, busy: busy.value || data.trialState.value.running || !!data.pointTrial?.singles.size, blocked: hasDraft.value, feedback: feedback.value, failed: failed.value }))
  function start() { if (!busy.value && !hasDraft.value && ids.value.length) selecting.value = true }
  function clear() { if (!busy.value) { selecting.value = false; keys.value = []; feedback.value = '' } }
  function check(value: string[]) {
    if (busy.value || !selecting.value) return
    const allowed = new Set(ids.value)
    keys.value = [...new Set(value)].filter(id => allowed.has(id)); feedback.value = ''
  }
  function toggle(id: string) { check(keys.value.includes(id) ? keys.value.filter(key => key !== id) : [...keys.value, id]) }
  function all() { check(keys.value.length === ids.value.length ? [] : ids.value) }
  watch(() => data.collector.value?.id, clear)
  // Directory refresh and live sorting must not cancel an explicit selection session.
  // Removed points leave the selection; newly arriving points are never selected implicitly.
  watch(ids, value => {
    if (busy.value || !selecting.value || !keys.value.length) return
    const allowed = new Set(value)
    // 删除确认绑定当前选区，实时数据刷新时保留成员未变的选区。
    const remaining = keys.value.filter(id => allowed.has(id))
    if (remaining.length !== keys.value.length) keys.value = remaining
  })
  watch([data.pointSort, data.pointState, data.pointSearch], clear)
  async function run(action: PointBatchAction, pointId?: string) {
    const collectorId = data.collector.value?.id
    if ((!collectorId && !data.pointScope.value) || state.value.busy || state.value.blocked) return
    const single = pointId !== undefined
    if (single && selecting.value) return
    const targetIds = single ? [pointId] : keys.value
    if (!targetIds.length) return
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
  return { state, busy, start, check, toggle, all, clear, run }
}
