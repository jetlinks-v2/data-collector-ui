import { computed, onActivated, onDeactivated, onBeforeUnmount, ref, shallowReactive, shallowRef, watch, type Ref } from 'vue'
import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import { useI18n } from 'vue-i18n'
import { debounce, throttle } from 'lodash-es'
import { concatMap, concatWith, from, reduce, retry, Subscription, throwError, timer, type Observable } from 'rxjs'
import { connectWorkspace, listWorkspaceChannels, listWorkspaceCollectors, listWorkspacePoints, listWorkspaceProviders, loadWorkspacePoint, observeCollectionWorkspace, queryWorkspaceIndex, readWorkspacePoints } from '../../../api/data-collect/workspace'
import { queryPointCount } from '../../../api/data-collect/collector'
import { monitoredObjects } from '../../../utils/runtimeMonitoring'
import { applyObservedValues, observedPoints } from '../../../utils/workspaceObservation'
import { usePointTrial } from './usePointTrial'
import { ordinaryPointTerms, supportsOrdinaryPointSearch, useWorkspacePointPaging } from './useWorkspacePointPaging'
import { loadPointFavorites, savePointFavorites } from '../../../utils/pointFavorites'
import { createPointHistoryCache } from '../../../utils/pointHistoryCache'
import { runtimeFilter, runtimeSort, workspaceSearch, workspaceOrder, workspaceStateCounts, workspaceRuntimeIndex, type WorkspaceRuntimeIndex, type WorkspaceSort } from '../../../utils/workspaceList'
import { stateValue, type CollectorObject, type CollectorObservation, type CollectorWorkspaceQuery, type PointRow, type ProviderDescriptor, type RecordingSnapshot, type WorkspaceRecordingTarget } from '../../../types/workspace'
import { workspaceObjectRuntime, type WorkspaceEnablement, type WorkspaceObjectKind } from '../../../utils/workspaceObjectStatus'

/** 轻量目录、单点编辑配置、有限运行索引和可视值流分别管理。 */
export function useWorkspaceData(options: { pagedPoints?: boolean; favoriteScope?: () => string } = {}) {
  const { t } = useI18n()
  const collectors = shallowRef<CollectorObject[]>([]), channels = shallowRef<CollectorObject[]>([])
  const providers = shallowRef<ProviderDescriptor[]>([]), points = shallowRef<PointRow[]>([])
  const pointPaging = useWorkspacePointPaging(points)
  const locatedPoint = shallowRef<PointRow>()
  const anchorPoint = shallowRef<PointRow>()
  const unsavedPoints = shallowRef<PointRow[]>([]), observation = shallowRef<CollectorObservation>()
  const recording=shallowRef<RecordingSnapshot>(),recordingTarget=shallowRef<WorkspaceRecordingTarget>()
  const collector = shallowRef<CollectorObject>(), selectedPointId = ref(''), selectedChannelId = ref('')
  const pointDetails = shallowRef<PointRow>(), selectedLoading = ref(false), selectedError = ref('')
  const historyPointId = ref(''), historyPaused = ref(false), historyRevision = ref(0), historyCache = createPointHistoryCache()
  const initializing = ref(true), loading = ref(false), pointLoading = ref(false), ordering = ref(false)
  const error = ref(''), paused = ref(false), valueError = ref(''), monitoringDisconnected = ref(false)
  const awaitingRuntime = shallowReactive(new Set<string>())
  const search = shallowRef<ConditionFilterTerm[]>([]), pointSearch = shallowRef<ConditionFilterTerm[]>([])
  const collectorMatch = computed(() => workspaceSearch(search.value))
  const pointMatch = computed(() => workspaceSearch(pointSearch.value))
  const pointState = ref(''), collectorState = ref('')
  // 只有通道层展示采集器列表，根目录和单个采集器共用点位工作区。
  const pointScope = computed(() => !selectedChannelId.value)
  const updateSearch = debounce(() => pointScope.value ? filterPoints() : filterCollectors(), 250)
  const pointSort = ref<WorkspaceSort>('newest'), collectorSort = ref<WorkspaceSort>('newest')
  const ordinaryPoints = ref(false)
  const pointScopeTotal = ref<number>(), pointScopeTotalError = ref('')
  const ordinaryCounts = shallowRef<Record<string, number>>({})
  const pointCountsError = ref('')
  const pointQuery = shallowRef<{ key: string; terms: object[] }>()
  let scopeCountRequest: AbortController | undefined, stateCountRequest: AbortController | undefined
  const orderHeld = ref(false)
  const favorites = shallowRef(new Set<string>())
  let orderedFavorites: ReadonlySet<string> = favorites.value
  let orderingScope: string | undefined
  const favoriteRevision = ref(0)
  const pointFavoriteOrderKey = computed(() => pointSort.value === 'favorite' ? `favorite:${favoriteRevision.value}` : undefined)
  function applyFavoriteOrder() {
    const scope = options.favoriteScope?.()
    const scopeChanged = scope !== orderingScope
    if (orderHeld.value && !scopeChanged) return
    const ids = favorites.value
    if (!scopeChanged && ids.size === orderedFavorites.size && [...ids].every(id => orderedFavorites.has(id))) return
    orderingScope = scope
    orderedFavorites = ids
    favoriteRevision.value++
    if (!active || !pointScope.value || pointSort.value !== 'favorite') return
    if (ordinaryPoints.value) void syncPointQuery()
    else applyPointOrder()
  }
  function refreshPointFavorites() {
    if (!options.favoriteScope) return
    favorites.value = loadPointFavorites(options.favoriteScope())
    applyFavoriteOrder()
  }
  function togglePointFavorite(id: string) {
    if (!options.favoriteScope) return
    const next = new Set(favorites.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    savePointFavorites(options.favoriteScope(), next)
    favorites.value = next
    applyFavoriteOrder()
  }
  const pointOrder = shallowRef<string[]>([]), collectorOrder = shallowRef<string[]>([])
  const pointsById = computed(() => {
    const rows = new Map(points.value.map(point => [point.id,point]))
    if (locatedPoint.value && !rows.has(locatedPoint.value.id)) rows.set(locatedPoint.value.id,locatedPoint.value)
    if (anchorPoint.value && !rows.has(anchorPoint.value.id)) rows.set(anchorPoint.value.id,anchorPoint.value)
    return rows
  })
  const collectorsById = computed(() => new Map(collectors.value.map(item => [item.id, item])))
  const channelsById = computed(() => new Map(channels.value.map(item => [item.id, item])))
  function savedObject(kind: WorkspaceObjectKind, id: string) {
    return (kind === 'channel' ? channelsById.value : collectorsById.value).get(id)
  }
  function parentChannel(object: CollectorObject) {
    return object.channelId ? channelsById.value.get(object.channelId) : undefined
  }
  function objectRuntimeState(kind: WorkspaceObjectKind, object: CollectorObject, indexedState?: string) {
    return workspaceObjectRuntime(object, {
      parentDisabled: kind === 'collector' && stateValue(parentChannel(object)?.state) === 'disabled',
      paused: paused.value,
      disconnected: monitoringDisconnected.value,
      waiting: awaitingRuntime.has(`${kind}:${object.id}`),
    }, indexedState)
  }
  function acceptRuntime(kind: WorkspaceObjectKind, object: CollectorObject) {
    if (object.runtime?.available) awaitingRuntime.delete(`${kind}:${object.id}`)
  }
  function pointOwner(id: string) {
    return collector.value || collectorsById.value.get(pointsById.value.get(id)?.collectorId || '')
  }
  function groupPoints(rows: PointRow[]) {
    const groups = new Map<string, PointRow[]>()
    for (const point of rows) {
      const owner = collector.value?.id || point.collectorId
      if (!owner || point.id.startsWith('_new:')) continue
      const group = groups.get(owner) || []
      group.push(point)
      groups.set(owner, group)
    }
    return groups
  }
  function pointRows(ids: string[]) {
    return ids.flatMap(id => pointsById.value.get(id) || [])
  }
  function queryPointIndex() {
    if (collector.value) return queryWorkspaceIndex(points.value.filter(point => !point.id.startsWith('_new:')), collector.value.id)
    // 单次索引查询已在采集器内按 200 个点位分批，跨采集器依次查询。
    return from(groupPoints(points.value)).pipe(
      concatMap(([id, rows]) => queryWorkspaceIndex(rows, id)),
      reduce((index, part) => {
        for (const [id, value] of part) index.set(id, value)
        return index
      }, new Map<string, WorkspaceRuntimeIndex>()),
    )
  }
  const indexTime = ref(0)
  const selectedPoint = computed(() => {
    const row=pointsById.value.get(selectedPointId.value)
    if(row?.id.startsWith('_new:'))return row
    return row && pointDetails.value?.id === row.id ? {...pointDetails.value,...row} : undefined
  })
  const channel = computed(() => channels.value.find(item => item.id === (collector.value?.channelId || selectedChannelId.value)))
  const scopedCollectors = computed(() => selectedChannelId.value ? collectors.value.filter(item => item.channelId === selectedChannelId.value) : collectors.value)
  const orderedRows = <T extends CollectorObject>(rows:T[], ids:string[]) => {
    const byId = new Map(rows.map(row => [row.id,row]))
    return ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : [])
  }
  const filteredPoints = computed(() => {
    if (!ordinaryPoints.value) return orderedRows(points.value, pointOrder.value)
    const ids=new Set(points.value.map(point=>point.id)), extras:PointRow[]=[]
    for (const point of [locatedPoint.value,anchorPoint.value]) if (point && !ids.has(point.id)) { ids.add(point.id);extras.push(point) }
    return extras.length ? [...extras,...points.value] : points.value
  })
  const filteredCollectors = computed(() => orderedRows(scopedCollectors.value, collectorOrder.value))
  const total = computed(() => filteredCollectors.value.length), pointTotal = computed(() => ordinaryPoints.value ? pointPaging.total.value : filteredPoints.value.filter(point => !point.id.startsWith('_new:')).length)
  const pointIndex = shallowRef(new Map<string,WorkspaceRuntimeIndex>()), collectorIndex = shallowRef(new Map<string,WorkspaceRuntimeIndex>())
  const collectorFilterIndex = computed(() => {
    const index = new Map(collectorIndex.value)
    for (const item of scopedCollectors.value) {
      const observed = index.get(item.id) || (item.runtime && workspaceRuntimeIndex(item))
      if (!observed) continue
      // 有限查询和实时流均在生成索引时解释快照，目录只补充当前开关、上级及观测状态。
      const state = objectRuntimeState('collector', item, observed.state)
      index.set(item.id, { ...observed, state: ['monitoringPaused', 'monitoringDisconnected'].includes(state) ? 'unavailable' : state })
    }
    return index
  })
  function acceptIndex(target:Ref<Map<string,WorkspaceRuntimeIndex>>,index:Map<string,WorkspaceRuntimeIndex>,baseline:Map<string,WorkspaceRuntimeIndex>) {
    // A stream frame arriving during the finite query owns the newer state for that row.
    for(const [id,value] of target.value)if(value !== baseline.get(id))index.set(id,value)
    target.value=index
  }
  const stateCounts=computed(()=>{
    if (ordinaryPoints.value && pointScope.value) return ordinaryCounts.value
    const rows=pointScope.value ? points.value.filter(point => !point.id.startsWith('_new:')) : scopedCollectors.value
    const index=new Map(pointScope.value ? pointIndex.value : collectorFilterIndex.value)
    for(const row of rows)if(row.runtime && !index.has(row.id))index.set(row.id,workspaceRuntimeIndex(row, pointScope.value ? 'point' : 'collector'))
    return workspaceStateCounts(rows,pointScope.value ? pointMatch.value : collectorMatch.value,index)
  })
  let countSubscription:Subscription|undefined
  /** 打开筛选时只补一轮有限状态快照；可视区继续共用实时流，不订阅全部点位。 */
  function loadStateCounts(open:boolean) {
    countSubscription?.unsubscribe();countSubscription=undefined
    stateCountRequest?.abort();stateCountRequest=undefined
    if(!open)return
    if (ordinaryPoints.value && pointScope.value) { void loadOrdinaryStateCounts(); return }
    const isPoints = pointScope.value
    const revision = isPoints ? pointGeneration : generation
    const target = isPoints ? pointIndex : collectorIndex, baseline = target.value
    const query = isPoints ? queryPointIndex() : queryWorkspaceIndex(scopedCollectors.value)
    countSubscription = query.subscribe({
      next:index=>{
        if (isPoints !== pointScope.value || revision !== (isPoints ? pointGeneration : generation)) return
        acceptIndex(target,index,baseline)
        indexTime.value=Date.now()
      },
      // 数量查询失败仍保留列表和已有观测，不将未知统计显示为零。
      error:()=>{},
    })
  }
  let generation = 0, pointGeneration = 0, active = true, streamRevision = 0
  let subscription:Subscription|undefined, indexSubscription:Subscription|undefined, indexRefresh:Subscription|undefined
  let monitoringSubscription:Subscription|undefined, recordingSubscription:Subscription|undefined
  let monitoringRevision=0, recordingRevision=0
  function stopIndexRefresh() { indexRefresh?.unsubscribe();indexRefresh=undefined }
  function scheduleIndexRefresh() {
    stopIndexRefresh()
    if(active && !document.hidden && !paused.value && !orderHeld.value && pointScope.value && !ordinaryPoints.value && (runtimeSort(pointSort.value) || runtimeFilter(pointState.value))) {
      indexRefresh=timer(5000).subscribe(()=>refreshPointIndex(true))
    }
  }
  function setOrder(target:Ref<string[]>,ids:string[]) {
    if(ids.length !== target.value.length || ids.some((id,index)=>id !== target.value[index]))target.value=ids
  }
  function applyPointOrder() { if(!ordinaryPoints.value && !orderHeld.value)setOrder(pointOrder,workspaceOrder(points.value,pointSort.value,pointMatch.value,pointState.value,pointIndex.value,orderedFavorites)) }
  function applyCollectorOrder() { if(!orderHeld.value)setOrder(collectorOrder,workspaceOrder(scopedCollectors.value,collectorSort.value,collectorMatch.value,collectorState.value,collectorFilterIndex.value)) }
  /** Statistic frames update scalar sort keys; high-frequency value frames never enter here. */
  function updateRuntimeOrder(updatedPoints:PointRow[] = []) {
    if(updatedPoints.length && !ordinaryPoints.value) {
      const index=new Map(pointIndex.value)
      for(const row of updatedPoints)if(row.runtime)index.set(row.id,workspaceRuntimeIndex(row, 'point'))
      pointIndex.value=index
      if(runtimeSort(pointSort.value) || runtimeFilter(pointState.value))applyPointOrder()
    }
    if(collectors.value.length) {
      const index=new Map(collectorIndex.value)
      for(const row of collectors.value)if(row.runtime)index.set(row.id,workspaceRuntimeIndex(row))
      collectorIndex.value=index
      if(runtimeSort(collectorSort.value) || runtimeFilter(collectorState.value))applyCollectorOrder()
    }
  }
  let previousObservation:CollectorObservation|undefined
  let visibleIds:string[] = []
  let retainedDetailIds = new Set<string>()
  let firstRange = true, pointOwnerId: string | undefined, configurationRequest:AbortController|undefined
  function cancelPointDetails() {
    configurationRequest?.abort();configurationRequest=undefined
    pointDetails.value=undefined;selectedLoading.value=false;selectedError.value=''
  }
  async function loadPointDetails() {
    const id=selectedPointId.value,current=pointOwner(id)
    if (pointDetails.value?.id === id) return
    cancelPointDetails()
    if(!id || !current || id.startsWith('_new:'))return
    const request=new AbortController()
    configurationRequest=request;selectedLoading.value=true
    try {
      const response=await loadWorkspacePoint(current.id,id,request.signal)
      if(request.signal.aborted || pointOwner(id)?.id !== current.id || selectedPointId.value !== id)return
      if(!response.success || !response.result?.[0])throw new Error(t('collectorWorkspace.loadFailed'))
      pointDetails.value=response.result[0]
    } catch(cause) {
      if(!request.signal.aborted && pointOwner(id)?.id === current.id)selectedError.value=describe(cause)
    } finally {
      if(configurationRequest === request){configurationRequest=undefined;selectedLoading.value=false}
    }
  }
  function describe(cause: unknown) {
    if (typeof cause === 'string') return cause
    if (cause && typeof cause === 'object') {
      if ('message' in cause && typeof cause.message === 'string' && cause.message) return cause.message
      if ('status' in cause && typeof cause.status === 'number') return `HTTP ${cause.status}`
    }
    return t('collectorWorkspace.loadFailed')
  }
  type LocationKind = 'point' | 'anchor'
  const locationRequests:Record<LocationKind,{revision:number;request?:AbortController}> = {point:{revision:0},anchor:{revision:0}}
  function cancelLocationRequest(kind:LocationKind) {
    const current=locationRequests[kind]
    ++current.revision;current.request?.abort();current.request=undefined
  }
  function resetPointLocation() {
    cancelLocationRequest('point');cancelLocationRequest('anchor');locatedPoint.value=undefined;anchorPoint.value=undefined
  }
  function cancelPointLocation(kind:LocationKind='point') {
    cancelLocationRequest(kind)
  }
  /** 页外定位项独立于分页行；空结果、取消和请求失败分别返回或抛出。 */
  async function locatePoint(owner:string, id:string, kind:LocationKind='point'): Promise<'found'|'notFound'|'cancelled'> {
    cancelLocationRequest(kind)
    const existing=pointsById.value.get(id)
    const validScope=!!owner && !!id && pointScope.value && (!collector.value || collector.value.id === owner)
    if (!validScope) return 'notFound'
    if (existing) {
      if (existing.collectorId !== owner) return 'notFound'
      if ((kind === 'point' || selectedPointId.value === id) && anchorPoint.value?.id === id) { locatedPoint.value=anchorPoint.value;anchorPoint.value=undefined }
      if (kind === 'anchor' && anchorPoint.value?.id !== id) anchorPoint.value=undefined
      return 'found'
    }
    if (!active || !ordinaryPoints.value || !pointQuery.value) return 'cancelled'
    if (id.startsWith('_new:')) {
      const draft=unsavedPoints.value.find(point=>point.id === id && point.collectorId === owner)
      if (!draft) return 'notFound'
      if (kind === 'point' || selectedPointId.value === id) locatedPoint.value=draft;else anchorPoint.value=draft
      return 'found'
    }
    const current=locationRequests[kind],revision=current.revision, query=pointQuery.value, catalogRevision=pointGeneration
    const request=new AbortController();current.request=request
    try {
      const response=await loadWorkspacePoint(owner,id,request.signal)
      if (request.signal.aborted || revision !== current.revision || catalogRevision !== pointGeneration || pointQuery.value !== query) return 'cancelled'
      if (!response.success || !response.result) throw new Error(response.message || t('collectorWorkspace.loadFailed'))
      if (!response.result.length) return 'notFound'
      if (response.result.length !== 1 || response.result[0].id !== id || response.result[0].collectorId !== owner) throw new Error(t('collectorWorkspace.loadFailed'))
      if (!points.value.some(point=>point.id === id)) {
        const {configuration,managedConfiguration,metadata,...summary}=response.result[0]
        const row=shallowReactive(summary) as PointRow
        if (kind === 'point' || selectedPointId.value === id) { locatedPoint.value=row;if(anchorPoint.value?.id === id)anchorPoint.value=undefined }
        else if (locatedPoint.value?.id !== id) anchorPoint.value=row
      }
      return 'found'
    } catch (cause) {
      if (request.signal.aborted || revision !== current.revision || catalogRevision !== pointGeneration) return 'cancelled'
      throw cause
    } finally { if (current.request === request) current.request=undefined }
  }
  let activePointQueryKey = ''
  let reloadOrderKey = ''
  const pointOrderContext = () => JSON.stringify([pointScope.value, collector.value?.id, pointSort.value, pointState.value, pointSearch.value])
  function pointQuerySpec() {
    if (!pointScope.value) return { key: 'channel', ordinary: false, terms: [] as object[] }
    const owner = collector.value?.id
    const ordinary = (pointSort.value === 'newest' || pointSort.value === 'favorite') && !runtimeFilter(pointState.value) && supportsOrdinaryPointSearch(pointSearch.value)
    const terms = ordinary ? ordinaryPointTerms(pointSearch.value, owner, pointState.value) : []
    const key = JSON.stringify(ordinary ? ['ordinary', owner, terms, pointFavoriteOrderKey.value] : ['advanced', owner])
    return { key, ordinary, terms }
  }
  function cancelPointPaging() {
    pointPaging.cancel();scopeCountRequest?.abort();stateCountRequest?.abort()
    scopeCountRequest=undefined;stateCountRequest=undefined
  }
  function invalidatePointQuery() {
    if (!options.pagedPoints || initializing.value) return
    activePointQueryKey='';pointQuery.value=undefined
    pointScopeTotal.value=undefined;pointScopeTotalError.value='';ordinaryCounts.value={};pointCountsError.value='';pointLoading.value=true
    ++pointGeneration;resetPointLocation();cancelPointPaging();stopDetail();stopIndexRefresh();indexSubscription?.unsubscribe();countSubscription?.unsubscribe()
  }
  function freezePointQuery() {
    const query = pointQuery.value, total = pointPaging.total.value
    if (!ordinaryPoints.value || !query || query.key !== pointQuerySpec().key || total === undefined || pointPaging.loading.value || pointPaging.error.value) return
    return { key: query.key, terms: JSON.parse(JSON.stringify(query.terms)) as object[], total }
  }
  async function loadScopeTotal(owner: string | undefined, revision: number) {
    const request = new AbortController();scopeCountRequest=request
    try {
      const response = await queryPointCount({ terms: owner ? [{ column: 'collectorId', value: owner }] : [] }, request.signal)
      if (revision !== pointGeneration || request.signal.aborted) return
      if (!response.success || !Number.isSafeInteger(response.result) || response.result < 0) throw new Error(response.message || t('collectorWorkspace.loadFailed'))
      pointScopeTotal.value=response.result
    } catch (cause) { if (revision === pointGeneration && !request.signal.aborted) pointScopeTotalError.value=describe(cause) }
    finally { if (scopeCountRequest === request) scopeCountRequest=undefined }
  }
  async function loadOrdinaryStateCounts() {
    const query = pointQuery.value, revision=pointGeneration
    if (!query) return
    const request = new AbortController();stateCountRequest=request;pointCountsError.value=''
    const terms = ordinaryPointTerms(pointSearch.value, collector.value?.id)
    const known:Record<string,number> = {}
    if (pointPaging.total.value !== undefined) known[pointState.value] = pointPaging.total.value
    ordinaryCounts.value=known
    try {
      const missing = ['', 'enabled', 'disabled'].filter(state => known[state] === undefined)
      const counts = await Promise.all(missing.map(async state => {
        const response = await queryPointCount({ terms: [...terms, ...(state ? [{ column: 'state', value: state }] : [])] }, request.signal)
        if (!response.success || !Number.isSafeInteger(response.result) || response.result < 0) throw new Error(response.message || t('collectorWorkspace.loadFailed'))
        return [state, response.result] as const
      }))
      if (revision === pointGeneration && !request.signal.aborted && pointQuery.value === query) ordinaryCounts.value={...known,...Object.fromEntries(counts)}
    } catch (cause) { if (revision === pointGeneration && !request.signal.aborted) pointCountsError.value=describe(cause) }
    finally { if (stateCountRequest === request) stateCountRequest=undefined }
  }
  async function loadNextPointPage() {
    if (!ordinaryPoints.value || !pointQuery.value || pointQuery.value.key !== pointQuerySpec().key) return
    const revision=pointGeneration
    await pointPaging.next()
    if (revision === pointGeneration && !pointSearch.value.length && !pointState.value) pointScopeTotal.value=pointPaging.total.value
  }
  async function retryPointPage() {
    if (!ordinaryPoints.value || !pointQuery.value || pointQuery.value.key !== pointQuerySpec().key) return
    const revision=pointGeneration
    await pointPaging.retry()
    if (revision === pointGeneration && pointPaging.total.value !== undefined && !pointSearch.value.length && !pointState.value) pointScopeTotal.value=pointPaging.total.value
  }
  function retryPointScopeTotal() {
    if (!ordinaryPoints.value || !pointQuery.value || pointQuery.value.key !== pointQuerySpec().key) return
    pointScopeTotalError.value=''
    if (!pointSearch.value.length && !pointState.value) pointScopeTotal.value=pointPaging.total.value
    else { scopeCountRequest?.abort();void loadScopeTotal(collector.value?.id, pointGeneration) }
  }
  const failures=new Map<string,string>()
  function feedback(key:string,cause?:unknown) {
    if(cause == null)failures.delete(key);else failures.set(key,describe(cause))
    if (key === 'monitoring') monitoringDisconnected.value = cause != null
    valueError.value=[...failures.values()].join('; ')
  }
  /** 只用于持续观测；取消会同时释放请求和重连等待，有限查询不参与重试。 */
  function observeContinuously<T>(source:Observable<T>,disconnected:(cause:unknown)=>void) {
    return source.pipe(
      concatWith(throwError(()=>new Error(t('collectorWorkspace.streamEnded')))),
      retry({resetOnSuccess:true,delay:(cause,attempt)=>{
        // 鉴权或参数错误需要用户处理；断网、服务重启和意外结束按退避恢复。
        const status=Number(cause?.status)
        if(status >= 400 && status < 500 && status !== 408 && status !== 429)return throwError(()=>cause)
        disconnected(cause)
        return timer(Math.min(1000 * 2 ** Math.min(attempt - 1,4),15000))
      }}),
    )
  }
  const pending = new Map<string,NonNullable<CollectorObservation['data']>[number]>()
  const flush = throttle(() => {
    applyObservedValues(pointsById.value,pending.values())
    pending.clear()
    historyRevision.value = historyCache.revision
  },100,{leading:true,trailing:true})
  function updateValues(payload:any) {
    const retained = new Set([...visibleIds,selectedPointId.value,historyPointId.value])
    for(const value of Array.isArray(payload) ? payload : [payload]) {
      if(!value)continue
      const sample = 'lastData' in value ? value.lastData : value
      const id = value.pointId || sample?.pointId || value.id
      const historyOwner = id === historyPointId.value && pointOwner(id)
      if (sample && historyOwner) {
        const runtime = pointsById.value.get(id)?.runtime
        historyCache.append({ collectorId: historyOwner.id, pointId: id, data: sample, origin: `${runtime?.serverId || ''}/${runtime?.metrics?.instanceId || ''}` })
      }
      // 同一刷新窗口也按采集时间保留最新值，避免晚到的旧样本覆盖待显示的新值。
      if(sample && retained.has(id) && Number(sample.timestamp || 0) >= Number(pending.get(id)?.timestamp || 0))pending.set(id,{...sample,pointId:id})
    }
    flush()
  }
  function unavailable<T extends CollectorObject>(value:T):T {
    return {...value,runtime:{...value.runtime,id:value.id,serverId:value.runtime?.serverId || '',available:false}}
  }
  const detailFailures = new Map<string, string>()
  function stopDetail() {
    detailFailures.clear()
    historyCache.interrupt()
    historyRevision.value = historyCache.revision
    ++streamRevision
    subscription?.unsubscribe()
    subscription = undefined
    flush.cancel()
    pending.clear()
    feedback('points')
  }
  function stopMonitoring() { ++monitoringRevision;monitoringSubscription?.unsubscribe();monitoringSubscription=undefined;feedback('monitoring') }
  function stopRecording() { ++recordingRevision;recordingSubscription?.unsubscribe();recordingSubscription=undefined;feedback('recording') }
  function unsubscribe() {
    stopDetail();stopMonitoring();stopRecording()
    updateVisible.cancel()
  }
  function objectSnapshots(object:CollectorObject|undefined) {
    const snapshots=object?.monitoring?.nodes || (object?.runtime ? [object.runtime] : [])
    return object?.runtime?.available === false ? snapshots.map(snapshot=>({...snapshot,available:false})) : snapshots
  }
  /** 摘要拥有采集器及通道状态，点位快照只补充点位，避免滚动重置摘要基线。 */
  function publishObservation() {
    const current=collector.value
    if(!current){observation.value=undefined;return}
    const snapshots=objectSnapshots(current),channelSnapshots=objectSnapshots(channel.value)
    const nodes=new Map((previousObservation?.nodes || []).map(node=>[node.serverId,{...node,
      collector:{id:current.id,serverId:node.serverId,available:false},channel:undefined,
    } as CollectorObservation['nodes'][number]]))
    for(const snapshot of snapshots)nodes.set(snapshot.serverId,{
      serverId:snapshot.serverId,collector:snapshot,
      channel:channelSnapshots.find(value=>value.serverId === snapshot.serverId),points:nodes.get(snapshot.serverId)?.points || [],
    })
    observation.value={timestamp:previousObservation?.timestamp || current.monitoring?.timestamp || 0,nodes:[...nodes.values()]}
  }
  function subscribeMonitoring() {
    stopMonitoring()
    if(!active || paused.value || document.hidden)return
    const revision=monitoringRevision,rows=collectors.value,channelRows=channels.value
    const query:CollectorWorkspaceQuery={monitoring:[]}
    for(let offset=0;offset<Math.max(rows.length,channelRows.length);offset+=100)query.monitoring.push({
      ids:rows.slice(offset,offset+100).map(row=>row.id),channelIds:channelRows.slice(offset,offset+100).map(row=>row.id),interval:2000,metrics:null,
    })
    if(!query.monitoring.length)return
    const disconnected=(cause:unknown)=>{
      if(revision !== monitoringRevision)return
      feedback('monitoring',cause)
      collectors.value=collectors.value.map(unavailable);channels.value=channels.value.map(unavailable)
      if(collector.value)collector.value=unavailable(collector.value)
      updateRuntimeOrder();publishObservation()
    }
    monitoringSubscription=observeContinuously(observeCollectionWorkspace(query),disconnected).subscribe({next:frame=>{
      if(revision !== monitoringRevision || !frame.monitoring)return
      feedback('monitoring')
      const value=frame.monitoring,known=new Set(value.collectors.map(row=>row.id)),knownChannels=new Set(value.channels?.map(row=>row.id))
      const updated=new Map(monitoredObjects(collectors.value.filter(row=>known.has(row.id)),{timestamp:value.timestamp,snapshots:value.collectors}).map(row=>[row.id,row]))
      collectors.value=collectors.value.map(row=>updated.get(row.id) || row)
      if(collector.value && updated.has(collector.value.id))collector.value=updated.get(collector.value.id)
      const updatedChannels=new Map(monitoredObjects(channels.value.filter(row=>knownChannels.has(row.id)),{timestamp:value.timestamp,snapshots:value.channels || []},undefined,'channel').map(row=>[row.id,row]))
      channels.value=channels.value.map(row=>updatedChannels.get(row.id) || row)
      for (const row of updatedChannels.values()) acceptRuntime('channel', row)
      for (const row of updated.values()) acceptRuntime('collector', row)
      updateRuntimeOrder();publishObservation()
    },error:disconnected})
  }
  function subscribeRecording() {
    stopRecording()
    const target=recordingTarget.value,revision=recordingRevision
    if(!target || !active || paused.value || document.hidden)return
    const disconnected=(cause:unknown)=>{if(revision === recordingRevision)feedback('recording',cause)}
    recordingSubscription=observeContinuously(observeCollectionWorkspace({monitoring:[],recording:target}),disconnected).subscribe({
      next:frame=>{if(revision === recordingRevision && recordingTarget.value === target && frame.recording){feedback('recording');recording.value=frame.recording}},
      error:disconnected,
    })
  }
  function subscribe() {
    stopDetail();updateVisible.cancel()
    const current=collector.value
    if(!active || paused.value || document.hidden)return
    const revision=streamRevision,catalogRevision=pointGeneration
    // One selected object may remain open outside the viewport; never retain values for scrolled-away rows.
    const ids=[...new Set([selectedPointId.value,historyPointId.value,...visibleIds])].filter(id=>pointsById.value.has(id) && !id.startsWith('_new:')).slice(0,200)
    const retained=new Set(ids)
    if (ordinaryPoints.value) {
      for (const id of retainedDetailIds) if (!retained.has(id)) {
        const row=pointsById.value.get(id)
        if (row) { delete row.latest;delete row.runtime;delete row.monitoring }
      }
      retainedDetailIds=retained
    } else {
      points.value=points.value.map(point=>{
        if(retained.has(point.id) || !point.latest && !point.runtime)return point
        const {latest,runtime,monitoring,...configuration}=point
        return shallowReactive(configuration)
      })
    }
    if(previousObservation)previousObservation={...previousObservation,nodes:previousObservation.nodes.map(node=>({...node,points:node.points.filter(point=>retained.has(point.id))}))}
    publishObservation()
    if (!ids.length) return
    const streams = new Subscription()
    subscription = streams
    for (const [owner, group] of groupPoints(pointRows(ids))) {
      const pointIds = group.map(row => row.id)
      const query: CollectorWorkspaceQuery = { monitoring: [], observation: {
        id: owner, pointIds, interval: 2000,
        pointMetrics: null, metrics: [], channelMetrics: [],
        includeData: true, includeRawData: true, includeObjects: false,
      }}
      // 每个采集器独立保留上一帧，速率和断线状态只作用于该组。
      let previous = current ? previousObservation : undefined
      const disconnected = (cause: unknown) => {
        if (revision !== streamRevision || catalogRevision !== pointGeneration) return
        detailFailures.set(owner, describe(cause))
        feedback('points', [...new Set(detailFailures.values())].join('; '))
        if (pointOwner(historyPointId.value)?.id === owner) {
          historyCache.interrupt()
          historyRevision.value = historyCache.revision
        }
        const rows = pointRows(pointIds)
        for (const row of rows) row.runtime = unavailable(row).runtime
        if (current && previousObservation) {
          previousObservation = {...previousObservation, nodes: previousObservation.nodes.map(node => ({...node,
            points: node.points.map(point => ({...point, runtime: {...point.runtime, available: false}})),
          }))}
          publishObservation()
        }
        updateRuntimeOrder(rows)
      }
      streams.add(observeContinuously(observeCollectionWorkspace(query), disconnected).subscribe({
        next: ({ observation: value }) => {
          if (revision !== streamRevision || catalogRevision !== pointGeneration || !value) return
          if (detailFailures.delete(owner)) feedback('points', [...new Set(detailFailures.values())].join('; ') || undefined)
          if (value.data) {
            updateValues(value.data)
            return
          }
          // 保存配置会替换目录行，每一帧按 ID 获取当前对象。
          const rows = pointRows(pointIds)
          const updated = observedPoints(rows, value, previous)
          updated.forEach((point, index) => Object.assign(rows[index], point))
          previous = value
          if (current) {
            previousObservation = value
            publishObservation()
          }
          updateRuntimeOrder(updated)
        },
        error: disconnected,
      }))
    }
  }
  const updateVisible=debounce(subscribe,120)
  function setVisiblePoints(ids:string[]) {
    const next=[...new Set(ids)].sort()
    if(next.join(',') === visibleIds.join(','))return
    visibleIds=next;stopDetail();updateVisible.cancel()
    if(firstRange && next.length){firstRange=false;subscribe()}
    else updateVisible()
  }
  function filterPoints() {
    updateSearch.cancel()
    if (options.pagedPoints) { void syncPointQuery(); return }
    // 清除筛选后先用已有索引恢复目录，草稿可立即定位，运行排序再按快照更新。
    if (runtimeSort(pointSort.value) && !pointState.value) applyPointOrder()
    refreshPointIndex()
  }
  function refreshPointIndex(background=false) {
    stopIndexRefresh();indexSubscription?.unsubscribe();ordering.value=false
    if (ordinaryPoints.value) return
    if(!pointScope.value || !runtimeSort(pointSort.value) && !runtimeFilter(pointState.value)) {applyPointOrder();return}
    const revision=pointGeneration
    const baseline=pointIndex.value
    if(!background){ordering.value=true;error.value=''}
    indexSubscription=queryPointIndex().subscribe({
      next:index=>{if(revision === pointGeneration){acceptIndex(pointIndex,index,baseline);indexTime.value=Date.now();applyPointOrder()}},
      error:cause=>{if(revision === pointGeneration){if(!background)error.value=describe(cause);ordering.value=false;scheduleIndexRefresh()}},
      complete:()=>{if(revision === pointGeneration){ordering.value=false;scheduleIndexRefresh()}},
    })
  }
  function filterCollectors() {
    updateSearch.cancel()
    stopIndexRefresh();indexSubscription?.unsubscribe();ordering.value=false
    if(!runtimeSort(collectorSort.value) && !runtimeFilter(collectorState.value)){applyCollectorOrder();return}
    const revision=generation
    const baseline=collectorIndex.value
    ordering.value=true;error.value=''
    indexSubscription=queryWorkspaceIndex(scopedCollectors.value).subscribe({
      next:index=>{if(revision === generation){acceptIndex(collectorIndex,index,baseline);indexTime.value=Date.now();applyCollectorOrder()}},
      error:cause=>{if(revision === generation){error.value=describe(cause);ordering.value=false}},
      complete:()=>{if(revision === generation)ordering.value=false},
    })
  }
  async function loadCollectors(resumeMonitoring=true) {
    stopMonitoring();stopIndexRefresh();indexSubscription?.unsubscribe();ordering.value=false
    const revision=++generation, countRevision=collectorCountRevision;loading.value=true;error.value=''
    try {
      const response=await listWorkspaceCollectors({sorts:[{name:'id',order:'asc'}]})
      if(revision !== generation)return
      if(!response.success)throw new Error(t('collectorWorkspace.loadFailed'))
      collectors.value=response.result || []
      if(countRevision === collectorCountRevision) collectorCountRefreshError.value=''
      if(collector.value)collector.value=collectors.value.find(item=>item.id === collector.value?.id) || collector.value
      if(!pointScope.value)filterCollectors()
      if(resumeMonitoring){subscribeMonitoring();scheduleIndexRefresh()}
    }catch(cause){if(revision === generation)error.value=describe(cause)}
    finally{if(revision === generation)loading.value=false}
  }
  async function syncPointQuery(force=false) {
    if (!options.pagedPoints || initializing.value || !active) return
    const spec=pointQuerySpec()
    if (!force && spec.key === activePointQueryKey) {
      if (!spec.ordinary && pointScope.value && !pointLoading.value) refreshPointIndex()
      return
    }
    const preserveOrder = !spec.ordinary && !ordinaryPoints.value && pointScope.value && pointOwnerId === collector.value?.id
      && (force && activePointQueryKey === spec.key || !!reloadOrderKey && reloadOrderKey === pointOrderContext())
    reloadOrderKey=''
    activePointQueryKey=spec.key
    const revision=++pointGeneration
    // 重排释放上一轮的临时置顶项。尚未完成的定位由各入口监听新查询后继续。
    resetPointLocation()
    cancelPointPaging();stopDetail();stopIndexRefresh();indexSubscription?.unsubscribe();countSubscription?.unsubscribe();ordering.value=false
    cancelPointDetails();firstRange=true;visibleIds=[];retainedDetailIds.clear();pointIndex.value=new Map()
    if (!preserveOrder) pointOrder.value=[]
    ordinaryPoints.value=spec.ordinary
    pointQuery.value=undefined;pointScopeTotal.value=undefined;pointScopeTotalError.value='';ordinaryCounts.value={};pointCountsError.value=''
    if (!pointScope.value) { points.value=[];pointLoading.value=false;return }
    if (!spec.ordinary) { await loadLegacyPoints();return }
    pointQuery.value={ key: spec.key, terms: JSON.parse(JSON.stringify(spec.terms)) }
    pointLoading.value=true;error.value=''
    const drafts=collector.value ? unsavedPoints.value.filter(point=>point.collectorId === collector.value?.id) : []
    const filtered=!!pointSearch.value.length || !!pointState.value
    if (filtered) void loadScopeTotal(collector.value?.id, revision)
    await pointPaging.reset(spec.terms, drafts, pointSort.value === 'favorite' ? [...orderedFavorites] : [])
    if (revision !== pointGeneration) return
    if (!filtered) pointScopeTotal.value=pointPaging.total.value
    pointLoading.value=false
    subscribe();void loadPointDetails()
  }
  async function loadPoints() {
    if (options.pagedPoints) return syncPointQuery(true)
    return loadLegacyPoints()
  }
  const collectorCountRefreshError = ref('')
  let collectorCountRevision = 0
  async function refreshCollectorCounts() {
    const revision = ++collectorCountRevision, directoryRevision = generation
    try {
      const response = await listWorkspaceCollectors({ sorts: [{ name: 'id', order: 'asc' }] })
      if (revision !== collectorCountRevision || directoryRevision !== generation || !active) return
      if (!response.success) throw new Error(t('collectorWorkspace.loadFailed'))
      const counts = new Map((response.result || []).map(item => [item.id, item.pointNumber]))
      collectors.value = collectors.value.map(item => counts.has(item.id) ? { ...item, pointNumber: counts.get(item.id) } : item)
      if (collector.value && counts.has(collector.value.id)) collector.value = { ...collector.value, pointNumber: counts.get(collector.value.id) }
      collectorCountRefreshError.value = ''
    } catch (cause) {
      if (revision === collectorCountRevision && directoryRevision === generation && active) collectorCountRefreshError.value = describe(cause)
    }
  }
  async function refreshPointsAfterWrite() {
    const counts = ordinaryPoints.value ? refreshCollectorCounts() : undefined
    await Promise.all([loadPoints(), counts])
  }
  async function loadLegacyPoints() {
    const current=collector.value,revision=++pointGeneration
    stopDetail();stopIndexRefresh();indexSubscription?.unsubscribe();ordering.value=false
    if(pointOwnerId !== current?.id || !pointScope.value) {
      cancelPointDetails();firstRange=true
      points.value=[];pointOrder.value=[];visibleIds=[];pointIndex.value=new Map()
      pointOwnerId=current?.id
    }
    if(!pointScope.value){pointLoading.value=false;return}
    pointLoading.value=true;error.value=''
    try {
      const response=await listWorkspacePoints({terms:current ? [{column:'collectorId',value:current.id}] : [],sorts:[{name:'id',order:'asc'}]})
      if(revision !== pointGeneration)return
      if(!response.success)throw new Error(t('collectorWorkspace.loadFailed'))
      // The directory is authoritative after import/save; drafts never count as saved points.
      const saved = response.result || []
      if (options.pagedPoints) pointScopeTotal.value=saved.length
      const counts = new Map<string, number>()
      for (const point of saved) {
        const id = current?.id || point.collectorId
        if (id) counts.set(id, (counts.get(id) || 0) + 1)
      }
      collectors.value = collectors.value.map(item => current && item.id !== current.id
        ? item : {...item, pointNumber: counts.get(item.id) || 0})
      if (current) collector.value = {...collector.value!, pointNumber: saved.length}
      const previous = pointsById.value
      const drafts = current ? unsavedPoints.value.filter(point => point.collectorId === current.id) : []
      points.value = [...drafts, ...saved].map(point => shallowReactive({...previous.get(point.id), ...point}))
      const retained=new Set(points.value.map(point=>point.id))
      visibleIds=visibleIds.filter(id=>retained.has(id))
      pointIndex.value=new Map([...pointIndex.value].filter(([id])=>retained.has(id)))
      if(!points.value.some(point=>point.id === selectedPointId.value))selectedPointId.value=''
      if (options.pagedPoints) refreshPointIndex();else filterPoints()
      void loadPointDetails()
    }catch(cause){if(revision === pointGeneration)error.value=describe(cause)}
    finally{if(revision === pointGeneration){pointLoading.value=false;subscribe();scheduleIndexRefresh()}}
  }
  async function initialize() {
    const reloadKey = options.pagedPoints && !ordinaryPoints.value && pointScope.value && activePointQueryKey && pointOwnerId === collector.value?.id
      ? pointOrderContext() : ''
    if (options.pagedPoints) invalidatePointQuery()
    reloadOrderKey = reloadKey
    initializing.value=true
    const results=await Promise.allSettled([listWorkspaceChannels({}),listWorkspaceProviders(),loadCollectors(false)])
    if(results[0].status === 'fulfilled' && results[0].value.success)channels.value=results[0].value.result || []
    if(results[1].status === 'fulfilled' && results[1].value.success)providers.value=results[1].value.result || []
    for(const result of [results[0],results[1]])if(result.status === 'rejected')error.value=describe(result.reason)
    else if(!result.value.success)error.value=t('collectorWorkspace.loadFailed')
    subscribeMonitoring()
    // 首次进入和刷新时，路由会同步恢复目标范围。切换范围已经触发查询时避免重复加载。
    const revision = pointGeneration
    initializing.value = false
    if (!options.pagedPoints && revision === pointGeneration && pointScope.value && !error.value) await loadPoints()
  }
  function select(value?:CollectorObject, channelId='') {
    reloadOrderKey=''
    if (options.pagedPoints) invalidatePointQuery()
    pointTrial.reset()
    countSubscription?.unsubscribe()
    stopIndexRefresh();indexSubscription?.unsubscribe();ordering.value=false;observation.value=undefined;previousObservation=undefined;recordingTarget.value=undefined;recording.value=undefined
    historyPointId.value='';collector.value=value;selectedChannelId.value=value ? '' : channelId;pointSearch.value=[];pointState.value='';selectedPointId.value=''
    if (!options.pagedPoints) void loadPoints()
    if(channelId)filterCollectors()
  }
  /** 启用回执后由现有摘要通道取新一轮，诊断仍可查看带时间的上一帧。 */
  function applyObjectEnablement(kind: WorkspaceObjectKind, id: string, state?: WorkspaceEnablement) {
    const object = savedObject(kind, id)
    if (!object) return
    const key = `${kind}:${id}`
    if (state === 'enabled') {
      awaitingRuntime.add(key)
      if (kind === 'channel') {
        for (const child of collectors.value) {
          if (child.channelId === id && stateValue(child.state) === 'enabled') awaitingRuntime.add(`collector:${child.id}`)
        }
      }
    } else awaitingRuntime.delete(key)
    applyObject(kind, { ...object, state })
    // 重新订阅只替换摘要采样。版本隔离会丢弃此前尚未送达的帧。
    if (state === 'enabled') subscribeMonitoring()
  }
  /** Merge saved configuration without disturbing values, ordering snapshots or the active stream. */
  function applyObject(kind: WorkspaceObjectKind, value: CollectorObject) {
    const merge=(current:CollectorObject)=>({...current,...value,runtime:current.runtime,monitoring:current.monitoring})
    if(kind === 'channel') {
      channels.value=channels.value.map(item=>item.id === value.id ? merge(item) : item)
      collectors.value=collectors.value.map(item=>item.channelId === value.id ? {...item,channelName:value.name} : item)
      if(collector.value?.channelId === value.id)collector.value={...collector.value,channelName:value.name}
    } else {
      collectors.value=collectors.value.map(item=>item.id === value.id ? merge(item) : item)
      if(collector.value?.id === value.id)collector.value=merge(collector.value)
    }
    applyCollectorOrder()
  }
  /** Apply the saved row in place; only the selected point retains its full editing configuration. */
  async function applyPoint(oldId: string, value: PointRow, sourceChanged = false) {
    if(value.collectorId !== pointOwner(oldId)?.id)return
    const previous=pointsById.value.get(oldId)
    const saved={...previous,...value,latest:previous?.latest,runtime:previous?.runtime,monitoring:previous?.monitoring}
    if(selectedPointId.value === oldId) {
      const details=pointDetails.value
      cancelPointDetails()
      pointDetails.value={...details,...saved}
      selectedPointId.value=value.id
    }
    const {configuration,managedConfiguration,metadata,...summary}=saved
    points.value=points.value.map(point=>point.id === oldId ? shallowReactive(summary) as PointRow : point)
    if (locatedPoint.value?.id === oldId) locatedPoint.value=shallowReactive(summary) as PointRow
    if (anchorPoint.value?.id === oldId) anchorPoint.value=shallowReactive(summary) as PointRow
    unsavedPoints.value=unsavedPoints.value.filter(point=>point.id !== oldId)
    visibleIds=visibleIds.map(id=>id === oldId ? value.id : id)
    setOrder(pointOrder,pointOrder.value.map(id=>id === oldId ? value.id : id))
    if (!sourceChanged) return
    // 地址由协议插件解析。修改数据源后只取当前点位的目录信息，保留可视点位的观测订阅。
    const revision = pointGeneration
    try {
      const response = await listWorkspacePoints({
        terms: [{ column: 'collectorId', value: value.collectorId }, { column: 'id', value: value.id }]
      })
      // 实时快照会替换行对象。目录未切换时将结果写入当前行，保留新收到的运行数据。
      const row = pointsById.value.get(value.id)
      if (revision !== pointGeneration || !row) return
      const updated = response.result?.find(item => item.id === value.id)
      if (!response.success || !updated) throw new Error(t('collectorWorkspace.loadFailed'))
      row.address = updated.address
      if (!orderHeld.value) applyPointOrder()
    } catch (cause) {
      if (revision === pointGeneration) error.value = describe(cause)
    }
  }
  function addPointDraft(point: PointRow) {
    unsavedPoints.value = [point, ...unsavedPoints.value]
    points.value = [point, ...points.value]
    // 新建点位没有运行指标，直接插入当前顺序，避免异步排序在编辑期间被冻结。
    pointOrder.value = [point.id, ...pointOrder.value]
    selectedPointId.value = point.id
  }
  function removePointDraft(id:string) {
    if(!id.startsWith('_new:'))return
    unsavedPoints.value=unsavedPoints.value.filter(point=>point.id !== id)
    points.value=points.value.filter(point=>point.id !== id)
    setOrder(pointOrder,pointOrder.value.filter(value=>value !== id))
    if(selectedPointId.value === id)selectedPointId.value=''
  }
  const pointTrial = usePointTrial(updateValues, (owner, ids) => {
    if (owner) return readWorkspacePoints(owner, ids)
    const groups = groupPoints(pointRows(ids))
    return from(groups).pipe(concatMap(([id, rows]) => readWorkspacePoints(id, rows.map(row => row.id))))
  })
  function trial(selectedIds?: string[]) {
    if (!pointScope.value || pointTrial.singles.size) return Promise.resolve(undefined)
    return pointTrial.run(collector.value?.id || '', selectedIds || visibleIds)
  }
  function retryObservation() {
    if (!active || paused.value || document.hidden || !failures.size) return
    // 手动重试只恢复失败的订阅，保留正常流、可视点位和当前诊断目标。
    connectWorkspace()
    if (failures.has('monitoring')) subscribeMonitoring()
    if (failures.has('points')) subscribe()
    if (failures.has('recording')) subscribeRecording()
  }
  function resume() { subscribeMonitoring();subscribe();subscribeRecording();scheduleIndexRefresh() }
  const onVisibility=()=>{if(document.hidden){unsubscribe();stopIndexRefresh()}else resume()}
  document.addEventListener('visibilitychange',onVisibility)
  watch(paused, () => {
    if (paused.value) { unsubscribe(); stopIndexRefresh() }
    else resume()
    if (runtimeFilter(collectorState.value)) applyCollectorOrder()
  })
  watch(points, rows=>{
    const ids=new Set(rows.map(point=>point.id))
    if (locatedPoint.value && ids.has(locatedPoint.value.id)) locatedPoint.value=undefined
    if (anchorPoint.value && ids.has(anchorPoint.value.id)) anchorPoint.value=undefined
  }, {flush:'sync'})
  watch(search,()=>{if(!pointScope.value)updateSearch()})
  watch(pointSearch,()=>{if(pointScope.value)updateSearch()})
  watch(pointSearch,()=>{
    if (options.pagedPoints && activePointQueryKey && pointQuerySpec().key !== activePointQueryKey) invalidatePointQuery()
  }, {flush:'sync'})
  watch([() => collector.value?.id, selectedChannelId, pointSort, pointState], () => {
    if (options.pagedPoints && activePointQueryKey && pointQuerySpec().key !== activePointQueryKey) invalidatePointQuery()
  }, {flush:'sync'})
  watch([() => collector.value?.id, selectedChannelId, pointSort, pointState, initializing], () => {
    if (options.pagedPoints && !initializing.value) void syncPointQuery()
  }, {flush:'post'})
  watch(orderHeld, held => {
    if (held) stopIndexRefresh()
    else {
      applyFavoriteOrder()
      applyCollectorOrder()
      if (pointScope.value) refreshPointIndex(true)
    }
  })
  if (options.favoriteScope) watch(options.favoriteScope, refreshPointFavorites, { immediate: true, flush: 'sync' })
  watch(recordingTarget,()=>{recording.value=undefined;subscribeRecording()})
  watch(selectedPointId,id=>{
    if (anchorPoint.value?.id === id) { locatedPoint.value=anchorPoint.value;anchorPoint.value=undefined }
    else if (locatedPoint.value && locatedPoint.value.id !== id) locatedPoint.value=undefined
  }, {flush:'sync'})
  watch(selectedPointId,()=>{void loadPointDetails();updateVisible.cancel();subscribe()})
  watch(historyPointId, id => {
    const owner = pointOwner(id)
    if (id && owner) historyCache.start(owner.id, id)
    else historyCache.stop()
    historyPaused.value = false
    historyRevision.value = historyCache.revision
    updateVisible.cancel()
    subscribe()
  })
  watch(historyPaused,value=>{historyCache.pause(value);historyRevision.value=historyCache.revision})
  onDeactivated(()=>{historyPointId.value='';historyCache.clear();updateSearch.cancel();pointTrial.reset();active=false;++pointGeneration;resetPointLocation();cancelPointPaging();activePointQueryKey='';pointQuery.value=undefined;cancelPointDetails();unsubscribe();stopIndexRefresh();indexSubscription?.unsubscribe();countSubscription?.unsubscribe();ordering.value=false})
  onActivated(() => {
    refreshPointFavorites()
    if (active) return
    active = true
    if (options.pagedPoints) { subscribeMonitoring();subscribeRecording();void syncPointQuery();return }
    if (pointScope.value && (!collector.value || pointLoading.value)) {
      subscribeMonitoring()
      void loadPoints()
    } else {
      resume()
      void loadPointDetails()
    }
  })
  onBeforeUnmount(()=>{historyCache.clear();updateSearch.cancel();++generation;++pointGeneration;++collectorCountRevision;resetPointLocation();cancelPointPaging();cancelPointDetails();unsubscribe();stopIndexRefresh();indexSubscription?.unsubscribe();countSubscription?.unsubscribe();document.removeEventListener('visibilitychange',onVisibility)})
  return {pointScope,pointOwner,pointsById,savedObject,parentChannel,objectRuntimeState,applyObjectEnablement,favorites,togglePointFavorite,pointFavoriteOrderKey,historyPointId,historyPaused,historyRevision,historyCache,pointTrial,trialState:pointTrial.state,stopTrial:pointTrial.stop,collectors,filteredCollectors,scopedCollectors,channels,providers,points,filteredPoints,locatedPoint,anchorPoint,locatePoint,cancelPointLocation,unsavedPoints,observation,recording,recordingTarget,collector,channel,selectedChannelId,selectedPointId,selectedPoint,selectedLoading,selectedError,loadPointDetails,initializing,loading,pointLoading,ordering,orderHeld,indexTime,error,valueError,retryObservation,paused,total,pointTotal,ordinaryPoints,pointScopeTotal,pointScopeTotalError,retryPointScopeTotal,pointCountsError,collectorCountRefreshError,refreshCollectorCounts,pointQuery,freezePointQuery,pointPageLoading:pointPaging.loading,pointPageError:computed(()=>pointPaging.error.value ? describe(pointPaging.error.value) : ''),pointHasMore:pointPaging.hasMore,loadNextPointPage,retryPointPage,search,pointSearch,collectorMatch,pointMatch,updateSearch,pointState,collectorState,pointSort,collectorSort,stateCounts,loadStateCounts,initialize,loadCollectors,loadPoints,refreshPointsAfterWrite,applyObject,applyPoint,addPointDraft,removePointDraft,select,trial,filterPoints,filterCollectors,setVisiblePoints}
}
