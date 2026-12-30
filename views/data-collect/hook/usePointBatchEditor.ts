import { computed, ref, watch, type Ref } from 'vue'
import { cloneDeep } from 'lodash-es'
import { useI18n } from 'vue-i18n'
import { queryPointNoPaging, savePointBatch, batchDeletePoint, queryPointMetadata } from '../../../api/data-collect/collector'
import { listWorkspacePoints } from '../../../api/data-collect/workspace'
import { batchRow, batchIssues, changedBatchRow, mergeBatchPoint, newBatchPoint } from '../../../utils/pointBatchDraft'
import { mapPointClipboard, normalizeClipboardValue } from '../../../utils/pointBatchClipboard'
import { workspaceSearch } from '../../../utils/workspaceList'
import { batchFilterActive, emptyBatchFilters, matchesBatchFilters } from '../../../utils/pointBatchFilter'
import { pointBatchGridColumns } from '../../../utils/pointBatchColumns'
import { finishPointBatchRow, setPointBatchCell } from '../../../utils/pointBatchCell'
import type { CollectorObject, PointRow } from '../../../types/workspace'
import type { BatchCellKey, BatchFilterColumn, PointBatchAdapter, PointBatchFilters, PointBatchRange, PointBatchRow } from '../../../types/pointBatch'
import { useBatchDraftStorage } from './useBatchDraftStorage'
import { usePointCodecs } from './usePointCodecs'
import { queryWorkspacePointTargets } from './useWorkspacePointPaging'

/** A local configuration workspace; only confirmSave crosses the persistence boundary. */
export function usePointBatchEditor(collector: Ref<CollectorObject | undefined>, directory: Ref<PointRow[]>, adapter: Ref<PointBatchAdapter | undefined>, saved: () => Promise<unknown>) {
  const { t, te } = useI18n(), open = ref(false), loading = ref(false), saving = ref(false), error = ref('')
  const rows = ref<PointBatchRow[]>([]), selected = ref<string[]>([]), accessModes = ref<string[]>(['read'])
  const keyIndex = ref<Pick<PointRow, 'id' | 'pointKey'>[]>([]), ready = ref(false)
  const commitInput = ref<() => void>()
  const filters = ref(emptyBatchFilters()), filterRevision = ref(0), notice = ref('')
  const hiddenColumns = ref<BatchCellKey[]>([]), scopeLabel = ref('')
  const columns=computed(()=>{
    const points=rows.value.length?rows.value.map(row=>row.point):collector.value?[newBatchPoint(collector.value,'')]:[]
    return pointBatchGridColumns(adapter.value,t,!points.length || points.some(point=>!adapter.value?.isAutoCodec?.(point)))
  })
  const filterColumns: BatchFilterColumn[] = ['identity', 'address', 'codec', 'byteLayout', 'accessModes', 'interval']
  const displayColumns = computed(() => columns.value.filter(column => ['name','pointKey'].includes(column.key) || !hiddenColumns.value.includes(column.key)))
  function toggleColumn(key: BatchCellKey) { commitInput.value?.(); hiddenColumns.value = hiddenColumns.value.includes(key) ? hiddenColumns.value.filter(value => value !== key) : [...hiddenColumns.value, key] }
  const search = computed(() => workspaceSearch(filters.value.search))
  const filtered = computed(() => !!search.value || filters.value.review !== 'all' || filterColumns.some(column => batchFilterActive(filters.value, column)) || Object.values(filters.value.plugins).some(value=>!!value.trim()))
  const visibleRows = computed(() => filtered.value ? rows.value.filter(row => (filters.value.review !== 'changed' || changedBatchRow(row)) && (filters.value.review !== 'issues' || !!issues.value.get(row.key)?.length) && matchesBatchFilters(row, filters.value, search.value, adapter.value)) : rows.value)
  function updateFilters(patch: Partial<PointBatchFilters>) { commitInput.value?.(); filters.value = { ...filters.value, ...patch, plugins:{...filters.value.plugins,...patch.plugins} }; selected.value = []; notice.value = ''; ++filterRevision.value }
  function clearFilters() { commitInput.value?.();filters.value=emptyBatchFilters();selected.value=[];notice.value='';++filterRevision.value }
  function clearFilter(column: BatchFilterColumn) {
    updateFilters(column.startsWith('plugin:')?{plugins:{[column.slice(7)]:''}}:column === 'codec' ? {codecs:[]} : column === 'accessModes' ? {accessModes:[]} : column === 'interval' ? {minimum:undefined,maximum:undefined} : {[column]:''})
  }
  const storage = useBatchDraftStorage(collector, rows, computed(() => open.value && !loading.value))
  const codecCatalog = usePointCodecs(ref({}))
  const issues = computed(() => batchIssues(rows.value, keyIndex.value, adapter.value))
  const dirty = computed(() => rows.value.some(changedBatchRow))
  const counts = computed(() => ({ added: rows.value.filter(row => !row.baseline).length, modified: rows.value.filter(row => row.baseline && !row.deleted && changedBatchRow(row)).length, deleted: rows.value.filter(row => row.deleted).length, errors: [...issues.value.values()].filter(values => values.length).length }))
  let revision = 0, capabilitiesLoaded = false, localValidationFailure=false
  let prepareRequest: AbortController | undefined
  const cellVersions = new Map<string, number>(),
    validations = new Map<Promise<void>, PointBatchRow>()
  const message = (cause: unknown) => {
    const key = cause instanceof Error ? cause.message : String(cause)
    if (key === 'keyRequired') return t('collectorBatchKeyRequired')
    if(key==='objectClipboard')return t('collectorBatchObjectClipboard')
    if(key==='invalidByteLayout')return t('collectorBatchInvalidByteLayout')
    if(['invalidNumbering','templateMissing'].includes(key))return t(`collectorBatchEfficiency.${key}`)
    if (['clipboardPermission', 'importFormat', 'importColumns'].includes(key)) return t(`collectorBatchFiles.${key}`)
    const translation = `collectorBatch.${key}`
    return te(translation) ? t(translation) : key
  }
  function trackValidation(row:PointBatchRow,key:BatchCellKey,promise:Promise<unknown>) {
    const identity=`${row.key}:${key}`,version=cellVersions.get(identity)
    const current=()=>rows.value.includes(row) && !row.deleted && cellVersions.get(identity)===version
    const pending=promise.then(()=>{if(current() && row.ruleErrors)delete row.ruleErrors[key]},cause=>{
      if(!current())return
      const text=cause?.errorFields?.flatMap((field:{errors?:string[]})=>field.errors || [])[0] || (cause instanceof Error?cause.message:String(cause))
      ;(row.ruleErrors ||= {})[key]=text
    }).finally(()=>validations.delete(pending))
    validations.set(pending, row)
  }
  const parseClipboard=(text:string,start:BatchCellKey='name',allColumns=false)=>mapPointClipboard(text,start,columns.value,allColumns ? columns.value : displayColumns.value)
  async function loadCapabilities(point?: PointRow) {
    if (!point || capabilitiesLoaded) return
    capabilitiesLoaded = true
    const token = revision
    try {
      const response = await queryPointMetadata(point.provider, { configuration: point.configuration })
      if (token !== revision) return
      if (response.success && Array.isArray(response.result?.accessModes)) accessModes.value = response.result.accessModes.map((mode: {value:string}) => mode.value)
      else capabilitiesLoaded = false
    } catch { if (token === revision) capabilitiesLoaded = false }
  }
  async function fetchRows(ids: string[], token?: number): Promise<PointRow[]> {
    const current = collector.value
    if (!current || !ids.length) return []
    const result: PointRow[] = []
    for (let offset = 0; offset < ids.length; offset += 100) {
      if (token !== undefined && token !== revision) throw new Error(t('collectorWorkspace.loadFailed'))
      const response = await queryPointNoPaging({ paging: false, terms: [{ column: 'collectorId', value: current.id }, { column: 'id', termType: 'in', value: ids.slice(offset, offset + 100) }] })
      if (!response.success) throw new Error(response.message || t('collectorWorkspace.loadFailed'))
      result.push(...response.result || [])
    }
    return result
  }
  async function start(ids: string[] = directory.value.filter(point => !point.id.startsWith('_new:')).map(point => point.id), label = '', completeDirectory?: PointRow[]) {
    if (saving.value || !collector.value) return
    prepareRequest?.abort()
    const request = new AbortController()
    prepareRequest = request
    const token = ++revision
    scopeLabel.value = label
    cellVersions.clear();validations.clear();localValidationFailure=false
    capabilitiesLoaded = false
    loading.value = true; ready.value = false; keyIndex.value = []; error.value = ''; selected.value = []; rows.value = []; filters.value = emptyBatchFilters(); notice.value = ''; ++filterRevision.value
    const retained = storage.restore()
    // 删除标记可恢复，上一次提交的错误不是本次删除的结果。
    for (const row of retained) if (row.deleted) row.saveError = undefined
    open.value = true
    try {
      const owner = collector.value.id
      const targetIds = [...new Set([...ids, ...retained.filter(row => row.baseline).map(row => row.point.id)])]
      const targetSet = new Set(targetIds)
      const existing = await fetchRows(targetIds, token)
      if (existing.length !== targetIds.length || new Set(existing.map(point => point.id)).size !== targetIds.length || existing.some(point => !targetSet.has(point.id))) throw new Error(t('collectorWorkspace.loadFailed'))
      const summaries = new Map<string, PointRow>(completeDirectory?.map(point => [point.id, point]) || [])
      for (let offset = 0; !completeDirectory && offset < targetIds.length; offset += 100) {
        if (token !== revision) return
        const chunk = targetIds.slice(offset, offset + 100)
        const response = await listWorkspacePoints({ terms: [{ column: 'collectorId', value: owner }, { column: 'id', termType: 'in', value: chunk }] })
        if (!response.success || response.result?.length !== chunk.length) throw new Error(t('collectorWorkspace.loadFailed'))
        for (const point of response.result) summaries.set(point.id, point)
        if (chunk.some(id => !summaries.has(id))) throw new Error(t('collectorWorkspace.loadFailed'))
      }
      if (token !== revision) return
      const keys = completeDirectory || await queryWorkspacePointTargets([{ column: 'collectorId', value: owner }], request.signal)
      if (token !== revision) return
      const drafts = new Map(retained.map(row => [row.point.id, row]))
      rows.value = existing.map(point => drafts.get(point.id) || batchRow({ ...point, address: summaries.get(point.id)?.address || point.address }, adapter.value))
      const present = new Set(existing.map(point => point.id))
      rows.value.push(...retained.filter(row => !present.has(row.point.id)))
      keyIndex.value = keys
      ready.value = true
      accessModes.value = [...new Set(rows.value.flatMap(row => row.point.accessModes?.map(mode => typeof mode === 'string' ? mode : mode.value) || ['read']))]
      if (!accessModes.value.length) accessModes.value = ['read']
      void loadCapabilities(rows.value[0]?.point)
    } catch (cause) { if (token === revision) { rows.value = retained; error.value = message(cause) } }
    finally { if (prepareRequest === request) prepareRequest = undefined; if (token === revision) loading.value = false }
  }
  function close() { if (!saving.value) { commitInput.value?.(); storage.flush(); open.value = false; ++revision; prepareRequest?.abort(); loading.value = false; ready.value = false } }
  function id() {
    // 内网 HTTP 也可用的随机源；保持原有不带连字符的 UUID v4 格式。
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  function add() {
    if (!collector.value || saving.value) return
    const row = batchRow(newBatchPoint(collector.value, id()), adapter.value, false)
    finishPointBatchRow(row,[],adapter.value);rows.value.push(row); return rows.value[rows.value.length-1]
  }
  function change(row: PointBatchRow, field: BatchCellKey, value: unknown, deferOptions=false) {
    if (row.deleted || saving.value) return
    const identity=`${row.key}:${field}`;cellVersions.set(identity,(cellVersions.get(identity) || 0)+1)
    setPointBatchCell(row,field,value,rows.value.indexOf(row),adapter.value,deferOptions)
    if(!deferOptions)finishPointBatchRow(row,[],adapter.value)
  }
  function fill(field: BatchCellKey, value: unknown) {
    if (!selected.value.length) return
    const keys = new Set(selected.value)
    for (const row of visibleRows.value) if (keys.has(row.key)) change(row, field, value)
  }
  function toggle(key: string) { if (visibleRows.value.some(row => row.key === key)) selected.value = selected.value.includes(key) ? selected.value.filter(value => value !== key) : [...selected.value, key] }
  function toggleAll() { const keys = new Set(selected.value); selected.value = visibleRows.value.every(row => keys.has(row.key)) ? [] : visibleRows.value.map(row => row.key) }
  /** New rows are local only; saved rows retain a reversible deletion mark until confirmSave. */
  function remove(keys: string[] = selected.value) {
    if (saving.value || loading.value) return
    commitInput.value?.()
    const visible = new Set(visibleRows.value.map(row => row.key)), targets = new Set(keys.filter(key => visible.has(key)))
    rows.value = rows.value.filter(row => {
      if (!targets.has(row.key)) return true
      if (!row.baseline) return false
      row.deleted = true; row.saveError = undefined; return true
    })
    notice.value = ''
    selected.value = []
    storage.flush()
  }
  function undoRemove(row: PointBatchRow) { if (!saving.value) { row.deleted = false; row.saveError = undefined; storage.flush() } }
  async function restoreSelected() {
    const visible = new Set(visibleRows.value.map(row => row.key))
    const keys = new Set(selected.value.filter(key => visible.has(key)))
    loading.value = true
    try {
      const latest = new Map((await fetchRows(rows.value.filter(row => keys.has(row.key) && row.baseline).map(row => row.point.id))).map(point => [point.id, point]))
      rows.value = rows.value.flatMap(row => !keys.has(row.key) ? [row] : latest.has(row.point.id) ? [batchRow(latest.get(row.point.id)!, adapter.value)] : [])
      selected.value = []
    } catch (cause) { error.value = message(cause) }
    finally { loading.value = false; storage.flush() }
  }
  function rangeRows(options: PointBatchRange, preview = false): PointBatchRow[] {
    if (!collector.value || !adapter.value?.generate) return []
    const template = newBatchPoint(collector.value, id())
    template.pointKey = ''
    if (options.templateKey) {
      const source = rows.value.find(row => row.key === options.templateKey && !row.deleted)
      if (!source) throw new Error('templateMissing')
      // Copy configuration only; a template never transfers identity, ownership or runtime state.
      for (const field of ['configuration','managedConfiguration','interval','accessModes','features','description','icon','inheritBreaker','circuitBreaker','priority'] as const) {
        if (source.point[field] !== undefined) Object.assign(template, { [field]: cloneDeep(source.point[field]) })
      }
    }
    const numberStart = options.numberStart || '1', first = Number(numberStart)
    if (!/^\d+$/.test(numberStart) || !Number.isSafeInteger(first + options.count - 1)) throw new Error('invalidNumbering')
    const generated = adapter.value.generate({ start:options.start, count:preview ? Math.min(3,options.count) : options.count, step:options.step, codec:options.codec ?? template.managedConfiguration?.codec }, template)
    const keys = new Set([...keyIndex.value, ...rows.value.map(row => row.point)].map(point => point.pointKey))
    const base = rows.value.length
    return generated.map((point, index) => {
      const identity = id(), value = { ...newBatchPoint(collector.value!, identity), ...point, id:identity }
      const number = String(first + index).padStart(numberStart.length, '0')
      if (options.namePrefix) value.name = options.namePrefix + number
      if (options.keyPrefix) value.pointKey = options.keyPrefix + number
      value.name ||= t('collectorBatch.generatedName', { index: base + index + 1 })
      if (!value.pointKey) {
        let counter = base + index + 1
        while (keys.has(`point_${counter}`)) counter++
        value.pointKey = `point_${counter}`
      }
      keys.add(value.pointKey)
      return batchRow(value, adapter.value, false)
    })
  }
  function generate(options: PointBatchRange) {
    error.value = ''
    try {
      const additions = rangeRows(options), base = rows.value.length
      rows.value.push(...additions); void loadCapabilities(additions[0]?.point); return rows.value[base]
    } catch (cause) { error.value = message(cause) }
  }
  function paste(text: string, rowIndex = rows.value.length, start: BatchCellKey = 'name', targetKeys?: string[], allColumns = false) {
    error.value = ''
    try {
      const parsed = parseClipboard(text, start, allColumns)
      if (!adapter.value?.setAddress && parsed.fields.includes('address') && parsed.rows.some(values => values[parsed.fields.indexOf('address')])) throw new Error('addressReadOnly')
      if (parsed.rows.some(values => values.length > parsed.fields.length)) throw new Error('clipboardColumns')
      const startIndex = rowIndex
      const targets = new Map(rows.value.map(row => [row.key, row]))
      let added = 0
      for (let index = 0; index < parsed.rows.length; index++) {
        const values = new Map(parsed.rows[index].map((value, column) => [parsed.fields[column], normalizeClipboardValue(parsed.fields[column], value, codecCatalog.codecs.value)]))
        let row: PointBatchRow | undefined = targetKeys ? targets.get(targetKeys[index]) : rows.value[startIndex + index]
        if (row?.deleted) row = undefined
        if (!row) added++
        if (!row && adapter.value?.generate && values.get('address') && collector.value) {
          try {
            const template = newBatchPoint(collector.value, id())
            if (values.has('accessModes')) template.accessModes = values.get('accessModes')!.split(/[,，\s]+/).filter(Boolean)
            const generated = adapter.value.generate({ start: values.get('address')!, count: 1, codec: values.get('codec') }, template)[0]
            row = batchRow({ ...template, ...generated, id: id() }, adapter.value, false); rows.value.push(row);row=rows.value[rows.value.length-1]
          } catch { /* Keep every pasted row visible; field errors below identify corrections. */ }
        }
        row ||= add()
        if (!row) continue
        // Spreadsheet column order cannot change protocol field dependencies.
        // Public access first supplies context; plugin columns then normalize in their declared order.
        const order=[...columns.value.filter(column=>['name','pointKey','accessModes','interval'].includes(column.key)),...columns.value.filter(column=>!['name','pointKey','accessModes','interval'].includes(column.key))]
        for (const column of order) if (values.has(column.key) && (column.key !== 'codec' || values.get(column.key)!.trim())) change(row,column.key,values.get(column.key),true)
        finishPointBatchRow(row,columns.value.flatMap(column=>column.plugin && values.has(column.key)?[column.plugin]:[]),adapter.value)
      }
      if (targetKeys && added) notice.value = t('collectorBatchFilter.pasteAdded', { count: added })
      void loadCapabilities(rows.value[startIndex]?.point); return startIndex
    } catch (cause) { error.value = message(cause) }
  }
  async function confirmSave() {
    if (saving.value || loading.value || !ready.value || !dirty.value) return
    commitInput.value?.()
    error.value = ''
    notice.value = ''
    saving.value = true
    localValidationFailure = false
    await Promise.all(
      [...validations].filter(([, row]) => !row.deleted && rows.value.includes(row)).map(([pending]) => pending)
    )
    // Old request errors can be retried; field validation and concurrent edits are checked again.
    for (const row of rows.value) row.saveError = undefined
    const changed = rows.value.filter(changedBatchRow)
    const updates = changed.filter((row) => !row.deleted),
      removals = changed.filter((row) => row.deleted)
    let committed = false
    try {
      if (adapter.value) {
        for (const row of updates) finishPointBatchRow(row, [], adapter.value)
      }
      if (counts.value.errors) {localValidationFailure=true;throw new Error('fixErrors')}
      const latest = new Map((await fetchRows(changed.map(row => row.point.id))).map(point => [point.id, point]))
      const payloads = new Map<string, PointRow>()
      // 只有新增和修改会写配置；确认删除只使用当前采集器内的点位 ID。
      for (const row of updates) {
        try {
          payloads.set(row.key, mergeBatchPoint(row, latest.get(row.point.id)))
        }
        catch (cause) { row.saveError = message(cause) }
      }
      if (counts.value.errors) {localValidationFailure=true;throw new Error('fixErrors')}
      // 在第一笔删除之前检查最终标识，避免后续批次发现冲突时前面已经写入。
      const owner = collector.value?.id, token = revision
      if (!owner) throw new Error(t('collectorWorkspace.loadFailed'))
      const keyChanges = updates.filter(row => {
        const point = payloads.get(row.key)
        return point?.pointKey && (!row.baseline || point.pointKey !== row.baseline.pointKey)
      })
      const keys = [...new Set(keyChanges.map(row => payloads.get(row.key)!.pointKey!))]
      const removed = new Set(removals.map(row => row.point.id))
      for (let offset = 0; offset < keys.length; offset += 100) {
        const occupied = await queryWorkspacePointTargets([
          { column: 'collectorId', value: owner },
          { column: 'pointKey', termType: 'in', value: keys.slice(offset, offset + 100) },
        ], new AbortController().signal)
        if (token !== revision || collector.value?.id !== owner) throw new Error(t('collectorWorkspace.loadFailed'))
        for (const row of keyChanges) {
          const point = payloads.get(row.key)!
          if (occupied.some(existing => existing.pointKey === point.pointKey && existing.id !== point.id && !removed.has(existing.id))) {
            row.saveError = message(new Error('duplicateKey'))
          }
        }
      }
      if (counts.value.errors) {localValidationFailure=true;throw new Error('fixErrors')}
      // Complete removals before saves so a deleted identifier may be reused in this draft.
      const acceptRemovals = (completed: Set<string>) => {
        if (completed.size) committed = true
        rows.value = rows.value.filter(row => !completed.has(row.key))
        directory.value = directory.value.filter(point => !completed.has(point.id))
        // Keep uniqueness checks correct even when a later save chunk fails.
        keyIndex.value = keyIndex.value.filter(point => !completed.has(point.id))
        storage.flush()
      }
      for (let offset = 0; offset < removals.length; offset += 100) {
        const chunk = removals.slice(offset, offset + 100), pending = chunk.filter(row => latest.has(row.point.id))
        try {
          if (pending.length) {
            const response = await batchDeletePoint(pending.map(row => row.point.id))
            if (!response.success) throw new Error(response.message || 'deleteIncomplete')
            if (Number(response.result) !== pending.length) {
              const remaining = new Set((await fetchRows(pending.map(row => row.point.id))).map(point => point.id))
              const completed = new Set(chunk.filter(row => !remaining.has(row.point.id)).map(row => row.key))
              acceptRemovals(completed)
              if (remaining.size) throw new Error('deleteIncomplete')
            }
          }
          const completed = new Set(chunk.map(row => row.key))
          acceptRemovals(completed)
        } catch (cause) { for (const row of chunk) row.saveError = message(cause); throw cause }
      }
      for (let offset = 0; offset < updates.length; offset += 100) {
        const chunk = updates.slice(offset, offset + 100)
        try {
          const response = await savePointBatch(chunk.map(row => payloads.get(row.key)))
          if (!response.success) throw new Error(response.message || t('collectorWorkspace.saveFailed'))
          if (Number(response.result?.total) !== chunk.length) throw new Error('saveIncomplete')
          committed = true
          for (const row of chunk) { row.point = cloneDeep(payloads.get(row.key)!); row.baseline = cloneDeep(row.point); row.baselineAddress = row.address; row.intervalInput = undefined }
          const updated = new Map(chunk.map(row => [row.point.id, { id: row.point.id, pointKey: row.point.pointKey }]))
          keyIndex.value = [...keyIndex.value.filter(point => !updated.has(point.id)), ...updated.values()]
          storage.flush()
        } catch (cause) { for (const row of chunk) row.saveError = message(cause); throw cause }
      }
      committed = false
      await saved()
      notice.value = t('collectorBatchEfficiency.saved', { count: changed.length })
    } catch (cause) {
      error.value = message(cause)
      if (committed) await saved()
    }
    finally { saving.value = false; storage.flush() }
  }
  // 旧草稿的协议校验是派生结果；按本次加载的插件重算，保留原始输入和字段错误。
  watch(
    () => (open.value && !loading.value ? adapter.value : undefined),
    (plugin) => {
      if (!plugin) return
      for (const row of rows.value) {
        if (!row.deleted && changedBatchRow(row)) finishPointBatchRow(row, [], plugin)
      }
    }
  )
  watch(() => collector.value?.id, () => { commitInput.value?.(); storage.flush(); open.value = false; rows.value = []; selected.value = []; ++revision; prepareRequest?.abort(); loading.value = false; ready.value = false })
  watch(() => visibleRows.value.map(row => row.key).join(','), () => { const allowed = new Set(visibleRows.value.map(row => row.key)); selected.value = selected.value.filter(key => allowed.has(key)) })
  watch(()=>counts.value.errors,count=>{if(!count && localValidationFailure){if(error.value===message(new Error('fixErrors')))error.value='';localValidationFailure=false}})
  return { collector, columns, displayColumns, hiddenColumns, toggleColumn, scopeLabel, open, rows, visibleRows, filters, filterRevision, filtered, notice, updateFilters, clearFilters, clearFilter, selected, loading, ready, saving, error, dirty, counts, issues, adapter, accessModes, codecCatalog, storage, commitInput, trackValidation, parseClipboard, message, start, close, add, change, fill, toggle, toggleAll, remove, undoRemove, restoreSelected, rangeRows, generate, paste, confirmSave }
}
export type PointBatchEditorState = ReturnType<typeof usePointBatchEditor>
