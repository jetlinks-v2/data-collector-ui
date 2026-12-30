import type { CollectorObject, CollectorObservation, EntityKind, PointRow, RuntimeSnapshot } from '../types/workspace'
import { metricValue, monitoredObjects, selectRuntime } from './runtimeMonitoring'
import { compareOwnerEpoch, newerPointSample } from './pointValue'
import { isSignalPoint } from './signalObservation'

// 待确认的实时值只属于这一轮快照，断线或缺轮后不能沿用。
const rollbackCandidates = new WeakMap<RuntimeSnapshot, NonNullable<PointRow['latest']>>()

/** 按ID更新已响应化的点位；高频值流不替换目录数组，也不触发排序或虚拟行重建。 */
export function applyObservedValues(points:ReadonlyMap<string,PointRow>,data:Iterable<NonNullable<CollectorObservation['data']>[number]>):void {
  for(const sample of data){
    const point=sample.pointId ? points.get(sample.pointId) : undefined
    if(point && (!point.channelId || !sample.channelId || point.channelId === sample.channelId)
      && newerPointSample(sample,point.latest))point.latest=sample
  }
}

/** 数据事件只更新最新值；延迟到达的快照不得覆盖已经推送的新样本。 */
export function observedValues(points:PointRow[],data:NonNullable<CollectorObservation['data']>):PointRow[] {
  const samples=new Map(data.map(sample=>[sample.pointId,sample]))
  return points.map(point=>{
    const sample=samples.get(point.id)
    return sample && (!point.channelId || !sample.channelId || point.channelId === sample.channelId)
      && newerPointSample(sample,point.latest) ? {...point,latest:sample} : point
  })
}

/** 以同一轮完整节点集合反显状态；已迁走节点不会继续作为当前状态来源。 */
export function observedRuntime(observation:CollectorObservation|undefined, kind:EntityKind, id:string):RuntimeSnapshot|undefined {
  const values=observation?.nodes.flatMap(node=>kind === 'point' ? node.points.filter(point=>point.id === id).map(point=>point.runtime) : node[kind]?.id === id ? [node[kind]!] : []) || []
  // 完整一轮中缺失的对象已不可观测，不能继续显示上一轮的 running。
  return selectRuntime(values) || (observation ? {id,serverId:observation.nodes[0]?.serverId || '',available:false} : undefined)
}

export function withObservedRuntime<T extends CollectorObject>(object:T,runtime?:RuntimeSnapshot):T {
  return runtime ? {...object,runtime,runningState:runtime.state || object.runningState} : object
}

export function observedPoints(points:PointRow[],observation:CollectorObservation,previous?:CollectorObservation):PointRow[] {
  if(observation.data)return observedValues(points,observation.data)
  const round=(value:CollectorObservation)=>({timestamp:value.timestamp,snapshots:value.nodes.flatMap(node=>node.points.map(point=>point.runtime))})
  const rows = monitoredObjects(points,round(observation),previous ? round(previous) : undefined,'point')
  // 调度模式下，备用节点可能仍持有旧段时间更大的结果。沿用监控已经选出的执行实例。
  const owners = new Map(rows.filter(row => row.runtime?.execution && isSignalPoint(row)).map(row => [row.id, row]))
  const latest=new Map<string,CollectorObservation['nodes'][number]['points'][number]>()
  for(const node of observation.nodes)for(const sample of node.points){
    const owner = owners.get(sample.id)
    if (owner && (!owner.monitoring?.nodeCount || sample.runtime !== owner.runtime
      || compareOwnerEpoch(sample.lastData?.ownerEpoch, sample.runtime.execution?.ownerEpoch) !== 0)) continue
    const before=latest.get(sample.id)
    if(!before || sample.runtime.available && (!before.runtime.available || sample.lastData
      && newerPointSample(sample.lastData,before.lastData)))latest.set(sample.id,sample)
  }
  return rows.map((point,index)=>{
    const current=latest.get(point.id)
    if (!current?.lastData) return point
    const sample = current.lastData
    if (newerPointSample(sample, point.latest)) return { ...point, latest: sample }
    // 列表只投影根指标，与编辑器共用已确认的最近结果时间。
    const before = points[index].runtime
    if (point.latest && isSignalPoint(point) && current.runtime === point.runtime && current.runtime.available
      && compareOwnerEpoch(sample.ownerEpoch, point.latest.ownerEpoch) === 0
      && metricValue(current.runtime.metrics, 'lastDataTime') === sample.timestamp) {
      if (before?.available && before.serverId === current.runtime.serverId
        && before.metrics?.instanceId === current.runtime.metrics?.instanceId
        && (metricValue(before.metrics, 'lastDataTime') === point.latest.timestamp
          || rollbackCandidates.get(before) === point.latest)) return { ...point, latest: sample }
      rollbackCandidates.set(current.runtime, point.latest)
    }
    return point
  })
}
