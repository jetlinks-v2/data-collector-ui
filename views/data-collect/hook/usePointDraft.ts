import { computed, onBeforeUnmount, reactive, ref, shallowReactive, shallowRef, watch, type Ref } from 'vue'
import { cloneDeep, isEqual } from 'lodash-es'
import { useI18n } from 'vue-i18n'
import { onlyMessage } from '@jetlinks-web/utils'
import { updatePoint, savePoint } from '../../../api/data-collect/collector'
import type { CollectorObject, PointRow } from '../../../types/workspace'
import { accessValues, stateValue } from '../../../types/workspace'
import { processingPending } from '../../../utils/processingDraft'

/** Keep only edited drafts; a clean selected row does not leave a permanent cached form. */
export function usePointDraft(point: Ref<PointRow | undefined>, collector: Ref<CollectorObject | undefined>, saved: (oldId: string, value: PointRow, sourceChanged: boolean) => Promise<void>) {
  const { t } = useI18n()
  function editable(value: PointRow): CollectorObject {
    const result = cloneDeep(value)
    // 展示地址由协议解析，保存后以目录回查结果为准，避免下次改名时带回旧地址。
    delete result.address
    delete result.latest
    delete result.runtime
    delete result.monitoring
    delete result.metadata
    result.accessModes = accessValues(result)
    result.features = (result.features || []).map(stateValue)
    result.configuration ||= {}; result.managedConfiguration ||= {}
    return result
  }
  type Draft = {
    model: CollectorObject
    baseline: CollectorObject
    pending?: Promise<void>
    error: string
  }
  const drafts = shallowReactive(new Map<string, Draft>())
  const active = shallowRef<Draft>()
  const model = computed(() => active.value?.model)
  const changed = (draft: Draft) => !isEqual(draft.model, draft.baseline) || processingPending(draft.model)
  const dirty = computed(() => !!active.value && changed(active.value))
  const saving = computed(() => !!active.value?.pending)
  const error = computed(() => dirty.value ? active.value?.error || '' : '')
  const revision = ref(0)
  const hasChanges = computed(() => dirty.value || saving.value || drafts.size > 0)
  const currentDrafts = computed(() => {
    const id = collector.value?.id
    // 全部点位包含各采集器已保存的点位，未创建的草稿只保留在所属采集器。
    const inScope = (draft: Draft) => id ? draft.model.collectorId === id : !draft.model.id.startsWith('_new:')
    const items = [...drafts.values()].filter(inScope)
    if ((dirty.value || saving.value) && active.value && inScope(active.value)) items.unshift(active.value)
    return items.map(({ model, baseline }) => ({ id: model.id, name: model.name || baseline.name, pointKey: model.pointKey }))
  })
  const hasCurrentChanges = computed(() => currentDrafts.value.length > 0)
  watch([() => point.value?.id, () => stateValue(point.value?.state)], () => {
    const value = point.value
    if (active.value && (dirty.value || saving.value)) drafts.set(active.value.model.id, active.value)
    const draft = value && drafts.get(value.id)
    if (value) drafts.delete(value.id)
    active.value = value ? draft || shallowReactive({
      model: reactive(editable(value)),
      baseline: editable(value),
      error: ''
    }) : undefined
  }, { immediate: true })
  function restore() {
    const draft = active.value
    if (!draft || draft.pending) return
    draft.model = reactive(cloneDeep(draft.baseline))
    draft.error = ''
    ++revision.value
  }
  function discardNew(id: string) {
    drafts.delete(id)
    if (model.value?.id === id) active.value = undefined
  }
  async function apply(validate: () => Promise<unknown>, isCurrent?: () => boolean) {
    const draft = active.value
    if (!draft) return
    const creating = draft.model.id.startsWith('_new:')
    if (creating && draft.pending) return
    draft.error = ''
    const payload = cloneDeep(draft.model)
    delete (payload as PointRow).latest
    // 立即用当前表单校验，同一点位按提交顺序写入。校验期间继续输入的内容留到下一次编辑完成。
    const pending = persist(draft, payload, creating, validate, isCurrent)
    draft.pending = pending
    await pending
    if (draft.pending !== pending) return
    draft.pending = undefined
    if (drafts.get(payload.id) === draft && !changed(draft)) drafts.delete(payload.id)
  }
  async function persist(draft: Draft, payload: CollectorObject, creating: boolean, validate: () => Promise<unknown>, isCurrent?: () => boolean) {
    try {
      const [validation] = await Promise.allSettled([validate(), draft.pending])
      // 同一解码器重选后，快照可能相同，校验用的查询已失效。
      if (isCurrent && !isCurrent()) return
      if (creating ? payload.managedConfiguration?.codec !== draft.model.managedConfiguration?.codec
        : !isEqual(payload, draft.model)) return
      if (validation.status === 'rejected') throw validation.reason
      if (!creating && isEqual(payload, draft.baseline)) return
      const response = creating
        ? await savePoint({ ...payload, id: undefined })
        : await updatePoint(payload.id, payload)
      if (!response.success) throw new Error(response.message || t('collectorWorkspace.saveFailed'))
      // 只确认这次发送的快照，保留请求期间用户在表单里的新输入。
      const sourceChanged = !creating && !isEqual(payload.configuration, draft.baseline.configuration)
      draft.baseline = payload
      draft.error = ''
      const entity = { ...payload, ...(response.result && typeof response.result === 'object' ? response.result : {}) }
      await saved(payload.id, entity, sourceChanged)
      if (creating) onlyMessage(t('collectorWorkspace.saved'))
    } catch (cause) {
      if (isEqual(payload, draft.model)) {
        draft.error = cause instanceof Error ? cause.message : t('collectorWorkspace.saveFailed')
      }
    }
  }
  function add() {
    const current = collector.value
    if (!current) return
    const template = cloneDeep(current.configuration?.template || {})
    const value: PointRow = {
      ...template,
      id: `_new:${Date.now()}`,
      name: '',
      provider: current.provider,
      collectorId: current.id,
      channelId: current.channelId,
      configuration: template.configuration || {},
      interval: template.interval ?? 1000,
      accessModes: template.accessModes || ['read'],
      features: template.features || [],
      managedConfiguration: template.managedConfiguration || {}
    }
    // A new draft is supplied by the workspace as the selected row; it never starts collection automatically.
    return value
  }
  const preventLoss = (event: BeforeUnloadEvent) => { if (hasChanges.value) { event.preventDefault(); event.returnValue = '' } }
  window.addEventListener('beforeunload', preventLoss)
  onBeforeUnmount(() => window.removeEventListener('beforeunload', preventLoss))
  const pointDraft = (id: string) => model.value?.id === id ? model.value : drafts.get(id)?.model
  const hasPointDraft = (id: string) => drafts.has(id) || (model.value?.id === id && (dirty.value || saving.value))
  return {
    model,
    dirty,
    hasChanges,
    currentDrafts,
    hasCurrentChanges,
    pointDraft,
    hasPointDraft,
    saving,
    error,
    revision,
    restore,
    discardNew,
    apply,
    add
  }
}
