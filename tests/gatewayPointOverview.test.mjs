import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { transformSync } from 'esbuild'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as vue from 'vue'
import { Subject } from 'rxjs'
import * as workspace from '../types/workspace.ts'
import * as list from '../utils/workspaceList.ts'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../views/DataCollect/GatewayWorkbench/index.vue', import.meta.url), 'utf8')
const { content } = compileScript(parse(source).descriptor, { id: 'gateway' })
const { code } = transformSync(content, { loader: 'ts', format: 'cjs' })

test('边端概览订阅全部采集器，写入使用已核实的点位详情，只对可读点位回读', async () => {
  const rows = [
    { collectorId: 'a', id: 'write-only', accessModes: ['write'] },
    { collectorId: 'b', id: 'both', accessModes: ['read', 'write'] },
  ]
  const streams = [], reads = [], messages = []
  const concurrency = new Subject()
  const result = value => ({ success: true, result: value })
  const api = {
    listWorkspaceCollectors: () => result([{ id: 'a' }, { id: 'b' }]),
    listWorkspaceChannels: () => result([]),
    listWorkspacePoints: () => result(rows),
    observeCollectionWorkspace: query => {
      const stream = new Subject()
      streams.push({ query, stream })
      return stream
    },
    loadWorkspacePoint: (owner, id) => result(rows.filter(row => row.collectorId === owner && row.id === id)
      .map(row => ({ ...row, provider: 'OPC_UA', configuration: { type: 'Boolean' } }))),
  }
  const imports = {
    vue: { ...vue, onActivated() {}, onDeactivated() {} },
    'vue-i18n': { useI18n: () => ({ t: key => key }) },
    '@jetlinks-web/core': { wsClient: {
      getWebSocket(_id, topic, params) {
        assert.equal(topic, '/dashboard/collector/pointData/quantity/realTime')
        assert.deepEqual(params, {})
        return concurrency
      },
    } },
    '@jetlinks-web-core/utils/comm': { onlyMessage: key => messages.push(key) },
    '@jetlinks-web-core/components/CorePagination': {},
    '../../../api/data-collect/workspace': api,
    '../../../api/data-collect/collector': {},
    '../../../types/workspace': workspace,
    '../../../utils/workspaceList': list,
    '../../../utils/pointValue': {}, '../../../utils/workspaceObservation': {}, '../../../utils/runtimeMonitoring': {},
    '../../../utils/pointFavorites': { pointFavoritesScope: id => id, loadPointFavorites: () => new Set() },
    '../../data-collect/hook/usePointTrial': { usePointTrial: () => ({ reset() {}, readPoint: (...args) => { reads.push(args) } }) },
    './PointOverview.vue': {},
  }
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(id => imports[id] ?? require(id), module, module.exports)
  const scope = vue.effectScope()
  try {
    const state = scope.run(() => module.exports.default.setup({}, { expose() {} }))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(streams.filter(s => s.query.observation).map(({query}) =>
      [query.observation.id, query.observation.pointIds]), [['a', ['write-only']], ['b', ['both']]])
    assert.deepEqual(state.concurrencyHistory.value, [])
    for (let value = 1; value <= 12; value++) concurrency.next({ payload: { value } })
    concurrency.next({ payload: { value: '136' } })
    concurrency.next({ payload: { value: 0 } })
    concurrency.next({ payload: { value: null } })
    assert.deepEqual(state.concurrencyHistory.value, [4, 5, 6, 7, 8, 9, 10, 11, 12, 136, 0, undefined])
    await state.openWrite(rows[0])
    assert.equal(state.writeTarget.value.provider, 'OPC_UA')
    assert.equal(state.writeTarget.value.latest, undefined)
    state.writeCompleted()
    assert.deepEqual(reads, [])
    await state.openWrite(rows[1])
    state.writeCompleted()
    assert.deepEqual(reads, [['b', 'both']])
    api.loadWorkspacePoint = () => result([rows[1]])
    await state.openWrite(rows[0])
    assert.equal(state.writeTarget.value, undefined)
    assert.deepEqual(messages, ['collectorWorkspace.loadFailed'])
    let resolve, signal
    api.loadWorkspacePoint = (_, __, cancel) => new Promise(done => { resolve = done; signal = cancel })
    const pending = state.openWrite(rows[0])
    scope.stop()
    assert.equal(signal.aborted, true)
    resolve(result([rows[0]]))
    await pending
    assert.equal(state.writeTarget.value, undefined)
    assert.ok(streams.every(({stream}) => !stream.observed))
    assert.equal(concurrency.observed, false)
    assert.deepEqual(state.concurrencyHistory.value, [])
  } finally { scope.stop() }
})
