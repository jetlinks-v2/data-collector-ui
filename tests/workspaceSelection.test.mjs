import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as vue from 'vue'
import { transformSync } from 'esbuild'

const require = createRequire(import.meta.url)
const directory = new URL('../views/data-collect/hook/', import.meta.url)
function load(name, mocks) {
  const module = { exports: {} }
  const source = readFileSync(new URL(name + '.ts', directory), 'utf8')
  const dependencies = name === 'useWorkspaceActions' ? {
    '../../../types/workspace': load('../../../types/workspace', {}),
    './useWorkspacePointPaging': { queryWorkspacePointTargets: async () => [] },
    ...mocks,
  } : name === '../../../utils/workspaceList'
    ? { ...mocks, './workspaceObjectStatus': load('../../../utils/workspaceObjectStatus', mocks) }
    : mocks
  new Function('require', 'module', 'exports', transformSync(source, { loader: 'ts', format: 'cjs' }).code)(id => id in dependencies ? dependencies[id] : require(id), module, module.exports)
  return module.exports
}
const translations = { useI18n: () => ({ t: key => key }) }

test('selection is explicit, stable across telemetry, scoped to filtered points and cleared on exit', async () => {
  const workspace = load('../../../types/workspace', {})
  const { batchTargets, pointBatchQuery, savedPointIds } = load('../../../utils/workspaceList', { '../types/workspace': workspace })
  const calls = []
  const { useWorkspaceActions } = load('useWorkspaceActions', {
    'vue-i18n': translations, '@jetlinks-web/utils': { onlyMessage() {} },
    '../../../api/data-collect/collector': { enablePoints: async query => { calls.push(query); return { success: true, result: 2 } } },
    '../../../utils/workspaceList': { batchTargets, pointBatchQuery, savedPointIds },
  })
  const points = vue.ref([{ id: 'a', state: 'disabled' }, { id: 'b', state: 'disabled' }, { id: '_new:1' }])
  const data = { ordinaryPoints:vue.ref(false), pointQuery:vue.ref(), selectedChannelId:vue.ref(''), trialState:vue.ref({running:false,error:''}), filteredPoints: points, points, collector: vue.ref({ id: 'collector' }), pointSort: vue.ref('name'), pointState: vue.ref(''), pointSearch: vue.ref([]), loadPoints: async () => {} }
  const dirty = vue.ref(false), scope = vue.effectScope()
  const batch = scope.run(() => useWorkspaceActions(data, dirty, vue.ref(false)))
  try {
    batch.toggle('a')
    assert.deepEqual(batch.state.value.keys, [], 'browsing cannot silently select points')
    batch.start(); batch.toggle('a')
    assert.equal(batch.state.value.selecting, true)
    assert.deepEqual(batch.state.value.keys, ['a'])
    const pendingDelete = batch.state.value.keys
    points.value = points.value.map(point => ({ ...point, latest: { parsedData: 42 } }))
    await vue.nextTick()
    assert.deepEqual(batch.state.value.keys, ['a'], 'live values preserve selection')
    assert.equal(batch.state.value.keys, pendingDelete, 'live values preserve a pending delete confirmation')
    batch.all()
    assert.deepEqual(batch.state.value.keys, ['a', 'b'], 'all includes filtered saved points only')
    assert.notEqual(batch.state.value.keys, pendingDelete, 'a changed selection invalidates the old confirmation')
    assert.deepEqual(calls, [], 'selection never executes an action')
    await batch.run('enable')
    assert.deepEqual(calls[0].terms, [{ column: 'collectorId', value: 'collector' }, { column: 'id', termType: 'in', value: ['a', 'b'] }])
    data.pointScope = vue.ref(true)
    data.collector.value = undefined
    await vue.nextTick()
    batch.start(); batch.all()
    await batch.run('enable')
    assert.deepEqual(calls[1].terms, [{ column: 'id', termType: 'in', value: ['a', 'b'] }])
    batch.toggle('a'); data.pointSearch.value = [{column:'name',termType:'like',value:'b'}]; await vue.nextTick()
    assert.equal(batch.state.value.selecting, false)
    assert.deepEqual(batch.state.value.keys, [])
    dirty.value = true; batch.start()
    assert.equal(batch.state.value.selecting, false, 'a dirty draft must be applied before batch mode')
    dirty.value = false; batch.start(); batch.toggle('b'); batch.clear()
    assert.equal(batch.state.value.selecting, false)
    assert.deepEqual(batch.state.value.keys, [])
  } finally { scope.stop() }
})

test('point clicks browse normally and select in batch mode without opening or replacing the editor', async () => {
  const selecting = vue.ref(false), toggled = []
  const batch = { busy: vue.ref(false), state: vue.computed(() => ({ selecting: selecting.value })), start: () => { selecting.value = true }, clear: () => { selecting.value = false }, toggle: id => toggled.push(id) }
  const data = { pointLoading:vue.ref(false), addPointDraft:point => { data.points.value.push(point); data.selectedPointId.value = point.id },
    removePointDraft:id => { data.points.value = data.points.value.filter(row => row.id !== id) },
    orderHeld: vue.ref(false), collector: vue.ref(), points: vue.ref([]), selectedPointId: vue.ref(''), selectedPoint: vue.ref(), paused: vue.ref(false), observation: vue.ref() }
  const lifecycle = { ...vue, provide() {}, onMounted() {}, onBeforeUnmount() {} }
  const { useCollectionWorkspace } = load('useCollectionWorkspace', {
    vue: lifecycle, 'vue-i18n': translations, 'vue-router': { onBeforeRouteLeave() {} }, 'ant-design-vue': { Modal: {} },
    './useWorkspaceData': { useWorkspaceData: () => data }, './useWorkspaceRuntime': { useWorkspaceRuntime: () => ({ close() {} }) },
    './usePointDraft': { usePointDraft: () => ({ hasChanges: vue.ref(false), saving: vue.ref(false), model: vue.ref(), dirty: vue.ref(false),
      add() { this.model.value = {id:'_new:test'}; return this.model.value }
    }) }, './useWorkspaceActions': { useWorkspaceActions: () => batch }, '../data': {},
    './useWorkspaceRoute': { useWorkspaceRoute: (_data, apply, canSelect) => ({ parentScope:vue.ref({scopeType:'all',scopeId:''}), select:async (...args) => { if (await canSelect()) apply(...args) } }) },
  })
  const previous = globalThis.window
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  const scope = vue.effectScope()
  try {
    const workspace = scope.run(() => useCollectionWorkspace())
    workspace.selectPoint('a')
    assert.equal(workspace.editingId.value, 'a')
    workspace.selectPoint('a')
    assert.equal(workspace.editingId.value, '', 'wide-screen cards toggle the same inline editor')
    workspace.selectPoint('a')
    assert.equal(workspace.editingId.value, 'a')
    workspace.startBatch()
    assert.equal(workspace.editingId.value, '')
    workspace.selectPoint('b'); await vue.nextTick()
    assert.deepEqual(toggled, ['b'])
    assert.equal(workspace.editingId.value, '')
    assert.equal(data.selectedPointId.value, 'a', 'batch selection leaves the detail model intact')
    batch.busy.value = true; workspace.selectPoint('c')
    assert.deepEqual(toggled, ['b'], 'executing actions cannot change selection')
    workspace.addPoint()
    assert.equal(data.points.value.length, 0)
    assert.equal(selecting.value, true)
    batch.busy.value = false
    workspace.addPoint()
    assert.equal(selecting.value, false)
    assert.equal(workspace.editingId.value, '_new:test')
    assert.equal(data.points.value.length, 1)
    workspace.closePoint(false)
    assert.equal(data.points.value.length, 0)
    workspace.addPoint()
    workspace.draft.dirty.value = true
    workspace.closePoint(false)
    assert.equal(workspace.editingId.value, '')
    assert.equal(data.points.value.length, 1)
  } finally { scope.stop(); globalThis.window = previous }
})

test('return restores the source list and commits pending batch input before leave protection', async () => {
  const channel={id:'c',name:'Channel'},batch={busy:vue.ref(false),state:vue.ref({selecting:false})}
  const data={orderHeld:vue.ref(false),collector:vue.ref(),channels:vue.ref([channel]),selectedChannelId:vue.ref('c'),points:vue.ref([]),selectedPointId:vue.ref(''),selectedPoint:vue.ref(),paused:vue.ref(false),observation:vue.ref(),search:vue.ref([{column:'name',termType:'like',value:'pump'}]),collectorState:vue.ref('attention'),collectorSort:vue.ref('name')}
  data.select=(collector,channelId)=>{data.collector.value=collector;data.selectedChannelId.value=collector?'':channelId}
  let confirmations=0,commits=0,risk=false
  const {useCollectionWorkspace}=load('useCollectionWorkspace',{
    vue:{...vue,provide(){},onMounted(){},onBeforeUnmount(){}},'vue-i18n':translations,'vue-router':{onBeforeRouteLeave(){}},'ant-design-vue':{Modal:{confirm(options){confirmations++;options.onCancel()}}},
    './useWorkspaceData':{useWorkspaceData:()=>data},'./useWorkspaceRuntime':{useWorkspaceRuntime:()=>({close(){}})},'./usePointDraft':{usePointDraft:()=>({hasChanges:vue.ref(false),hasCurrentChanges:vue.ref(false),saving:vue.ref(false),model:vue.ref(),dirty:vue.ref(false)})},'./useWorkspaceActions':{useWorkspaceActions:()=>batch},'../data':{},
    './useWorkspaceRoute':{useWorkspaceRoute:(_data,apply,canSelect)=>({parentScope:vue.ref({scopeType:'channel',scopeId:'c'}),select:async(...args)=>{if(await canSelect())apply(...args)}})},
  })
  const previous=globalThis.window
  globalThis.window={addEventListener(){},removeEventListener(){}}
  const scope=vue.effectScope(),workspace=scope.run(()=>useCollectionWorkspace())
  try {
    workspace.content.value={scrollTop:84}
    await workspace.select({id:'a',channelId:'c'});await vue.nextTick()
    assert.equal(workspace.content.value.scrollTop,0)
    data.search.value=[];data.collectorState.value='';data.collectorSort.value='created'
    workspace.configurationEditor.value={dirty:false,saving:false,prepareLeave(){commits++;this.dirty=risk}}
    risk=true
    await workspace.returnToList();await vue.nextTick()
    assert.equal(data.collector.value.id,'a');assert.equal(confirmations,1);assert.equal(commits,1)
    workspace.configurationEditor.value.saving=true
    await workspace.returnToList();assert.equal(commits,1,'saving cannot prepare or leave the editor')
    workspace.configurationEditor.value.saving=false;risk=false
    await workspace.returnToList();await vue.nextTick()
    assert.equal(data.collector.value,undefined);assert.equal(data.selectedChannelId.value,'c')
    assert.equal(data.search.value[0].value,'pump');assert.equal(data.collectorState.value,'attention');assert.equal(data.collectorSort.value,'name');assert.equal(workspace.content.value.scrollTop,84)
  } finally {scope.stop();globalThis.window=previous}
})

test('删除完成后恢复普通工具栏，部分成功时保留剩余点位和反馈', async t => {
  const workspace = load('../../../types/workspace', {})
  const notices = []
  const points = vue.ref([{id:'a'}, {id:'b'}, {id:'c'}])
  const { useWorkspaceActions } = load('useWorkspaceActions', {
    'vue-i18n': translations,
    '@jetlinks-web/utils': { onlyMessage: message => notices.push(message) },
    '../../../api/data-collect/collector': { deletePoints: async () => ({success:true,result:1}) },
    '../../../utils/workspaceList': load('../../../utils/workspaceList', { '../types/workspace': workspace })
  })
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const batch = scope.run(() => useWorkspaceActions({
    collector: vue.ref({id:'collector'}), points, filteredPoints: points,
    ordinaryPoints:vue.ref(false), pointQuery:vue.ref(), selectedChannelId:vue.ref(''), trialState: vue.ref({running:false}), pointSort: vue.ref('name'), pointState: vue.ref(''), pointSearch: vue.ref([]),
    loadPoints: async () => { points.value = points.value.slice(1) }
  }, vue.ref(false), vue.ref(false)))
  batch.start()
  batch.check(['a','b'])
  await batch.run('delete')
  assert.deepEqual(batch.state.value.keys, ['b'])
  assert.equal(batch.state.value.selecting, true)
  assert.equal(batch.state.value.feedback, 'collectorPointDelete.result')
  assert.equal(notices.length, 0)
  await batch.run('delete')
  assert.equal(batch.state.value.selecting, false)
  assert.deepEqual(batch.state.value.keys, [])
  assert.equal(batch.state.value.feedback, '')
  assert.deepEqual(notices, ['collectorPointDelete.result'])
  batch.start()
  assert.equal(batch.state.value.feedback, '')
})
