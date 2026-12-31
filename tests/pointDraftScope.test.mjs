import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { transformSync } from 'esbuild'
import * as vue from 'vue'
import * as lodash from 'lodash-es'
import * as workspace from '../types/workspace.ts'
const { accessValues, stateValue } = workspace
import { processingDraft, processingPending } from '../utils/processingDraft.ts'

const require = createRequire(import.meta.url)
function load(name, mocks) {
  const module = { exports: {} }
  const source = readFileSync(new URL(`../${name}.ts`, import.meta.url), 'utf8')
  new Function('require', 'module', 'exports', transformSync(source, { loader: 'ts', format: 'cjs' }).code)(id => id in mocks ? mocks[id] : require(id), module, module.exports)
  return module.exports
}

const { batchTargets, pointBatchQuery, savedPointIds } = load('utils/workspaceList', {
  '../types/workspace': workspace,
  './workspaceObjectStatus': load('utils/workspaceObjectStatus', { '../types/workspace': workspace })
})

function environment() {
  const previous = globalThis.window, events = new Map(), calls = [], saved = []
  globalThis.window = { addEventListener: (name, handler) => events.set(name, handler), removeEventListener: name => events.delete(name) }
  const translations = { useI18n: () => ({ t: key => key }) }
  const api = { updatePoint: async (id, payload) => { calls.push({ id, payload }); return { success: true } } }
  const { usePointDraft } = load('views/data-collect/hook/usePointDraft', {
    vue: { ...vue, onBeforeUnmount: vue.onScopeDispose }, 'vue-i18n': translations, 'lodash-es': lodash,
    '@jetlinks-web/utils': { onlyMessage() {} }, '../../../api/data-collect/collector': api,
    '../../../types/workspace': { accessValues, stateValue },
    '../../../utils/processingDraft': { processingPending }
  })
  const { useWorkspaceActions } = load('views/data-collect/hook/useWorkspaceActions', {
    'vue-i18n': translations, '@jetlinks-web/utils': { onlyMessage() {} }, '../../../api/data-collect/collector': api,
    '../../../utils/workspaceList': { batchTargets, pointBatchQuery, savedPointIds },
    '../../../types/workspace': workspace, './useWorkspacePointPaging': {queryWorkspacePointTargets:async()=>[]},
  })
  const points = new Map(['a', 'b'].map(owner => [owner, { id: `${owner}:point`, collectorId: owner, name: `Point ${owner}`, provider: 'example', configuration: {}, state: 'disabled', accessModes: ['read'] }]))
  const collector = vue.ref({ id: 'a' }), point = vue.ref(points.get('a')), directory = vue.ref([points.get('a')])
  const data = {
    loadPoints: async () => {}, ordinaryPoints:vue.ref(false), selectedChannelId:vue.ref(''), pointQuery:vue.ref(),
    collector,
    points: directory,
    filteredPoints: directory,
    trialState: vue.ref({ running: false }),
    pointSort: vue.ref('name'),
    pointState: vue.ref(''),
    pointSearch: vue.ref([])
  }
  const scope = vue.effectScope()
  const draft = scope.run(() => usePointDraft(point, collector, async (oldId,value) => {saved.push({oldId,value})}))
  const batch = scope.run(() => useWorkspaceActions(data, draft.hasCurrentChanges, vue.ref(false)))
  return {
    draft,
    batch,
    point,
    collector,
    events,
    calls,
    api,
    saved,
    async select(owner, editing = true) {
      collector.value = { id: owner }; directory.value = [points.get(owner)]
      point.value = editing ? points.get(owner) : undefined
      await vue.nextTick()
    },
    close() { scope.stop(); globalThis.window = previous },
  }
}

test('only a newly created point receives the collector output destination', () => {
  const state = environment()
  try {
    const config = { outputHandler: 'edgeCollectorDataHandler' }
    state.collector.value.configuration = { host: 'collector.local', template: { configuration: config } }
    const created = state.draft.add()
    assert.deepEqual(created.configuration, config)
    assert.deepEqual(state.draft.model.value.configuration, {})
    delete created.configuration.outputHandler
    assert.equal(config.outputHandler, 'edgeCollectorDataHandler')
  } finally {
    state.close()
  }
})

test('another collector draft does not block batch editing, while page exit still protects it', async () => {
  const state = environment()
  try {
    state.draft.model.value.name = 'Unapplied A'
    await state.select('b')
    assert.equal(state.draft.hasChanges.value, true)
    assert.equal(state.draft.hasCurrentChanges.value, false)
    state.batch.start(); assert.equal(state.batch.state.value.selecting, true)
    let prevented = false
    state.events.get('beforeunload')({ preventDefault() { prevented = true } })
    assert.equal(prevented, true, 'background drafts still prevent accidental page loss')
    await state.select('a', false)
    assert.equal(state.draft.hasCurrentChanges.value, true, 'a collapsed draft belongs to its collector')
    state.batch.start(); assert.equal(state.batch.state.value.selecting, false)
    await state.select('a')
    assert.equal(state.draft.model.value.name, 'Unapplied A')
    state.draft.restore()
    assert.equal(state.draft.hasChanges.value, false)
    state.batch.start(); assert.equal(state.batch.state.value.selecting, true)
    assert.deepEqual(state.calls, [], 'opening batch mode never saves a single-point draft')
  } finally { state.close() }
})

test('save completion carries the edited row for count-only updates and the server identity for new points',async()=>{
  const state=environment()
  try {
    state.api.updatePoint = async (id, payload) => {
      state.calls.push({ id, payload })
      return { success: true, result: 1 }
    }
    state.draft.model.value.name='Saved point'
    state.draft.model.value.configuration = { address: 42, outputHandler: 'edgeCollectorDataHandler' }
    state.draft.model.value.features = ['storageData']
    await state.draft.apply(async()=>{})
    assert.equal(state.saved[0].value.id,'a:point')
    assert.equal(state.saved[0].value.name,'Saved point')
    assert.deepEqual(state.saved[0].value.configuration, { address: 42, outputHandler: 'edgeCollectorDataHandler' })
    assert.deepEqual(state.calls[0].payload.features, ['storageData'])
    state.point.value={...state.point.value,id:'_new:test'};await vue.nextTick()
    state.api.savePoint=async()=>({success:true,result:{id:'assigned-id'}})
    await state.draft.apply(async()=>{})
    assert.equal(state.saved[1].oldId,'_new:test')
    assert.equal(state.saved[1].value.id,'assigned-id')
    assert.equal(state.saved[1].value.collectorId,'a')
  } finally {state.close()}
})

test('清空已有名称保留原名用于定位，后续保存不带目录展示地址', async () => {
  const state = environment()
  try {
    state.point.value = { ...state.point.value, id:'meter', address:'30001' }
    await vue.nextTick()
    state.draft.model.value.name = ''
    assert.equal(state.draft.currentDrafts.value[0].name, 'Point a')
    assert.equal(state.draft.model.value.name, '')
    state.draft.model.value.name = 'Meter'
    await state.draft.apply(async () => {})
    assert.equal('address' in state.calls[0].payload, false)
  } finally { state.close() }
})

test('revisiting a cached draft and reverting its values releases the batch lock', async () => {
  const state = environment()
  try {
    state.draft.model.value.name = 'Temporary'
    assert.equal(state.draft.hasPointDraft('a:point'), true)
    await state.select('b')
    assert.equal(state.draft.hasPointDraft('a:point'), true)
    assert.equal(state.draft.hasPointDraft('b:point'), false)
    await state.select('a')
    assert.equal(state.draft.model.value.name, 'Temporary')
    state.draft.model.value.name = 'Point a'
    assert.equal(state.draft.hasPointDraft('a:point'), false)
    assert.equal(state.draft.dirty.value, false)
    assert.equal(state.draft.hasChanges.value, false, 'an active clean model must not remain as a cached dirty draft')
    assert.equal(state.draft.hasCurrentChanges.value, false)
    await state.select('b'); await state.select('a')
    assert.equal(state.draft.hasChanges.value, false)
    assert.equal(state.draft.model.value.name, 'Point a')
  } finally { state.close() }
})

test('restoring or applying the current draft keeps other collectors drafts intact', async () => {
  const state = environment()
  try {
    state.draft.model.value.name = 'Keep A'
    await state.select('b'); state.draft.model.value.name = 'Restore B'
    state.draft.restore()
    assert.equal(state.draft.hasCurrentChanges.value, false)
    assert.equal(state.draft.hasChanges.value, true)
    state.draft.model.value.name = 'Save B'
    await state.draft.apply(async () => {})
    assert.equal(state.draft.hasCurrentChanges.value, false)
    assert.equal(state.draft.hasChanges.value, true)
    assert.equal(state.calls.length, 1)
    assert.equal(state.calls[0].id, 'b:point')
    await state.select('a')
    assert.equal(state.draft.model.value.name, 'Keep A')
    assert.equal(state.draft.hasCurrentChanges.value, true)
  } finally { state.close() }
})

test('unfinished processing edits remain protected within their collector without blocking others', async () => {
  const state = environment()
  try {
    processingDraft(state.draft.model.value).outlier.editing = true
    assert.equal(state.draft.hasCurrentChanges.value, true)
    await state.select('b')
    assert.equal(state.draft.hasChanges.value, true)
    assert.equal(state.draft.hasCurrentChanges.value, false)
    await state.select('a')
    assert.equal(processingDraft(state.draft.model.value).outlier.editing, true)
    processingDraft(state.draft.model.value).outlier.editing = false
    assert.equal(state.draft.hasChanges.value, false)
    assert.equal(state.draft.hasCurrentChanges.value, false)
  } finally { state.close() }
})

test('同一点位按提交顺序保存，发送之后的新输入继续保留', async () => {
  const state = environment()
  try {
    const { draft } = state
    const started = Promise.withResolvers()
    const first = Promise.withResolvers()
    state.api.updatePoint = async (id, payload) => {
      state.calls.push(payload.name)
      if (state.calls.length === 1) { started.resolve(); await first.promise }
      return { success: true, result: 1 }
    }
    draft.model.value.name = 'first'
    const a = draft.apply(async () => {})
    await started.promise
    draft.model.value.name = 'second'
    const b = draft.apply(async () => {})
    await vue.nextTick()
    assert.deepEqual(state.calls, ['first'])
    first.resolve()
    await Promise.all([a, b])
    assert.deepEqual(state.calls, ['first', 'second'])
    assert.equal(draft.dirty.value, false)
    assert.equal(draft.saving.value, false)
    assert.equal(state.saved.at(-1).value.name, 'second')
  } finally { state.close() }
})

test('校验过程中继续输入时不写入未校验的值，保存时切换点位仍保留原点位的新修改', async () => {
  const state = environment()
  try {
    const { draft } = state
    draft.model.value.name = 'A'
    const validating = draft.apply(async () => {})
    draft.model.value.name = 'AB'
    await validating
    assert.equal(state.calls.length, 0)
    const started = Promise.withResolvers()
    const response = Promise.withResolvers()
    state.api.updatePoint = () => { started.resolve(); return response.promise }
    const saving = draft.apply(async () => {})
    await started.promise
    draft.model.value.name = 'ABC'
    await state.select('b')
    response.resolve({ success: true })
    await saving
    assert.equal(draft.model.value.name, 'Point b')
    await state.select('a')
    assert.equal(draft.model.value.name, 'ABC')
    assert.equal(draft.dirty.value, true)
    draft.restore()
    assert.equal(draft.model.value.name, 'AB')
  } finally { state.close() }
})

test('校验或请求失败保留修改及所属点位错误，手动重试成功后解除草稿保护', async () => {
  const state = environment()
  try {
    const { draft } = state
    draft.model.value.name = 'updated'
    await draft.apply(async () => { throw new Error('invalid') })
    assert.equal(state.calls.length, 0)
    assert.equal(draft.error.value, 'invalid')
    state.api.updatePoint = async () => ({ success: false, message: 'failed' })
    await draft.apply(async () => {})
    await state.select('b')
    assert.equal(draft.error.value, '')
    await state.select('a')
    assert.equal(draft.error.value, 'failed')
    assert.equal(draft.model.value.name, 'updated')
    state.api.updatePoint = async () => ({ success: true })
    await draft.apply(async () => {})
    assert.equal(draft.error.value, '')
    assert.equal(draft.hasChanges.value, false)
  } finally { state.close() }
})
