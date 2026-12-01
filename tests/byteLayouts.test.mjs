import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { transformSync } from 'esbuild'
import * as vue from 'vue'

const require = createRequire(import.meta.url)
function load(path, mocks = {}) {
  const module = { exports: {} }
  const source = transformSync(readFileSync(new URL(path, import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs' }).code
  new Function('require', 'module', 'exports', source)(id => mocks[id] || require(id), module, module.exports)
  return module.exports
}
const utils = load('../utils/byteLayouts.ts')
const entries = [
  { id: 'BA', name: 'BA', length: 2, identity: false, supportedCodecs: ['int16', 'int16_array'] },
  { id: 'AB_CD_EF_GH', name: 'Unchanged', length: 8, identity: true, supportedCodecs: ['int16', 'int16_array', 'int32', 'custom-array'] },
  { id: 'vendor-order', name: 'Vendor order', length: -1, identity: false, supportedCodecs: ['custom-array'] },
]
const settle = () => new Promise(resolve => setImmediate(resolve))
function hook(request) {
  return load('../views/data-collect/hook/useByteLayouts.ts', {
    vue, 'vue-i18n': { useI18n: () => ({ t: key => key }) },
    '../../../api/data-collect/collector': { queryByteLayouts: request },
    '../../../utils/byteLayouts': utils,
  }).useByteLayouts
}

test('array and multi-codec candidates use server compatibility, without guessing from IDs or total length', () => {
  assert.deepEqual(utils.compatibleByteLayouts(entries, 'int16_array').map(value => value.id), ['BA', 'AB_CD_EF_GH'])
  assert.deepEqual(utils.compatibleByteLayouts(entries, ['int16_array', 'int32']).map(value => value.id), ['AB_CD_EF_GH'])
  assert.deepEqual(utils.compatibleByteLayouts(entries, 'custom-array').map(value => value.id), ['AB_CD_EF_GH', 'vendor-order'])
  assert.deepEqual(utils.compatibleByteLayouts(entries, 'unknown'), [])
})

test('shared loading keeps saved values while codec changes update the candidates', async () => {
  let resolve, calls = 0
  const use = hook(() => { calls++; return new Promise(done => { resolve = done }) })
  const codec = vue.ref('int16'), saved = vue.ref('BA')
  const first = use(codec), second = use(() => 'custom-array')
  assert.equal(calls, 1)
  assert.equal(first.loading.value, true)
  resolve({ success: true, result: entries }); await settle()
  assert.equal(second.options.value.some(value => value.id === 'vendor-order'), true)
  codec.value = 'int32'
  assert.equal(saved.value, 'BA')
  assert.equal(first.options.value.some(value => value.id === 'BA'), false)
})

test('catalog failure is retryable and supplies no local fallback candidates', async () => {
  let calls = 0
  const use = hook(async () => ++calls === 1 ? { success: false } : { success: true, result: entries })
  const state = use(() => 'int16')
  await settle()
  assert.equal(state.failed.value, true)
  assert.deepEqual(state.options.value, [])
  await state.retry()
  assert.equal(state.failed.value, false)
  assert.equal(state.options.value.some(value => value.id === 'BA'), true)
})

test('custom layout labels never acquire a guessed endian description', () => {
  const { byteOrderOption } = load('../utils/configOptions.ts')
  assert.equal(byteOrderOption('custom', key => key, 'Vendor order').description, 'Vendor order')
  assert.equal(byteOrderOption('WORD_REVERSE_2', key => key).description, 'collectorOptions.byteSwap')
})
