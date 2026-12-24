import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {transformSync} from 'esbuild'
import {Observable,lastValueFrom} from 'rxjs'
import * as observation from '../utils/workspaceObservation.ts'
import * as monitoring from '../utils/runtimeMonitoring.ts'
import * as list from '../utils/workspaceList.ts'
const require=createRequire(import.meta.url)
const source=readFileSync(new URL('../api/data-collect/workspace.ts',import.meta.url),'utf8')

test('global index requests are finite, value-free, and limited to two batches of 200 at once',async()=>{
  const calls=[]
  let active=0,maximum=0
  const module={exports:{}}
  new Function('require','module','exports',transformSync(source,{loader:'ts',format:'cjs'}).code)(id=>{
    if(id === '@jetlinks-web/core')return {request:{}}
    if(id === '@jetlinks-web-core/utils/json')return {parseJsonWithPrecision:JSON.parse}
    if(id === '@jetlinks-web-core/utils/ndjson-precision')return {postRuntimeNdJson:()=>{throw new Error('index queries must not read sample values')}}
    if(id === '@jetlinks-web-core/utils/ndjson')return {createRuntimeNdJson:()=>({post:(url,body)=>new Observable(subscriber=>{
      calls.push(body);active++;maximum=Math.max(maximum,active)
      const timer=setTimeout(()=>{
        subscriber.next({timestamp:100,nodes:[{serverId:'n',collector:{id:'collector',available:true},points:body.pointIds.map(id=>({id,runtime:{id,serverId:'n',available:true,state:'running',runtimeState:'running',metrics:{values:{lastDataTime:{available:true,value:100}}},currentFailure:id === '1199' ? {code:1,reason:'test'} : undefined}}))}]})
        subscriber.complete()
      },1)
      return ()=>{clearTimeout(timer);active--}
    })})}
    if(id.endsWith('/utils/workspaceObservation'))return observation
    if(id.endsWith('/utils/runtimeMonitoring'))return monitoring
    if(id.endsWith('/utils/workspaceList'))return list
    return require(id)
  },module,module.exports)
  const rows=Array.from({length:1200},(_,i)=>({id:String(i),name:String(i),configuration:{}}))
  const index=await lastValueFrom(module.exports.queryWorkspaceIndex(rows,'collector'))
  assert.equal(index.size,1200)
  assert.equal(calls.length,6)
  assert.equal(maximum,2)
  assert.equal(active,0)
  for(const call of calls){
    assert.equal(call.interval,0)
    assert.equal(call.includeData,false)
    assert.equal(call.includeObjects,false)
    assert.equal(call.includeRawData,false)
    assert.ok(call.pointIds.length <= 200)
    assert.deepEqual(call.metrics,[])
    for (const key of list.pointAttentionMetrics) assert.ok(call.pointMetrics.includes(key), key)
  }
  assert.deepEqual(list.workspaceOrder(rows,'name',undefined,'attention',index),['1199'])
})

test('跨采集器概览、异常筛选和状态数量使用相同的采样与故障判定', () => {
  const rows = [
    ['a', 'disabled'], ['a', 'unavailable'], ['a', 'noSample'],
    ['b', 'late'], ['b', 'failed'], ['b', 'healthy'], ['b', 'onTime'],
  ].map(([collectorId, id]) => ({ id, name: id, collectorId, state: id === 'disabled' ? 'disabled' : 'enabled' }))
  const index = new Map()
  const overview = []
  for (const owner of ['a', 'b']) {
    const group = rows.filter(row => row.collectorId === owner)
    const points = group.map(({ id }) => {
      const metrics = { lastDataTime: id === 'noSample' ? null : 100, scheduledHere: 1, scheduledSamples: 2,
        expectedIntervalMillis: 1000, scheduledAgeNanos: id === 'late' ? 2100e6 : 2000e6 }
      return { id, runtime: {
        id, serverId: 'n', available: id !== 'unavailable', runtimeState: 'running',
        currentFailure: id === 'failed' ? { reason: 'offline' } : null,
        metrics: { values: Object.fromEntries(Object.entries(metrics).map(([key,value]) => [key, { available: true, value }])) },
      } }
    })
    const frame = { timestamp: 200, nodes: [{ serverId: 'n', points }] }
    for (const row of observation.observedPoints(group, frame)) index.set(row.id, list.workspaceRuntimeIndex(row, 'point'))
    for (const point of points) if (point.id !== 'noSample') point.lastData = { timestamp: 100, parsedData: 0 }
    overview.push(...observation.observedPoints(group, frame))
  }
  const expected = ['disabled', 'failed', 'late', 'noSample', 'unavailable']
  assert.deepEqual(overview.filter(list.pointNeedsAttention).map(row => row.id).sort(), expected)
  assert.deepEqual(list.workspaceOrder(rows, 'name', undefined, 'attention', index).sort(), expected)
  assert.equal(list.workspaceStateCounts(rows, undefined, index).attention, expected.length)
  assert.equal(list.pointNeedsAttention({ state: 'enabled' }), false, '首帧尚未到达')
})
