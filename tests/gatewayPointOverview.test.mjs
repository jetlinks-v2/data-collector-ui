import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { buildSync } from 'esbuild'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as vue from 'vue'
import { Subject, of } from 'rxjs'
const require = createRequire(import.meta.url)
const file = fileURLToPath(new URL('../views/DataCollect/GatewayWorkbench/index.vue', import.meta.url))
const { content } = compileScript(parse(readFileSync(file, 'utf8')).descriptor, { id: 'gateway' })
// 工作台与数采页共用的状态计算走真实实现，仅替换网络和界面依赖。
const code = buildSync({
  stdin: { contents: content, loader: 'ts', resolveDir: dirname(file) },
  bundle: true, write: false, format: 'cjs', packages: 'external',
  tsconfigRaw: {},
  external: ['../../../api/*', '../../../utils/pointFavorites', '../../data-collect/hook/usePointTrial', '*.vue'],
}).outputFiles[0].text

test('边端概览订阅全部采集器，写入使用已核实的点位详情，只对可读点位回读', async () => {
  const rows = [
    { collectorId: 'a', id: 'write-only', accessModes: ['write'] },
    { collectorId: 'b', id: 'both', accessModes: ['read', 'write'] },
  ]
  const streams = [], reads = [], messages = []
  const concurrency = new Subject()
  const result = value => ({ success: true, result: value })
  const pages = []
  const failed = new Set(['1','54'])
  const frame = ids => ({ timestamp: 1, nodes: [{ serverId: 'n', points: ids.map(id => ({
    id, runtime: {id, available:true, serverId:'n', runtimeState:'running',
      currentFailure:failed.has(id) ? {reason:'offline'} : null, metrics:{values:{lastDataTime:{available:true,value:1}}}},
  })) }] })
  const catalog = Array.from({ length: 55 }, (_, i) => ({ collectorId: i < 30 ? 'a' : 'b', id: String(i), name: 'Point '+i }))
  const api = {
    queryCollectorDevice: () => result({ data: [{ id: 'a' }, { id: 'b' }], total: 2 }),
    queryPointStatistics: () => result({ point: { total: 55, abnormal: 0 } }),
    observeWorkspace: (id, ids, interval, metrics, collectorMetrics, raw, data, objects) => {
      assert.deepEqual([interval, collectorMetrics, raw, data, objects], [0, [], false, false, false])
      assert.ok(metrics.includes('lastDataTime') && metrics.includes('scheduledAgeNanos'))
      assert.ok(ids.length <= 200)
      return of(frame(ids))
    },
    queryPoint: () => result({ data: rows, total: rows.length }),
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
    '@jetlinks-web/core': { request:{ post:(path,q)=>{
      assert.equal(path,'/data-collect/point/_query')
      pages.push(q.pageIndex)
      assert.ok(q.paging && q.pageSize === 200)
      assert.ok(!q.includes.includes('configuration'))
      return result({data:catalog.slice(q.pageIndex*q.pageSize,(q.pageIndex+1)*q.pageSize), total:catalog.length})
    } }, wsClient: {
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
    assert.equal(state.total.value, 55)
    assert.equal(state.attentionReady.value,true)
    assert.deepEqual(state.issues.value.map(row => row.id), ['1','54'], '目录异常为零时仍能识别两个采集器的故障点位')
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
    assert.equal(state.total.value, 55)
    assert.deepEqual(state.issues.value.map(row=>row.id), ['1','54'], '切换仅看关注后，右侧仍展示同一组点位')
    const live = streams.at(-1)
    live.stream.next({observation:frame(['54'])})
    assert.equal(state.attention.size,2,'同一故障只计一次')
    failed.clear()
    state.refreshAttention()
    assert.deepEqual(state.issues.value.map(row=>row.id), ['54'], '窗口外点位恢复由有限快照更新，可视页继续使用实时帧')
    live.stream.next({observation:frame(['54'])})
    assert.equal(state.attention.size,0)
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
    catalog.push(...Array.from({length:366},(_,i)=>({id:String(55+i),name:'Point '+(55+i),collectorId:'b'})))
    for(let i=408;i<=420;i++)failed.add(String(i))
    pages.length=0
    await state.reload()
    await tick()
    assert.deepEqual(pages,[0,1,2])
    assert.equal(state.total.value,421)
    assert.equal(state.attention.size,13,'全局计数覆盖目录末页，独立于预览数量')
    assert.equal(state.issues.value.length,12)
    assert.ok(state.attention.has('420'))
    const pendingStates=new Subject()
    api.observeWorkspace=()=>pendingStates
    state.refreshAttention()
    assert.ok(pendingStates.observed)
    let resolve, signal
    api.loadWorkspacePoint = (_, __, cancel) => new Promise(done => { resolve = done; signal = cancel })
    const pending = state.openWrite(rows[0])
    scope.stop()
    assert.equal(signal.aborted, true)
    assert.equal(pendingStates.observed,false)
    resolve(result([rows[0]]))
    await pending
    assert.equal(state.writeTarget.value, undefined)
    assert.ok(streams.every(({stream}) => !stream.observed))
    assert.equal(concurrency.observed, false)
    assert.deepEqual(state.observedRows.value,[])
    assert.deepEqual(state.concurrencyHistory.value, [])
  } finally { scope.stop() }
})
