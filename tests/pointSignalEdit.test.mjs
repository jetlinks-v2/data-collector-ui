import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { transformSync } from 'esbuild'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as vue from 'vue'
import * as lodash from 'lodash-es'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../views/data-collect/', import.meta.url))
const settle = () => new Promise(resolve => setImmediate(resolve))

// Use the editor's real setup, form event channel, processing validation and draft persistence.
// No protocol-specific configuration key is needed, even for a native signal.
function environment(t, initial, mount = true) {
  const provided = {}, requests = [], saves = [], cache = new Map()
  const api = {
    queryPointMetadata: (_, input) => new Promise(resolve => requests.push({ input, resolve })),
    getPointDataType: async () => ({ success: true, result: { dataType: { id: 'double' } } }),
    updatePoint: async (_, point) => { saves.push(point); return { success: true } },
    savePoint: async point => { saves.push(point); return { success: true } }
  }
  function load(path) {
    if (cache.has(path)) return cache.get(path)
    let source = readFileSync(path, 'utf8')
    if (path.endsWith('.vue')) source = compileScript(parse(source, { filename: path }).descriptor, { id: 'point-edit' }).content
    const module = { exports: {} }
    new Function('require', 'module', 'exports', 'window', transformSync(source, { loader: 'ts', format: 'cjs' }).code)(name => {
      if (name === 'vue') return { ...vue, provide: (key, value) => { provided[key] = value }, onBeforeUnmount: vue.onScopeDispose }
      if (name === 'vue-i18n') return { useI18n: () => ({ t: key => key }) }
      if (name === 'lodash-es') return lodash
      if (name === '@jetlinks-web-core/store') return { useAuthStore: () => ({ hasPermission: () => true }) }
      if (name === '@jetlinks-web-core/components/Expression') return { useExpressionFunctions: () => ({ functions: vue.ref([]) }) }
      if (name === '@jetlinks-web/utils') return { onlyMessage() {} }
      if (name.endsWith('/api/data-collect/collector')) return api
      if (name.endsWith('/utils/utils')) return { devGetProtocol: async () => '<template />' }
      if (name.endsWith('/data')) return { DATA_COLLECTOR_SAVE_TYPE: 'save-type' }
      if (name.endsWith('.vue') || name.endsWith('/RenderComponents')) return {}
      return name.startsWith('.') ? load(resolve(dirname(path), name + '.ts')) : require(name)
    }, module, module.exports, { addEventListener() {}, removeEventListener() {} })
    cache.set(path, module.exports)
    return module.exports
  }
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  return scope.run(() => {
    const point = vue.ref({ id: 'p', name: 'Point', provider: 'test', configuration: {}, accessModes: ['read'], ...initial })
    const collector = vue.ref({ id: 'c', configuration: {} })
    const { usePointDraft } = load(resolve(root, 'hook/usePointDraft.ts'))
    const draft = usePointDraft(point, collector, async () => {})
    const model = draft.model.value
    const Editor = load(resolve(root, 'components/workspace/PointEditor.vue')).default
    const editor = Editor.setup({
      model, resolved: point.value, collector: collector.value,
      get dirty() { return draft.dirty.value }, get saving() { return draft.saving.value }
    }, { expose() {}, emit(event, value) { if (event === 'apply') void draft.apply(value) } })
    const rules = load(resolve(root, 'hook/useProcessingRules.ts')).useProcessingRules(() => model, () => editor.plugin.capabilities.value)
    editor.form.value = { async validate() {} }
    editor.rules.value = { error: rules.error, validate: rules.validate }
    const update = provided['point-metadata-events'].pointMetadataEvents
    if (mount) editor.ready()
    const change = configuration => {
      editor.beginEdit()
      model.configuration = configuration
      return update(model.provider, { configuration })
    }
    return { editor, model, rules, requests, saves, change, update, plugin: editor.plugin }
  })
}

test('native signal requires features and persists only the draft, with one or both result fields', async t => {
  const { editor, requests, saves, rules, model } = environment(t, {
    id: '_new:1', configuration: { channel: 'a' }, inputType: 'signal', unit: 'g', dataType: { type: 'object' }
  })
  await settle()
  requests[0].resolve({ success: true, result: { dataType: { type: 'signal', unit: 'g' } } })
  await settle()
  assert.deepEqual(model.accessModes, ['subscribe'])
  assert.equal(rules.waveInput.value, true)
  for (const invalid of [[], ['rms', 'rms'], ['other']]) {
    rules.waveOutputs.value = invalid
    editor.apply()
    await settle()
    assert.equal(saves.length, 0)
  }
  rules.waveOutputs.value = ['rms']
  editor.apply()
  rules.waveOutputs.value = ['peak']
  rules.storageValues.value = ['storageData']
  await settle()
  assert.equal(saves.length, 0, 'creation remains explicit')
  editor.apply()
  await settle()
  assert.deepEqual(saves[0].managedConfiguration.signal.outputs, ['peak'])
  assert.deepEqual(saves[0].features, ['storageData'])
  assert.deepEqual(saves[0].configuration, { channel: 'a' })
  for (const key of ['metadata', 'inputType', 'dataType', 'unit']) assert.equal(key in saves[0], false)
})

test('all window features support individual and combined selection with localized calculation guidance', async t => {
  const { rules, editor, saves } = environment(t, {
    id: '_new:features', metadata: { dataType: { type: 'signal', unit: 'g' } }
  })
  await settle()
  const outputs = ['rms', 'peak', 'mean', 'min', 'max', 'peakToPeak', 'acRms', 'crestFactor']
  for (const id of outputs) {
    rules.waveOutputs.value = [id]
    await rules.validate()
  }
  for (const invalid of [['crestFactor', 'crestFactor'], []]) {
    rules.waveOutputs.value = invalid
    await assert.rejects(rules.validate(), /collectorWaveEdit.required/)
  }
  for (const unsupported of [['mean', 'unknown'], ['acRMS']]) {
    rules.waveOutputs.value = unsupported
    await assert.rejects(rules.validate(), /collectorWaveEdit.unknownOutputs/)
  }
  rules.waveOutputs.value = outputs
  editor.apply()
  await settle()
  assert.deepEqual(saves[0].managedConfiguration.signal.outputs, outputs)
  for (const locale of ['zh', 'zh-TW', 'en', 'ja', 'ko']) {
    const messages = JSON.parse(readFileSync(new URL(`../locales/lang/${locale}.json`, import.meta.url), 'utf8')).collectorWaveEdit
    for (const key of [...outputs, 'calculation', 'rmsCalculation', 'crestCalculation', 'zeroWindow']) {
      assert.ok(messages[key]?.trim(), `${locale} lacks ${key}`)
    }
  }
})

test('an unrecognized saved feature blocks automatic and explicit updates without rewriting the selection', async t => {
  const { model, rules, editor, saves } = environment(t, {
    metadata: { dataType: { type: 'signal' } }, accessModes: ['subscribe'],
    managedConfiguration: { signal: { outputs: ['max', 'futureFeature', 'peak'] } }
  })
  await settle()
  editor.beginEdit()
  model.name = 'Renamed'
  await settle()
  assert.equal(rules.waveError.value, 'collectorWaveEdit.unknownOutputs')
  editor.apply()
  await settle()
  assert.deepEqual(model.managedConfiguration.signal.outputs, ['max', 'futureFeature', 'peak'])
  assert.equal(saves.length, 0)
})

test('existing signal settings survive a same-type edit and cancel, then require confirmation on real re-entry', async t => {
  const processor = { provider: 'signal', enabled: false }
  const features = ['storageData', 'storageOutlier', 'other']
  const { model, plugin, change, requests, saves } = environment(t, {
    configuration: { source: 'a' }, metadata: { dataType: { type: 'signal' } }, accessModes: ['subscribe'],
    features, managedConfiguration: { signal: { outputs: ['max', 'rms'] }, processor }
  })
  async function select(source, type) {
    const pending = change({ source })
    requests.at(-1).resolve({ success: true, result: { dataType: { type } } })
    await pending
    await settle()
  }
  await settle()
  assert.equal(plugin.inputState.change, undefined)
  assert.equal(saves.length, 0)
  await select('b', 'signal')
  assert.equal(plugin.inputState.change, undefined)
  assert.deepEqual(saves[0].managedConfiguration.processor, processor)
  assert.deepEqual(saves[0].features, features)
  await select('c', 'object')
  plugin.cancelChange()
  await settle()
  assert.deepEqual(model.configuration, { source: 'b' })
  assert.equal(saves.length, 1)
  await select('c', 'object')
  plugin.confirmChange()
  await settle()
  await select('d', 'signal')
  assert.equal(plugin.inputState.change.removeRules, true)
  assert.deepEqual(model.managedConfiguration.processor, processor)
  plugin.confirmChange()
  assert.equal(model.managedConfiguration.processor, undefined)
  assert.deepEqual(model.features, ['storageData', 'other'])
})

test('automatic updates wait for current metadata, confirmation and selected features in both directions', async t => {
  const { requests, saves, change, update, model, plugin, rules } = environment(t, {
    configuration: { shape: 'array' }, metadata: { dataType: { type: 'array' } },
    features: ['storageData', 'changedOnly', 'storageOutlier', 'other'],
    managedConfiguration: { codec: 'float', byteLayout: 'ABCD', processor: { provider: 'signal', enabled: true }, custom: 'keep' }
  })
  await settle()
  assert.equal(rules.waveInput.value, false)
  const obsolete = change({ shape: 'old' })
  model.configuration = { shape: 'partial' }
  await update(model.provider, false)
  requests[0].resolve({ success: true, result: { dataType: { id: 'signal' } } })
  await obsolete
  assert.equal(plugin.inputState.incomplete, true)
  assert.deepEqual(plugin.capabilities.value, {})
  const enter = async () => {
    const pending = change({ shape: 'wave', rate: 2000 })
    await settle()
    assert.equal(saves.length, 0)
    requests.at(-1).resolve({ success: true, result: { dataType: { id: 'signal' } } })
    await pending
    await settle()
    assert.equal(plugin.inputState.change.removeRules, true)
    assert.equal(saves.length, 0)
  }
  await enter()
  plugin.cancelChange()
  await settle()
  assert.deepEqual(model.configuration, { shape: 'array' })
  assert.equal(model.managedConfiguration.processor.provider, 'signal')
  assert.deepEqual(model.accessModes, ['read'])
  await enter()
  plugin.confirmChange()
  await settle()
  assert.equal(saves.length, 0, 'no half configured signal')
  assert.deepEqual(model.managedConfiguration, { custom: 'keep' })
  assert.deepEqual(model.features, ['storageData', 'other'])
  rules.waveOutputs.value = ['rms', 'peak']
  await settle()
  assert.deepEqual(saves[0].managedConfiguration.signal.outputs, ['rms', 'peak'])
  assert.deepEqual(saves[0].accessModes, ['subscribe'])
  rules.waveOutputs.value = []
  await settle()
  assert.equal(saves.length, 1)
  rules.waveOutputs.value = ['rms']
  await settle()
  assert.deepEqual(saves[1].managedConfiguration.signal.outputs, ['rms'])
  const leave = change({ shape: 'object' })
  requests.at(-1).resolve({ success: true, result: { accessModes: [{ value: 'read' }], dataType: { id: 'object', properties: [{ id: 'rms' }, { id: 'peak' }] } } })
  await leave
  await settle()
  assert.equal(plugin.inputState.change.toSignal, false)
  assert.equal(saves.length, 2)
  plugin.confirmChange()
  await settle()
  assert.deepEqual(saves[2].managedConfiguration, { custom: 'keep' })
  assert.deepEqual(saves[2].accessModes, ['read'])
  assert.equal(rules.waveInput.value, false)
})

test('a legacy point may omit metadata, a selected signal cannot fall back to stale metadata', async t => {
  const { model, requests, plugin, change, saves } = environment(t, { metadata: { dataType: { type: 'signal' } },
    accessModes: ['subscribe'], managedConfiguration: { signal: { outputs: ['peak'] } } })
  await settle()
  const failed = change({ channel: 'b' })
  requests[0].resolve({ success: false, message: 'offline' })
  await failed
  assert.equal(plugin.error.value, 'offline')
  assert.deepEqual(plugin.capabilities.value, {})
  const unknown = change({ channel: 'c' })
  requests[1].resolve({ success: true })
  await unknown
  await settle()
  assert.equal(plugin.inputState.incomplete, true)
  assert.deepEqual(model.managedConfiguration.signal.outputs, ['peak'])
  assert.equal(saves.length, 0)
  const legacy = environment(t, {})
  await settle()
  legacy.requests[0].resolve({ success: true })
  await settle()
  legacy.editor.beginEdit()
  legacy.model.name = 'Renamed'
  await settle()
  assert.equal(legacy.saves[0].name, 'Renamed')
})

test('a restored partial source can signal incompleteness before the fallback metadata request', async t => {
  const { editor, update, model, requests, saves } = environment(t, { configuration: { shape: 'partial' } }, false)
  await settle()
  await update(model.provider, undefined)
  editor.ready()
  editor.beginEdit()
  model.name = 'Changed while incomplete'
  await settle()
  assert.equal(editor.sourceBlocked.value, true)
  assert.equal(requests.length, 0)
  assert.equal(saves.length, 0)
})
