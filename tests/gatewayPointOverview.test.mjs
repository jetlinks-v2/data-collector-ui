import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { transformSync } from 'esbuild'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as vue from 'vue'
import { Subject } from 'rxjs'
import * as workspace from '../types/workspace.ts'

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
    queryCollectorDevice: () => result({ data: [{ id: 'a' }, { id: 'b' }], total: 2 }),
    queryPointStatistics: () => result({ point: { total: 55, abnormal: 1 } }),
    queryPoint: query => query.pageSize === 12 ? result({ data: [{ id: 'off' }], total: 1 })
      : result({ data: rows, total: rows.length }),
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
    '../../../api/data-collect/collector': api,
    '../../../types/workspace': workspace,
    '../../../utils/workspaceList': { pointAttentionMetrics: ['lastDataTime'] },
    '../../../utils/pointValue': {}, '../../../utils/workspaceObservation': {}, '../../../utils/runtimeMonitoring': {},
    '../../../utils/pointFavorites': { pointFavoritesScope: id => id, loadPointFavorites: () => new Set(), savePointFavorites() {} },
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
    assert.deepEqual(state.summary.value, { total: 55, abnormal: 1 })
    assert.deepEqual(state.issues.value.map(row => row.id), ['off'])
    const catalog = Array.from({ length: 55 }, (_, i) => ({ collectorId: 'a', id: String(i) }))
    const queries = []
    api.queryPoint = q => {
      queries.push(q)
      assert.equal(q.pageSize, 30)
      assert.equal(q.paging, true)
      const condition = q.terms.find(term => term.column === 'id')
      const matched = condition ? catalog.filter(point => condition.value.includes(point.id) === (condition.termType === 'in')) : catalog
      return result({ data: matched.slice(q.pageIndex * 30, (q.pageIndex + 1) * 30), total: matched.length })
    }
    const tick = () => new Promise(resolve => setImmediate(resolve))
    state.filterPoints([], false)
    await tick()
    assert.equal(state.points.value.length, 30)
    const first = streams.at(-1)
    assert.equal(first.query.observation.pointIds.length, 30)
    assert.equal(state.observedRows.value.length,30)
    await Promise.all([state.loadNextPage(), state.loadNextPage()])
    assert.equal(state.points.value.length, 55)
    await state.loadNextPage()
    assert.deepEqual(queries.map(q => q.pageIndex), [0, 1])
    state.observeRange(26, 45)
    assert.ok(first.stream.observed)
    assert.equal(state.observedRows.value.length,55)
    assert.equal(streams.at(-1).query.observation.pointIds.length, 25)
    state.points.value[0].runtime = { available:true, protectionState:'open' }
    state.observeRange(30, 55)
    assert.ok(!first.stream.observed)
    assert.deepEqual(state.observedRows.value.map(row=>row.id),catalog.slice(30).map(row=>row.id))
    state.observeRange(0, 12)
    assert.equal(state.observedRows.value[0].runtime, undefined, '旧页的熔断状态等待新快照确认')
    state.toggleFavorite('54')
    await tick()
    assert.equal(state.points.value.length, 30)
    assert.equal(state.points.value[0].id, '54')
    await state.loadNextPage()
    assert.equal(new Set(state.points.value.map(row => row.id)).size, 55)
    const search = [{ column: 'name', termType: 'like', value: '%pump%' }]
    state.filterPoints(search, true)
    await tick()
    assert.deepEqual(queries.at(-1).terms[0].terms, search)
    assert.deepEqual(state.points.value.map(p => p.id), ['54'])
    assert.equal(state.summary.value.total, 55)
    const queryPage = api.queryPoint
    api.queryPoint = () => ({ success: false, message: 'page error' })
    state.filterPoints([], false)
    await tick()
    assert.ok(state.pageError.value)
    assert.equal(messages.at(-1), 'page error')
    api.queryPoint = queryPage
    await state.loadNextPage()
    assert.equal(state.pageError.value, false)
    assert.equal(state.points.value.length, 30)
    let finish
    api.queryPoint = () => new Promise(resolve => { finish = resolve })
    state.filterPoints([], false)
    api.queryPoint = () => result({data: [], total: 0})
    state.filterPoints(search, true)
    finish(result({data: [rows[0]], total: 1}))
    await tick()
    assert.deepEqual(state.points.value, [])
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
    assert.deepEqual(state.observedRows.value,[])
    assert.deepEqual(state.concurrencyHistory.value, [])
  } finally { scope.stop() }
})
