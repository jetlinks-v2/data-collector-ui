import assert from 'node:assert/strict'
import test from 'node:test'
import { workspaceSorts, workspaceSearch, workspaceOrder, workspaceRuntimeIndex, workspaceStateCounts, batchTargets, pointBatchQuery, savedPointIds } from '../utils/workspaceList.ts'

const contains = (column, value) => workspaceSearch([{ column, termType: 'like', value }])
test('local conditions preserve groups, literal text, AND precedence and pending drafts', () => {
  const rows = [
    { id: 'a', name: 'Pump 10%', pointKey: 'pressure', address: '40340' },
    { id: 'b', name: 'Pump 100', pointKey: 'flow', address: '40341' },
    { id: 'c', name: 'Valve', pointKey: 'flow', address: '40340' },
    { id: '_new:1', name: '' }
  ]
  const ids = match => workspaceOrder(rows, 'name', match, '', new Map())
  assert.deepEqual(ids(contains('name', '10%')), ['_new:1', 'a'])
  assert.deepEqual(ids(contains('pointKey', 'PRESSURE')), ['_new:1', 'a'])
  assert.deepEqual(ids(contains('name', 'pressure')), ['_new:1'])
  assert.deepEqual(ids(contains('address', '40340')), ['_new:1', 'a', 'c'])
  assert.deepEqual(ids(contains('id', 'b')), ['_new:1', 'b'])
  const terms = [
    { column: 'name', termType: 'like', value: 'pump' },
    { type: 'or', column: 'address', termType: 'eq', value: '40340' },
    { type: 'and', column: 'pointKey', termType: 'eq', value: 'flow' }
  ]
  assert.deepEqual(ids(workspaceSearch(terms)), ['_new:1', 'a', 'b', 'c'])
  assert.deepEqual(ids(workspaceSearch([{ terms: terms.slice(0, 2) }, terms[2]])), ['_new:1', 'b', 'c'])
  assert.equal(workspaceSearch([{ column: 'name', termType: 'like' }]), undefined)
})
const points = [{ id: 'a', state: { value: 'enabled' } }, { id: 'b', state: 'disabled' }, { id: '_new:1', state: 'disabled' }]
test('state counts equal the searched filter scope and do not guess unloaded runtime',()=>{
  const rows=Array.from({length:1200},(_,i)=>({id:String(i),name:`Area ${i%2}`,state:i%3 ? 'enabled' : 'disabled'}))
  const index=new Map(rows.map((row,i)=>[row.id,{state:i%7===0 ? 'open' : i%11===0 ? 'unavailable' : 'running',priority:i%7===0 ? 0 : 3}]))
  const search=contains('name','Area 1')
  const counts=workspaceStateCounts(rows,search,index)
  for(const [state,count] of Object.entries(counts))assert.equal(count,workspaceOrder(rows,'name',search,state,index).length)
  assert.equal(counts[''],600)
  assert.deepEqual(Object.keys(workspaceStateCounts(rows,undefined,new Map())).sort(),['','disabled','enabled'])
  assert.equal(workspaceStateCounts([],undefined,new Map()).protection,0)
})
test('favorites order only the matching results and retain drafts first', () => {
  const rows = [
    { id: 'b', name: 'Pump B', createTime: 10, state: 'enabled' },
    { id: 'a', name: 'Pump A', createTime: 10, state: 'enabled' },
    { id: 'c', name: 'Pump C', createTime: 20, state: 'enabled' },
    { id: 'd', name: 'Valve', createTime: 30, state: 'enabled' },
    { id: 'e', name: 'Pump E', createTime: 40, state: 'disabled' },
    { id: '_new:1', name: '' },
  ]
  const index = new Map()
  const pinned = new Set(['a', 'b', 'd', 'e', 'missing'])
  assert.deepEqual(workspaceOrder(rows, 'favorite', contains('name', 'Pump'), 'enabled', index, pinned), ['_new:1', 'a', 'b', 'c'])
  assert.deepEqual(workspaceOrder(rows, 'favorite', undefined, '', index, new Set()),
    workspaceOrder(rows, 'newest', undefined, '', index))
})
test('every server sort has an ID tie-breaker', () => {
  for (const sort of ['newest', 'name', 'pointKey']) {
    assert.equal(workspaceSorts(sort).at(-1).name, 'id')
    assert.equal(workspaceSorts(sort)[0].name, sort === 'newest' ? 'createTime' : sort)
  }
})
test('batch actions exclude drafts, invisible IDs and already matching states', () => {
  assert.deepEqual(savedPointIds(points), ['a', 'b'])
  assert.deepEqual(batchTargets(points, ['a','b','_new:1','hidden'], 'enable'), ['b'])
  assert.deepEqual(batchTargets(points, ['a','b'], 'disable'), ['a'])
  assert.deepEqual(batchTargets(points, ['a','b'], 'read'), ['a','b'])
  assert.deepEqual(batchTargets(points, ['a', 'b', '_new:1', 'hidden'], 'delete'), ['a', 'b'])
})
test('batch query requires a nonempty collector and explicit IDs', () => {
  assert.throws(() => pointBatchQuery('collector', []))
  assert.throws(() => pointBatchQuery('', ['a']))
  assert.deepEqual(pointBatchQuery('collector', ['a']).terms, [{ column:'collectorId',value:'collector' }, { column:'id',termType:'in',value:['a'] }])
})

test('global runtime sorting finds an error at the end of a 1200-point directory', () => {
  const directory=Array.from({length:1200},(_,i)=>({id:String(i).padStart(4,'0'),name:'Point '+i,state:'enabled',configuration:{}}))
  const index=new Map(directory.map(row=>[row.id,{state:'running',priority:3,duration:100,gap:1,filtered:0}]))
  index.set('1199',{state:'collectionError',priority:0,duration:5000,gap:5,filtered:12})
  for(const sort of ['attention','duration','gap','filtered'])assert.equal(workspaceOrder(directory,sort,undefined,'',index)[0],'1199')
  assert.deepEqual(workspaceOrder(directory,'name',undefined,'attention',index),['1199'])
  assert.equal(workspaceOrder(directory,'name',undefined,'running',index).length,1199)
  assert.equal(workspaceOrder(directory,'name',undefined,'enabled',new Map()).length,1200)
  assert.equal(workspaceOrder(directory,'name',contains('name','Point 1199'),'',index).length,1)
})

test('unknown measurements sort after measured zero, and protection can be filtered separately', () => {
  const rows=['a','b','c'].map(id=>({id,name:id,configuration:{}}))
  const index=new Map([['a',{state:'running',priority:3}],['b',{state:'open',priority:0,duration:0}],['c',{state:'retrying',priority:1,duration:5}]])
  assert.deepEqual(workspaceOrder(rows,'duration',undefined,'',index),['c','b','a'])
  assert.deepEqual(workspaceOrder(rows,'name',undefined,'protection',index),['b','c'])
  const summary=workspaceRuntimeIndex({...rows[0],runtime:{id:'a',available:true,runtimeState:'running'},latest:{parsedData:new Array(10000)},monitoring:{durationNanos:0,expectedIntervalMillis:100,receivedIntervalNanos:200e6,receivedAgeNanos:300e6}})
  assert.equal(summary.gap,3)
  assert.equal(summary.duration,0)
  assert.equal('latest' in summary,false)
  assert.equal('runtime' in summary,false)
})

test('collector filters use available protection and ignore stale pauses without changing point classification', () => {
  const row = { id: 'c', state: 'enabled', runtime: { available: true, state: 'paused', protectionState: 'open' } }
  const index = new Map([['c', workspaceRuntimeIndex(row)]])
  assert.equal(workspaceStateCounts([row], undefined, index).protection, 1)
  assert.deepEqual(workspaceOrder([row], 'newest', undefined, 'protection', index), ['c'])
  assert.equal(workspaceRuntimeIndex(row, 'point').state, 'paused')
  row.runtime.available = false
  index.set('c', workspaceRuntimeIndex(row))
  assert.equal(workspaceStateCounts([row], undefined, index).unavailable, 1)
  assert.deepEqual(workspaceOrder([row], 'newest', undefined, 'unavailable', index), ['c'])
  assert.equal(workspaceStateCounts([row], undefined, index).enabled, 1)
})
