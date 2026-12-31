import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import * as vue from 'vue'

function fixture(update = async () => ({ success: true, result: true }), read) {
  const calls = [], applied = [], messages = [], reads = []
  const channel = { id: 'channel', name: 'Connection', state: { value: 'enabled' }, runtime: { runtimeState: 'failed' } }
  const collector = { id: 'collector', name: 'Collector', state: 'disabled', channelId: 'channel', runtime: { runtimeState: 'stopped' } }
  const data = {
    collectors: vue.shallowRef([collector]),
    savedObject(kind, id) {
      const object = kind === 'channel' ? channel : collector
      if (object.id === id) return object
    },
    parentChannel: () => channel,
    applyObjectEnablement(kind, id, state) {
      const object = data.savedObject(kind, id)
      object.state = state
      applied.push({ kind, id, state, runtime: object.runtime })
    },
  }
  const options = {
    busy: vue.ref(false), canUpdate: () => true, blocked: () => false,
    context: () => '', hasDraft: () => false,
  }
  const mocks = {
    vue,
    'vue-i18n': {useI18n: () => ({t: key => key})},
    '@jetlinks-web/utils': { onlyMessage: (text, type) => messages.push({ text, type }) },
    '../../../types/workspace': { stateValue: value => typeof value === 'string' ? value : value?.value || '' },
    '../../../api/data-collect/workspace': {
      listWorkspaceCollectors: query => { reads.push(query); return read?.() },
    },
  }
  for (const kind of ['collector', 'channel']) {
    mocks['../../../api/data-collect/' + kind] = {
      update: (id, payload) => { calls.push({ kind, id, payload }); return update() },
    }
  }
  const module = { exports: {} }
  new Function('require', 'module', 'exports', transformSync(
    readFileSync(new URL('../views/data-collect/hook/useObjectState.ts', import.meta.url), 'utf8'),
    { loader: 'ts', format: 'cjs' },
  ).code)(id => mocks[id], module, module.exports)
  return { state: module.exports.useObjectState(data, options), options, channel, collector, calls, applied, messages, reads }
}

test('enablement updates use the existing contract and preserve observed runtime', async () => {
  const f = fixture()
  await f.state.action('collector', 'collector').confirm.onConfirm()
  await f.state.action('channel', 'channel').confirm.onConfirm()
  assert.deepEqual(f.calls, [
    { kind: 'collector', id: 'collector', payload: { state: 'enabled', runningState: 'running' } },
    { kind: 'channel', id: 'channel', payload: { state: 'disabled', runningState: 'stopped' } },
  ])
  assert.equal(f.applied[0].runtime.runtimeState, 'stopped')
  assert.equal(f.applied[1].runtime.runtimeState, 'failed')
})

test('pending mutations reject duplicate submits and remain attached to the original object', async () => {
  let finish
  const f = fixture(() => new Promise(resolve => { finish = resolve }))
  const confirm = f.state.action('collector', 'collector').confirm.onConfirm
  const pending = confirm()
  await confirm()
  finish({ success: true, result: true })
  await pending
  assert.equal(f.calls.length, 1)
  assert.equal(f.applied[0].id, 'collector')
  assert.equal(f.channel.state.value, 'enabled')
  assert.equal(f.state.busy.value, false)
})

test('failed writes and stale confirmations preserve saved configuration', async () => {
  const f = fixture(async () => ({ success: true, result: false }))
  await f.state.action('collector', 'collector').confirm.onConfirm()
  assert.equal(f.collector.state, 'disabled')
  assert.equal(f.messages[0].type, 'error')
  assert.equal(f.reads.length, 0)
  const confirm = f.state.action('collector', 'collector').confirm.onConfirm
  f.options.context = () => 'changed'
  await confirm()
  assert.equal(f.messages[1].type, 'warning')
  assert.equal(f.calls.length, 1)
  f.collector.state = undefined
  assert.equal(f.state.action('collector', 'collector'), undefined)
})

test('ambiguous receipt uses a single readback and never repeats the write', async () => {
  const f = fixture(async () => { throw new Error('Connection lost') },
    async () => ({ success: true, result: [{ id: 'collector', state: 'enabled' }] }))
  await f.state.action('collector', 'collector').confirm.onConfirm()
  assert.equal(f.calls.length, 1)
  assert.deepEqual(f.reads, [{ terms: [{ column: 'id', value: 'collector' }] }])
  assert.equal(f.collector.state, 'enabled')
  assert.equal(f.messages[0].type, 'success')
})
