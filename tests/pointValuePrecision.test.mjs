import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import test from 'node:test'
import { transformSync } from 'esbuild'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import axios from 'axios'

const require = createRequire(import.meta.url)
const moduleRoot = resolve(import.meta.dirname, '..')
const coreRoot = resolve(moduleRoot, '../../jetlinks-web-core')
const coreRequire = createRequire(resolve(coreRoot, 'package.json'))
const lodash = await import('lodash-es')
const uint64 = '18446744073709551615'
const missing = '--'

const windowEvents = new Map()
const testWindow = { addEventListener(type, callback) {
  const callbacks = windowEvents.get(type) ?? []
  callbacks.push(callback)
  windowEvents.set(type, callbacks)
} }

const loadCode = (source, mocks = {}) => {
  const module = { exports: {} }
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' })
  new Function('require', 'module', 'exports', 'window', 'navigator', 'setTimeout', code)(
    id => id in mocks ? mocks[id] : id === 'lodash-es' ? lodash : require(id),
    module, module.exports, testWindow, { onLine: true }, () => 0,
  )
  return module.exports
}
const loadFile = (file, mocks) => loadCode(readFileSync(file, 'utf8'), mocks)
const json = loadFile(resolve(coreRoot, 'src/utils/json/index.ts'), {
  'lossless-json': coreRequire('lossless-json'),
})
const { deserializeCollectorMessage } = loadFile(resolve(coreRoot, 'src/services/collector/message.ts'), {
  '../../utils/json': json,
})
const values = loadFile(resolve(moduleRoot, 'utils/pointValue.ts'))

test('raw JSON preserves unsafe integers, decimal digits, exponents and nested values', () => {
  for (const literal of [uint64, '-9007199254740992', '9007199254740993', '9007199254740992.0',
    '0.1234567890123456789', '-0.1234567890123456789', '1.8446744073709551615e19', '1e400', '1e-400']) {
    assert.equal(json.parseJsonWithPrecision(literal), literal)
  }
  const result = json.parseJsonWithPrecision(`{"parsedData":[${uint64},{"value":0.1234567890123456789}],"parseData":${uint64},"timestamp":1793097242592,"zero":0,"enabled":false}`)
  assert.equal(result.parsedData[0], uint64)
  assert.equal(result.parsedData[1].value, '0.1234567890123456789')
  assert.equal(result.parseData, uint64)
  assert.equal(result.timestamp, 1793097242592)
  assert.equal(result.zero, 0)
  assert.equal(result.enabled, false)
  assert.equal(JSON.parse(uint64), 18446744073709552000)
})

test('safe numbers and strings retain their existing types; HTTP empty/error responses remain usable', () => {
  for (const literal of ['0', '-0', '1.25', '1e3', '1e-3', '9007199254740991', '-9007199254740991']) {
    assert.equal(json.parseJsonWithPrecision(literal), JSON.parse(literal))
  }
  assert.equal(json.parseJsonWithPrecision(`"${uint64}"`), uint64)
  for (const value of ['', ' ', null, { status: 200 }, '<html>Bad Gateway</html>']) {
    assert.equal(json.parseJsonResponseWithPrecision(value), value)
  }
  assert.deepEqual(json.parseJsonResponseWithPrecision('{"status":403,"message":"forbidden"}'),
    { status: 403, message: 'forbidden' })
  assert.throws(() => deserializeCollectorMessage({ data: 'invalid JSON' }), SyntaxError)
})

const createApi = (response) => {
  const configs = []
  const instance = axios.create({
    adapter: async config => {
      configs.push(config)
      return { data: response(config), status: 200, statusText: 'OK', headers: {}, config }
    },
  })
  instance.interceptors.response.use(({ data }) => ({ ...data, success: data.status === 200 }))
  const api = loadFile(resolve(moduleRoot, 'api/data-collect/collector.ts'), {
    '@jetlinks-web/core': { request: { post: (...args) => instance.post(...args) } },
    '@jetlinks-web-core/utils': { getBaseApi: () => '/api' },
    '@jetlinks-web-core/utils/json': json,
  })
  return { api, configs }
}

test('actual HTTP APIs parse before Axios rounds values, with opt-in limited to point data', async () => {
  const { api, configs } = createApi(() => `{"status":200,"result":[{"parsedData":${uint64},"parseData":${uint64},"value":0.1234567890123456789,"numberValue":${uint64}}]}`)
  for (const call of [() => api.readPoint('collector', ['point']),
    () => api.queryPoint({ pageSize: 10 }),
    () => api.queryPointHistory('collector', { pageSize: 10 }),
    () => api.queryPointAggregation('collector', { columns: [] })]) {
    const result = await call()
    assert.equal(result.success, true)
    assert.equal(result.result[0].parsedData, uint64)
    assert.equal(result.result[0].numberValue, uint64)
    assert.equal(result.result[0].value, '0.1234567890123456789')
  }
  assert.deepEqual(JSON.parse(configs[0].data), ['point'])
  const other = await api.queryPointCount({ terms: [] })
  assert.equal(typeof other.result[0].parsedData, 'number')
})

test('host initialization passes the final authenticated URL to both clients', () => {
  const source = readFileSync(resolve(coreRoot, 'src/package.ts'), 'utf8')
  const initializer = source.match(/export const initPackages = \(\) => \{[\s\S]+?^\};/m)?.[0]
  assert.ok(initializer)
  for (const cloud of [false, true]) {
    let collectorUrl
    let connected = false
    const collectorWsClient = { initWebSocket(url) { collectorUrl = url } }
    const wsClient = {
      initWebSocket(url) { assert.equal(collectorUrl, url) },
      connect() { assert.ok(collectorUrl.includes('test-token')); connected = true },
    }
    const environment = {
      wsClient, collectorWsClient,
      getToken: () => 'test-token', TOKEN_KEY_URL: 'token', BASE_API: '/api',
      PersonalToken: { value: undefined }, PersonalUrlKey: 'personal-token',
      window: { location: { protocol: 'http:' } }, document: { location: { host: 'localhost' } },
      getBaseApi: () => '/api', getProjectContext: () => undefined,
      isFromCloud: () => cloud, getCloudWsBaseApi: () => 'wss://cloud/api',
    }
    const { code } = transformSync(initializer, { loader: 'ts', format: 'cjs' })
    new Function('module', 'exports', ...Object.keys(environment), `${code}; initPackages()`)(
      { exports: {} }, {}, ...Object.values(environment),
    )
    assert.equal(connected, true)
  }
})

test('host exposes the collector client to micro applications', () => {
  const source = readFileSync(resolve(coreRoot, 'src/package.ts'), 'utf8')
  const initializer = source.match(/export const loadMicroApp = \(\) => \{[\s\S]+?^\}/m)?.[0]
  assert.ok(initializer)
  const collectorWsClient = {}
  let shared
  const environment = {
    collectorWsClient, window: {}, isSubApp: false, moduleRegistry: {}, routerFallback() {},
    microApp: { setGlobalData(value) { shared = value } },
  }
  const { code } = transformSync(initializer, { loader: 'ts', format: 'cjs' })
  new Function('module', 'exports', ...Object.keys(environment), `${code}; loadMicroApp()`)(
    { exports: {} }, {}, ...Object.values(environment),
  )
  assert.equal(shared.collectorWsClient, collectorWsClient)
})

class FakeSocket {
  static instances = []
  readyState = 0
  sent = []
  constructor(url) { this.url = url; FakeSocket.instances.push(this) }
  send(data) { this.sent.push(JSON.parse(data)) }
  open() { this.readyState = 1; this.onopen?.({ target: this }) }
  receive(data) { this.onmessage?.({ data }) }
  close() { this.readyState = 3; this.onclose?.({ wasClean: true, code: 1000 }) }
  fail() { this.readyState = 3; this.onclose?.({ wasClean: false, code: 1006 }) }
}

const transportFile = resolve(coreRoot, 'src/services/collector/index.ts')
const transportMocks = {
  './message': { deserializeCollectorMessage },
  'ant-design-vue': { notification: { error() {} } },
}
const transport = loadFile(transportFile, transportMocks)
const { VirtualTimeScheduler, of } = require('rxjs')
const pointId = 'collector-channel-id-data-point'
const pointTopic = '/collector/channel/id/data'
const withClient = run => {
  const originalSocket = globalThis.WebSocket
  const start = FakeSocket.instances.length
  globalThis.WebSocket = FakeSocket
  const scheduler = new VirtualTimeScheduler(undefined, 0)
  const client = new transport.CollectorWebSocketClient(scheduler)
  client.initWebSocket('ws://localhost/test')
  const fixture = {
    client, scheduler,
    get sockets() { return FakeSocket.instances.slice(start) },
    advance(frame) { scheduler.maxFrames = frame; scheduler.flush() },
  }
  try { run(fixture) } finally {
    client.disconnect()
    globalThis.WebSocket = originalSocket
    delete testWindow.microApp
  }
}

test('project WebSocket client preserves raw integers, decimals, nested values, zero and false', () => withClient(({ client }) => {
  const results = []
  const subscription = client.getWebSocket(pointId, pointTopic).subscribe(message => results.push(message))
  const socket = FakeSocket.instances.at(-1)
  socket.open()
  for (const literal of [uint64, '0.1234567890123456789', '0', 'false', `[${uint64},false,0]`]) {
    socket.receive(`{"type":"result","requestId":"${pointId}","payload":{"parsedData":${literal},"parseData":${literal},"timestamp":1793097242592}}`)
    const expected = json.parseJsonWithPrecision(literal)
    assert.deepEqual(results.at(-1).payload.parsedData, expected)
    assert.equal(results.at(-1).payload.timestamp, 1793097242592)
  }
  assert.equal(results[0].payload.parsedData, uint64)
  subscription.unsubscribe()
}))

test('point subscriptions share one connection, ref-count duplicate IDs and close on last unsubscribe', () => withClient(fixture => {
  const { client } = fixture
  let first
  let duplicate
  const a = client.getWebSocket(pointId, pointTopic).subscribe(message => { first = message })
  const b = client.getWebSocket(pointId, pointTopic).subscribe(message => { duplicate = message })
  const c = client.getWebSocket(pointId + '-other', pointTopic).subscribe()
  assert.equal(fixture.sockets.length, 1)
  assert.equal(FakeSocket.instances.at(-1).sent.length, 0)
  const socket = FakeSocket.instances.at(-1)
  socket.open()
  assert.equal(socket.sent.filter(frame => frame.type === 'sub').length, 2)
  const late = client.getWebSocket(pointId + '-late', pointTopic).subscribe()
  assert.equal(fixture.sockets.length, 1)
  assert.equal(socket.sent.filter(frame => frame.type === 'sub').length, 3)
  socket.receive(`{"type":"result","requestId":"${pointId}","payload":{"parsedData":${uint64}}}`)
  assert.equal(first.payload.parsedData, uint64)
  assert.equal(duplicate.payload.parsedData, uint64)
  a.unsubscribe()
  assert.equal(socket.sent.filter(frame => frame.type === 'unsub').length, 0)
  b.unsubscribe()
  assert.equal(socket.sent.filter(frame => frame.type === 'unsub').length, 1)
  assert.equal(socket.readyState, 1)
  c.unsubscribe()
  assert.equal(socket.readyState, 1)
  late.unsubscribe()
  assert.equal(socket.readyState, 3)
}))

test('subscriptions wait for host URL initialization and can cancel before it', () => withClient(fixture => {
  fixture.client.initWebSocket('')
  const canceled = fixture.client.getWebSocket(pointId + '-canceled', pointTopic).subscribe()
  canceled.unsubscribe()
  fixture.client.getWebSocket(pointId, pointTopic).subscribe()
  assert.equal(fixture.sockets.length, 0)
  fixture.client.initWebSocket('wss://host/api/messaging/token')
  assert.equal(fixture.sockets.length, 1)
  fixture.sockets[0].open()
  assert.equal(fixture.sockets[0].sent.filter(frame => frame.type === 'sub').length, 1)
  assert.equal(fixture.sockets[0].sent[0].id, pointId)
}))

test('heartbeats and reconnects replay active subscriptions without losing precision', () => withClient(fixture => {
  let result
  fixture.client.getWebSocket(pointId, pointTopic, { pointId: 'point' }).subscribe(message => { result = message })
  const first = fixture.sockets[0]
  first.open()
  fixture.advance(0)
  assert.ok(first.sent.some(frame => frame.type === 'ping'))
  first.fail()
  fixture.advance(4999)
  assert.equal(fixture.sockets.length, 1)
  fixture.advance(5000)
  const second = fixture.sockets[1]
  second.open()
  assert.deepEqual(second.sent.find(frame => frame.type === 'sub'), { type: 'sub', id: pointId, topic: pointTopic, parameter: { pointId: 'point' } })
  second.receive(`{"type":"result","requestId":"${pointId}","payload":{"parsedData":${uint64}}}`)
  assert.equal(result.payload.parsedData, uint64)
  fixture.advance(5000)
  assert.ok(second.sent.some(frame => frame.type === 'ping'))
}))

test('unsubscribing during retry cancels reconnection; unsuccessful retries remain bounded', () => withClient(fixture => {
  const subscription = fixture.client.getWebSocket(pointId, pointTopic).subscribe()
  fixture.sockets[0].fail()
  subscription.unsubscribe()
  fixture.advance(10000)
  assert.equal(fixture.sockets.length, 1)
  fixture.client.getWebSocket(pointId, pointTopic).subscribe()
  fixture.sockets[1].fail()
  fixture.advance(15000)
  fixture.sockets[2].fail()
  fixture.advance(20000)
  fixture.sockets[3].fail()
  fixture.advance(30000)
  assert.equal(fixture.sockets.length, 4)
}))

test('changing the authenticated URL reconnects active subscribers and retires old callbacks', () => withClient(fixture => {
  let result
  fixture.client.getWebSocket(pointId, pointTopic).subscribe(message => { result = message })
  const first = fixture.sockets[0]
  first.open()
  fixture.client.initWebSocket('wss://project/api/messaging/token?token=updated')
  assert.equal(first.readyState, 3)
  const second = fixture.sockets[1]
  assert.equal(second.url, 'wss://project/api/messaging/token?token=updated')
  second.open()
  second.receive(`{"type":"result","requestId":"${pointId}","payload":{"parsedData":${uint64}}}`)
  assert.equal(result.payload.parsedData, uint64)
  fixture.advance(10000)
  assert.equal(fixture.sockets.length, 2)
}))

test('offline pauses retries; online reconnects; server completion releases the connection', () => withClient(fixture => {
  let completed = false
  fixture.client.getWebSocket(pointId, pointTopic).subscribe({ complete() { completed = true } })
  fixture.sockets[0].open()
  for (const callback of windowEvents.get('offline') ?? []) callback()
  fixture.advance(10000)
  assert.equal(fixture.sockets.length, 1)
  for (const callback of windowEvents.get('online') ?? []) callback()
  const socket = fixture.sockets[1]
  socket.open()
  socket.receive(`{"type":"complete","requestId":"${pointId}"}`)
  assert.equal(completed, true)
  assert.equal(socket.readyState, 3)
  fixture.advance(20000)
  assert.equal(fixture.sockets.length, 2)
}))

test('federated modules reuse the singleton; micro applications delegate to the host', () => withClient(fixture => {
  assert.equal(loadFile(transportFile, transportMocks).collectorWsClient, transport.collectorWsClient)
  let requested
  const expected = { payload: { parsedData: uint64 } }
  testWindow.microApp = { getGlobalData: () => ({ collectorWsClient: {
    getWebSocket(...args) { requested = args; return of(expected) },
  } }) }
  let received
  fixture.client.getWebSocket(pointId, pointTopic, { pointId: 'point' }).subscribe(value => { received = value })
  assert.deepEqual(requested, [pointId, pointTopic, { pointId: 'point' }])
  assert.equal(received, expected)
  assert.equal(fixture.sockets.length, 0)
}))

const renderer = vue.createRenderer({
  createElement: tag => ({ tag, children: [], props: {} }),
  createText: text => ({ text }), createComment: () => ({ text: '' }),
  setText: (node, text) => { node.text = text },
  setElementText: (node, text) => { node.children = [{ text, parent: node }] },
  parentNode: node => node.parent,
  nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
  patchProp: (node, key, previous, value) => { node.props[key] = value },
  insert(node, parent, anchor) {
    if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
    node.parent = parent
    const index = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
  },
  remove(node) {
    if (node.parent) {
      node.parent.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = undefined
    }
  },
})
const textOf = node => node.text ?? node.children?.map(textOf).join('') ?? ''
const findRead = node => node.tag === 'a' ? node : node.children?.map(findRead).find(Boolean)

test('actual ValueItem renders live, structured and manual-read values, including zero and false', async () => {
  let literal = uint64
  const { api } = createApi(() => `{"status":200,"result":[{"parsedData":${literal},"parseData":${literal},"dataType":"ULong"}]}`)
  const filename = resolve(moduleRoot, 'views/data-collect/components/Point/components/ValueItem.vue')
  const { descriptor } = parse(readFileSync(filename, 'utf8'))
  const { content } = compileScript(descriptor, { id: 'precision-value', inlineTemplate: true })
  const ValueItem = loadCode(content, {
    '@data-collector-ui/views/data-collect/components/Point/data': { getAccessModes: () => ['read'] },
    '@data-collector-ui/api/data-collect/collector': api,
    '@data-collector-ui/utils/pointValue': values,
    '@jetlinks-web/utils': { onlyMessage() {} },
    'vue-i18n': { useI18n: () => ({ t: () => missing }) },
    './WritePoint.vue': { default: {} },
  }).default
  for (const live of [{ parsedData: uint64, dataType: 'ULong' },
    { parseData: [uint64, false, 0], dataType: 'Array' }, undefined]) {
    const container = { children: [] }
    const app = renderer.createApp(ValueItem, { value: live, data: { collectorId: 'collector', id: 'point' }, type: 'detail' })
    const passthrough = { setup: (_, { slots }) => () => vue.h('span', slots.default?.()) }
    app.component('j-ellipsis', passthrough).component('a-space', passthrough).component('AIcon', { render: () => null })
    app.mount(container)
    try {
      if (live) assert.ok(textOf(container).includes(values.formatPointData(live, missing)))
      else {
        assert.ok(textOf(container).includes(missing))
        for (const raw of [uint64, '0', 'false']) {
          literal = raw
          await findRead(container).props.onClick({ stopPropagation() {} })
          await vue.nextTick()
          assert.ok(textOf(container).includes(`${raw}(ULong)`))
        }
      }
    } finally { app.unmount() }
  }
})

test('legacy point card preserves live and manual values through the actual Vue page', async () => {
  let literal = uint64
  const { api } = createApi(() => `{"status":200,"result":[{"parsedData":${literal},"parseData":${literal},"dataType":"ULong"}]}`)
  const filename = resolve(moduleRoot, 'views/DataCollect/Collector/Point/index.vue')
  const source = readFileSync(filename, 'utf8').replace(/(<script[^>]*>)/,
    "$1\nimport { ref, reactive, computed, watch, provide, inject, onUnmounted } from 'vue';")
  const { descriptor } = parse(source)
  const { content } = compileScript(descriptor, { id: 'legacy-precision-value' })
  const emptyComponent = { default: { render: () => null } }
  const mocks = {
    '@data-collector-ui/api/data-collect/collector': api,
    '@data-collector-ui/utils/pointValue': values,
    '@jetlinks-web/utils': { onlyMessage() {}, downloadFileByUrl() {} },
    '@jetlinks-web-core/services/collector': { collectorWsClient: {} },
    '../data': { colorMap: new Map(), imgUrl: {} },
    '@data-collector-ui/utils/utils': { devGetProtocol: async () => '' },
    'vue-i18n': { useI18n: () => ({ t: key => key }) },
  }
  for (const id of ['./components/PointCardBox/index.vue', './components/WritePoint/index.vue',
    './components/BatchUpdate/index.vue', './Save/index.vue', './Save/SaveModBus.vue',
    './Scan/index.vue', './ScanBacnet/index.vue', './components/Import/index.vue',
    '@jetlinks-web-core/components/BatchDropdown/index.vue', './Save/Virtual/index.vue', '@data-collector-ui/components/RenderComponents']) {
    mocks[id] = emptyComponent
  }
  const PointPage = loadCode(content, mocks).default
  const app = renderer.createApp({
    ...PointPage,
    setup(props, context) {
      const state = PointPage.setup(props, context)
      // 保留真实页面状态和读取函数，渲染模板使用的两个取值入口。
      return { state: vue.proxyRefs(state) }
    },
    render() {
      return vue.h('span', [this.state.getParseData({ id: 'point' }), this.state.getReadParseData({ id: 'point' })])
    },
  }, { data: { provider: 'COLLECTOR_GATEWAY' } })
  const container = { children: [] }
  const instance = app.mount(container)
  try {
    const state = instance.$.setupState.state
    state.tableRef = { reload() {} }
    assert.equal(state.getReadParseData({ id: 'point' }), '--')
    for (const raw of [uint64, '0', 'false', '0.1234567890123456789']) {
      literal = raw
      await state.clickRead({ collectorId: 'collector', id: 'point' })
      assert.equal(state.getReadParseData({ id: 'point' }), `${raw}(ULong)`)
      state.propertyValue.set('point', deserializeCollectorMessage({
        data: `{"type":"result","requestId":"collector-channel-collector-data-point","payload":{"parsedData":${raw},"dataType":"ULong"}}`,
      }).payload)
      await vue.nextTick()
      assert.equal(state.getParseData({ id: 'point' }), `${raw}(ULong)`)
      assert.ok(textOf(container).includes(`${raw}(ULong)`))
    }
    state.propertyValue.set('point', { parseData: [uint64, false, 0], dataType: 'Array' })
    await vue.nextTick()
    assert.ok(textOf(container).includes(`["${uint64}",false,0](Array)`))
  } finally { app.unmount() }
})

test('display compatibility keeps false, zero and parsedData precedence without number coercion', () => {
  for (const value of [0, false, uint64, '0.1234567890123456789']) {
    assert.equal(values.formatPointData({ parsedData: value, dataType: 'Value' }, missing), `${value}(Value)`)
  }
  assert.equal(values.formatPointData({ parsedData: null, parseData: 42, dataType: 'Value' }, missing), missing)
  assert.equal(values.formatPointValue({ value: uint64 }, missing), `{"value":"${uint64}"}`)
  for (const value of [undefined, null, '']) assert.equal(values.formatPointValue(value, missing), missing)
})

test('actual ECharts retains exact text while converting coordinates, and zero remains visible', () => {
  const echarts = require('echarts')
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 })
  try {
    const data = [uint64, '0.1234567890123456789', 0].map(values.toPointChartValue)
    chart.setOption({ xAxis: { type: 'category', data: ['a', 'b', 'c'] }, yAxis: {}, series: [{ type: 'line', data }] })
    const series = chart.getModel().getSeriesByIndex(0)
    for (const [index, exact] of [uint64, '0.1234567890123456789', '0'].entries()) {
      const params = series.getDataParams(index)
      assert.equal(values.formatPointChartTooltip([{ ...params, axisValueLabel: 'time' }], missing), `time\n${exact}`)
      assert.equal(typeof params.value, 'number')
    }
    assert.equal(values.toPointChartValue('1e400').value, null)
    assert.equal(values.toPointChartValue('1e400').exactValue, '1e400')
  } finally { chart.dispose() }
})
