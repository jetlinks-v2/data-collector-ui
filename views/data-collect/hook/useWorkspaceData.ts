import { computed, onActivated, onDeactivated, onBeforeUnmount, ref, shallowReactive, shallowRef, watch, type Ref } from 'vue'
import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import { useI18n } from 'vue-i18n'
import { debounce, throttle } from 'lodash-es'
import { concatMap, concatWith, from, reduce, retry, Subscription, throwError, timer, type Observable } from 'rxjs'
import { connectWorkspace, listWorkspaceChannels, listWorkspaceCollectors, listWorkspacePoints, listWorkspaceProviders, loadWorkspacePoint, observeCollectionWorkspace, queryWorkspaceIndex, readWorkspacePoints } from '../../../api/data-collect/workspace'
import { monitoredObjects } from '../../../utils/runtimeMonitoring'
import { applyObservedValues, observedPoints } from '../../../utils/workspaceObservation'
import { usePointTrial } from './usePointTrial'
import { createPointHistoryCache } from '../../../utils/pointHistoryCache'
import { isSignalPoint, pointObservationMetrics } from '../../../utils/signalObservation'
import { newerPointSample, compareOwnerEpoch } from '../../../utils/pointValue'
import { runtimeFilter, runtimeSort, workspaceSearch, workspaceOrder, workspaceStateCounts, workspaceRuntimeIndex, type WorkspaceRuntimeIndex, type WorkspaceSort } from '../../../utils/workspaceList'
import type { CollectorObject, CollectorObservation, CollectorWorkspaceQuery, PointRow, ProviderDescriptor, RecordingSnapshot, WorkspaceRecordingTarget } from '../../../types/workspace'

/** 轻量目录、单点编辑配置、有限运行索引和可视值流分别管理。 */
export function useWorkspaceData() {
  const { t } = useI18n()
  const collectors = shallowRef<CollectorObject[]>([]), channels = shallowRef<CollectorObject[]>([])
  const providers = shallowRef<ProviderDescriptor[]>([]), points = shallowRef<PointRow[]>([])
  const unsavedPoints = shallowRef<PointRow[]>([]), observation = shallowRef<CollectorObservation>()
  const recording=shallowRef<RecordingSnapshot>(),recordingTarget=shallowRef<WorkspaceRecordingTarget>()
  const collector = shallowRef<CollectorObject>(), selectedPointId = ref(''), selectedChannelId = ref('')
  const pointDetails = shallowRef<PointRow>(), selectedLoading = ref(false), selectedError = ref('')
  const historyPointId = ref(''), historyPaused = ref(false), historyRevision = ref(0), historyCache = createPointHistoryCache()
  const initializing = ref(true), loading = ref(false), pointLoading = ref(false), ordering = ref(false)
  const error = ref(''), paused = ref(false), valueError = ref('')
  const search = shallowRef<ConditionFilterTerm[]>([]), pointSearch = shallowRef<ConditionFilterTerm[]>([])
  const collectorMatch = computed(() => workspaceSearch(search.value))
  const pointMatch = computed(() => workspaceSearch(pointSearch.value))
  const pointState = ref(''), collectorState = ref('')
  // 只有通道层展示采集器列表，根目录和单个采集器共用点位工作区。
  const pointScope = computed(() => !selectedChannelId.value)
  const updateSearch = debounce(() => pointScope.value ? filterPoints() : filterCollectors(), 250)
  const pointSort = ref<WorkspaceSort>('newest'), collectorSort = ref<WorkspaceSort>('newest')
  const orderHeld = ref(false)
  const pointOrder = shallowRef<string[]>([]), collectorOrder = shallowRef<string[]>([])
  const pointsById = computed(() => new Map(points.value.map(point => [point.id,point])))
  const collectorsById = computed(() => new Map(collectors.value.map(item => [item.id, item])))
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
    const row=points.value.find(item=>item.id === selectedPointId.value)
    if(row?.id.startsWith('_new:'))return row
    return row && pointDetails.value?.id === row.id ? {...pointDetails.value,...row} : undefined
  })
  const channel = computed(() => channels.value.find(item => item.id === (collector.value?.channelId || selectedChannelId.value)))
  const scopedCollectors = computed(() => selectedChannelId.value ? collectors.value.filter(item => item.channelId === selectedChannelId.value) : collectors.value)
  const orderedRows = <T extends CollectorObject>(rows:T[], ids:string[]) => {
    const byId = new Map(rows.map(row => [row.id,row]))
    return ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : [])
  }
  const filteredPoints = computed(() => orderedRows(points.value, pointOrder.value))
  const filteredCollectors = computed(() => orderedRows(scopedCollectors.value, collectorOrder.value))
  const total = computed(() => filteredCollectors.value.length), pointTotal = computed(() => filteredPoints.value.filter(point => !point.id.startsWith('_new:')).length)
  const pointIndex = shallowRef(new Map<string,WorkspaceRuntimeIndex>()), collectorIndex = shallowRef(new Map<string,WorkspaceRuntimeIndex>())
  function acceptIndex(target:Ref<Map<string,WorkspaceRuntimeIndex>>,index:Map<string,WorkspaceRuntimeIndex>,baseline:Map<string,WorkspaceRuntimeIndex>) {
    // A stream frame arriving during the finite query owns the newer state for that row.
    for(const [id,value] of target.value)if(value !== baseline.get(id))index.set(id,value)
    target.value=index
  }
  const stateCounts=computed(()=>{
    const rows=pointScope.value ? points.value.filter(point => !point.id.startsWith('_new:')) : scopedCollectors.value
    const index=new Map(pointScope.value ? pointIndex.value : collectorIndex.value)
    for(const row of rows)if(row.runtime && !index.has(row.id))index.set(row.id,workspaceRuntimeIndex(row, pointScope.value ? 'point' : 'collector'))
    return workspaceStateCounts(rows,pointScope.value ? pointMatch.value : collectorMatch.value,index)
  })
  let countSubscription:Subscription|undefined
  /** 打开筛选时只补一轮有限状态快照；可视区继续共用实时流，不订阅全部点位。 */
  function loadStateCounts(open:boolean) {
    countSubscription?.unsubscribe();countSubscription=undefined
    if(!open)return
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
    if(active && !document.hidden && !paused.value && !orderHeld.value && pointScope.value && (runtimeSort(pointSort.value) || runtimeFilter(pointState.value))) {
      indexRefresh=timer(5000).subscribe(()=>refreshPointIndex(true))
    }
  }
  function setOrder(target:Ref<string[]>,ids:string[]) {
    if(ids.length !== target.value.length || ids.some((id,index)=>id !== target.value[index]))target.value=ids
  }
  function applyPointOrder() { if(!orderHeld.value)setOrder(pointOrder,workspaceOrder(points.value,pointSort.value,pointMatch.value,pointState.value,pointIndex.value)) }
  function applyCollectorOrder() { if(!orderHeld.value)setOrder(collectorOrder,workspaceOrder(scopedCollectors.value,collectorSort.value,collectorMatch.value,collectorState.value,collectorIndex.value)) }
  /** Statistic frames update scalar sort keys; high-frequency value frames never enter here. */
  function updateRuntimeOrder(updatedPoints:PointRow[] = []) {
    if(updatedPoints.length) {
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
  let firstRange = true, pointOwnerId: string | undefined
  let configurationRequest: { id: string; controller: AbortController; done: Promise<void> } | undefined
  function cancelPointDetails() {
    configurationRequest?.controller.abort();configurationRequest=undefined
    pointDetails.value=undefined;selectedLoading.value=false;selectedError.value=''
  }
  function loadPointDetails(refresh = false) {
    const id=selectedPointId.value,current=pointOwner(id)
    if (!refresh && configurationRequest && configurationRequest.id === id) return configurationRequest.done
    if (!refresh && pointDetails.value?.id === id && !selectedError.value) return
    if (refresh) configurationRequest?.controller.abort()
    else cancelPointDetails()
    if(!id || !current || id.startsWith('_new:'))return
    const controller = new AbortController()
    selectedLoading.value=true;selectedError.value=''
    const done = fetchPointDetails(current.id, id, controller)
    configurationRequest = { id, controller, done }
    return done
  }
  async function fetchPointDetails(collectorId: string, id: string, request: AbortController) {
    try {
      const response=await loadWorkspacePoint(collectorId,id,request.signal)
      if(request.signal.aborted || pointOwner(id)?.id !== collectorId || selectedPointId.value !== id)return
      if(!response.success || !response.result?.[0])throw new Error(t('collectorWorkspace.loadFailed'))
      const detail = response.result[0]
      const row = pointsById.value.get(id)
      const needsSignal = row && !isSignalPoint(row) && isSignalPoint(detail)
      pointDetails.value=detail
      if (needsSignal) {
        row.inputType = 'signal'
        subscribe()
      }
    } catch(cause) {
      if(!request.signal.aborted && pointOwner(id)?.id === collectorId)selectedError.value=describe(cause)
    } finally {
      if(configurationRequest?.controller === request){configurationRequest=undefined;selectedLoading.value=false}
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
  const failures=new Map<string,string>()
  function feedback(key:string,cause?:unknown) {
    if(cause == null)failures.delete(key);else failures.set(key,describe(cause))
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
      if (!sample || !retained.has(id)) continue
      const runtime = pointsById.value.get(id)?.runtime
      const currentEpoch = runtime?.execution?.ownerEpoch
      if (sample.ownerEpoch != null && compareOwnerEpoch(sample.ownerEpoch, currentEpoch) < 0) continue
      const historyOwner = id === historyPointId.value && pointOwner(id)
      if (historyOwner) {
        const instance = runtime?.metrics?.observations?.signal?.instanceId || runtime?.metrics?.instanceId
        historyCache.append({ collectorId: historyOwner.id, pointId: id, data: sample,
          origin: `${sample.serverId || runtime?.serverId || ''}/${sample.ownerEpoch ?? currentEpoch ?? ''}/${instance || ''}` })
      }
      // 同一刷新窗口也按采集时间保留最新值，避免晚到的旧样本覆盖待显示的新值。
      if(newerPointSample(sample,pending.get(id)))pending.set(id,{...sample,pointId:id})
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
    points.value=points.value.map(point=>{
      if(retained.has(point.id) || !point.latest && !point.runtime)return point
      const {latest,runtime,monitoring,...configuration}=point
      return shallowReactive(configuration)
    })
    if(previousObservation)previousObservation={...previousObservation,nodes:previousObservation.nodes.map(node=>({...node,points:node.points.filter(point=>retained.has(point.id))}))}
    publishObservation()
    if (!ids.length) return
    const streams = new Subscription()
    subscription = streams
    for (const [owner, group] of groupPoints(pointRows(ids))) {
      const pointIds = group.map(row => row.id)
      const query: CollectorWorkspaceQuery = { monitoring: [], observation: {
        id: owner, pointIds, interval: 2000,
        pointMetrics: pointObservationMetrics(group.find(row => row.id === selectedPointId.value)), metrics: [], channelMetrics: [],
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
    // 清除筛选后先用已有索引恢复目录，草稿可立即定位，运行排序再按快照更新。
    if (runtimeSort(pointSort.value) && !pointState.value) applyPointOrder()
    refreshPointIndex()
  }
  function refreshPointIndex(background=false) {
    stopIndexRefresh();indexSubscription?.unsubscribe();ordering.value=false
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
    const revision=++generation;loading.value=true;error.value=''
    try {
      const response=await listWorkspaceCollectors({sorts:[{name:'id',order:'asc'}]})
      if(revision !== generation)return
      if(!response.success)throw new Error(t('collectorWorkspace.loadFailed'))
      collectors.value=response.result || []
      if(collector.value)collector.value=collectors.value.find(item=>item.id === collector.value?.id) || collector.value
      if(!pointScope.value)filterCollectors()
      if(resumeMonitoring){subscribeMonitoring();scheduleIndexRefresh()}
    }catch(cause){if(revision === generation)error.value=describe(cause)}
    finally{if(revision === generation)loading.value=false}
  }
  async function loadPoints() {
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
      filterPoints();void loadPointDetails()
    }catch(cause){if(revision === pointGeneration)error.value=describe(cause)}
    finally{if(revision === pointGeneration){pointLoading.value=false;subscribe();scheduleIndexRefresh()}}
  }
  async function initialize() {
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
    if (revision === pointGeneration && pointScope.value && !error.value) await loadPoints()
  }
  function select(value?:CollectorObject, channelId='') {
    pointTrial.reset()
    countSubscription?.unsubscribe()
    stopIndexRefresh();indexSubscription?.unsubscribe();ordering.value=false;observation.value=undefined;previousObservation=undefined;recordingTarget.value=undefined;recording.value=undefined
    historyPointId.value='';collector.value=value;selectedChannelId.value=value ? '' : channelId;pointSearch.value=[];pointState.value='';selectedPointId.value=''
    void loadPoints()
    if(channelId)filterCollectors()
  }
  /** Merge saved configuration without disturbing values, ordering snapshots or the active stream. */
  function applyObject(kind:'channel'|'collector', value:CollectorObject) {
    const merge=(current:CollectorObject)=>({...current,...value,runtime:current.runtime,monitoring:current.monitoring})
    if(kind === 'channel') {
      channels.value=channels.value.map(item=>item.id === value.id ? merge(item) : item)
      collectors.value=collectors.value.map(item=>item.channelId === value.id ? {...item,channelName:value.name} : item)
      if(collector.value?.channelId === value.id)collector.value={...collector.value,channelName:value.name}
    } else {
      collectors.value=collectors.value.map(item=>item.id === value.id ? merge(item) : item)
      if(collector.value?.id === value.id)collector.value=merge(collector.value)
    }
    collectorOrder.value=workspaceOrder(scopedCollectors.value,collectorSort.value,collectorMatch.value,collectorState.value,collectorIndex.value)
  }
  /** Apply the saved row in place; only the selected point retains its full editing configuration. */
  async function applyPoint(oldId: string, value: PointRow, sourceChanged = false) {
    if(value.collectorId !== pointOwner(oldId)?.id)return
    const previous=pointsById.value.get(oldId)
    const resetSignal = sourceChanged && (isSignalPoint(previous) || !!value.managedConfiguration?.signal?.outputs?.length)
    const saved={...previous,...value,latest:previous?.latest,runtime:previous?.runtime,monitoring:previous?.monitoring}
    if (resetSignal) {
      stopDetail()
      historyCache.invalidate(value.collectorId!, oldId)
      historyRevision.value = historyCache.revision
      if (historyPointId.value === oldId) historyPointId.value = ''
      previousObservation = undefined
      Object.assign(saved, { latest: undefined, runtime: undefined, monitoring: undefined,
        unit: undefined, dataType: undefined, metadata: undefined, inputType: undefined })
    }
    if(selectedPointId.value === oldId) {
      const details=pointDetails.value
      cancelPointDetails()
      pointDetails.value={...details,...saved}
      selectedPointId.value=value.id
    }
    const {configuration,managedConfiguration,metadata,dataType,...summary}=saved
    points.value=points.value.map(point=>point.id === oldId ? shallowReactive(summary) as PointRow : point)
    unsavedPoints.value=unsavedPoints.value.filter(point=>point.id !== oldId)
    visibleIds=visibleIds.map(id=>id === oldId ? value.id : id)
    setOrder(pointOrder,pointOrder.value.map(id=>id === oldId ? value.id : id))
    // 新建提交体没有转换后的输出定义。目录刷新和立即打开的历史共用这次详情查询。
    if (oldId.startsWith('_new:') && selectedPointId.value === value.id && value.managedConfiguration?.signal?.outputs?.length) {
      return loadPointDetails(true)
    }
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
      row.inputType = updated.inputType
      row.unit = updated.unit
      if (!orderHeld.value) applyPointOrder()
    } catch (cause) {
      if (revision === pointGeneration) error.value = describe(cause)
    } finally {
      if (resetSignal && revision === pointGeneration) {
        subscribe()
        if (selectedPointId.value === value.id) await loadPointDetails(true)
      }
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
  watch(paused,()=>{if(paused.value){unsubscribe();stopIndexRefresh()}else resume()})
  watch(search,()=>{if(!pointScope.value)updateSearch()})
  watch(pointSearch,()=>{if(pointScope.value)updateSearch()})
  watch(orderHeld,held=>{if(held)stopIndexRefresh();else{applyCollectorOrder();if(pointScope.value)refreshPointIndex(true)}})
  watch(recordingTarget,()=>{recording.value=undefined;subscribeRecording()})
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
  onDeactivated(()=>{historyPointId.value='';historyCache.clear();updateSearch.cancel();pointTrial.reset();active=false;++pointGeneration;cancelPointDetails();unsubscribe();stopIndexRefresh();indexSubscription?.unsubscribe();countSubscription?.unsubscribe();ordering.value=false})
  onActivated(() => {
    if (active) return
    active = true
    if (pointScope.value && (!collector.value || pointLoading.value)) {
      subscribeMonitoring()
      void loadPoints()
    } else {
      resume()
      void loadPointDetails()
    }
  })
  onBeforeUnmount(()=>{historyCache.clear();updateSearch.cancel();++generation;++pointGeneration;cancelPointDetails();unsubscribe();stopIndexRefresh();indexSubscription?.unsubscribe();countSubscription?.unsubscribe();document.removeEventListener('visibilitychange',onVisibility)})
  return {pointScope,pointOwner,pointsById,historyPointId,historyPaused,historyRevision,historyCache,pointTrial,trialState:pointTrial.state,stopTrial:pointTrial.stop,collectors,filteredCollectors,scopedCollectors,channels,providers,points,filteredPoints,unsavedPoints,observation,recording,recordingTarget,collector,channel,selectedChannelId,selectedPointId,selectedPoint,selectedLoading,selectedError,loadPointDetails,initializing,loading,pointLoading,ordering,orderHeld,indexTime,error,valueError,retryObservation,paused,total,pointTotal,search,pointSearch,collectorMatch,pointMatch,updateSearch,pointState,collectorState,pointSort,collectorSort,stateCounts,loadStateCounts,initialize,loadCollectors,loadPoints,applyObject,applyPoint,addPointDraft,removePointDraft,select,trial,filterPoints,filterCollectors,setVisiblePoints}
}
