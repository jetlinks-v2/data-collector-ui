import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { transformSync } from 'esbuild'
import { effectScope, nextTick, reactive, ref } from 'vue'

const require = createRequire(import.meta.url), cache = new Map()
let lookupType = async () => ({ success:true, result:{ dataType:{ id:'int' } } })
let lookupErrors = async () => ({ success:true, result:[] })
const sharedRoot=process.env.JETLINKS_EXPRESSION_TEST_ROOT || fileURLToPath(new URL('../../../jetlinks-web-core/src/components/Expression/',import.meta.url))
function load(path) {
  if (cache.has(path)) return cache.get(path).exports
  const module = { exports:{} }
  cache.set(path, module)
  const { code } = transformSync(readFileSync(path, 'utf8'), { loader:'ts', format:'cjs' })
  new Function('require', 'module', 'exports', code)(id => {
    if (id === 'vue-i18n') return { useI18n:() => ({ t:key => key }) }
    if (id === '@jetlinks-web-core/components/Expression') return { ...load(resolve(sharedRoot,'arithmetic.ts')),...load(resolve(sharedRoot,'editor.ts')),useExpressionFunctions:()=>({functions:ref([]),error:ref(false),refresh:async()=>{}}) }
    if (id.endsWith('/api/data-collect/collector')) return { getPointDataType:id => lookupType(id), getCollectorError:() => lookupErrors(),getCollectorExpressionFunctions:async()=>[] }
    return id.startsWith('.') ? load(resolve(dirname(path), `${id}.ts`)) : require(id)
  }, module, module.exports)
  return module.exports
}
const { useProcessingRules } = load(fileURLToPath(new URL('../views/data-collect/hook/useProcessingRules.ts', import.meta.url)))
const { invalidPointCleaningField, maxAgeMillisFromInput } = load(fileURLToPath(new URL('../utils/pointProcessing.ts', import.meta.url)))
const point = () => reactive({ id:'point', name:'point', provider:'modbus-tcp', configuration:{} })

test('stage presentation separates cleaning, conversion, filtering, output conditions and actions without changing drafts',t=>{
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  for(const key of ['outlier','converter','processor','changedOnly','deadband','storage','handler']) rules.add(key)
  const before=JSON.stringify(model)
  assert.deepEqual(rules.visibleGroups.value.map(group=>group.rules.map(rule=>rule.key)),[
    ['outlier'],['converter'],['processor'],['changedOnly','deadband'],['handler'],
  ])
  assert.equal(rules.visibleGroups.value[0].description,'collectorProcessing.cleaningSourceHint')
  assert.equal(rules.visibleGroups.value[2].description,'collectorProcessing.processingConvertedHint')
  assert.equal(JSON.stringify(model),before)
  rules.remove('converter')
  assert.equal(rules.visibleGroups.value.find(group=>group.key === 'signal').description,'collectorProcessing.processingSourceHint')
  for(const algorithm of ['spike','hampel','max-step','max-rate']) {
    assert.ok(rules.signalOptions.value.some(option=>option.value === algorithm))
    assert.ok(rules.cleaningOptions.value.some(option=>option.value === algorithm))
  }
})

test('edge output is optional and independent of the alarm and collector connection', (t) => {
  for (const scope of ['point', 'template']) {
    const model = point(),
      rules = createRules(t, () => model, undefined, undefined, scope)
    rules.add('handler')
    rules.add('cloudReport')
    const target = scope === 'point' ? model.configuration : model.configuration.template.configuration
    assert.equal(target.outputHandler, 'edgeCollectorDataHandler')
    if (scope === 'template') assert.equal(model.configuration.outputHandler, undefined)
    assert.ok(rules.enabled('cloudReport'))
    rules.remove('cloudReport')
    assert.equal('outputHandler' in target, false)
    assert.equal(model.managedConfiguration.handler.provider, 'alarm')
    assert.ok(rules.enabled('handler'))
  }
  assert.ok(!createRules(t, point).rules.value.some((rule) => rule.key === 'cloudReport'))
})

test('legacy cleaning stays after conversion and before filtering, including disabled rules and conversion-free configurations',t=>{
  const model=point(),rules=createRules(t,()=>model)
  model.managedConfiguration={
    converter:{enabled:true,provider:'scale',configuration:{factor:0.1}},
    outlier:{enabled:true,provider:'range',configuration:{min:0,max:100}},
    processor:{enabled:true,provider:'signal',configuration:{algorithm:'median',window:3}},
  }
  const before=JSON.stringify(model)
  assert.deepEqual(rules.visibleGroups.value.map(group=>group.key),['calculation','cleaning','signal'])
  assert.equal(rules.visibleGroups.value[1].description,'collectorProcessing.cleaningConvertedHint')
  assert.equal(JSON.stringify(model),before)
  rules.remove('outlier')
  assert.deepEqual(rules.groups.value.slice(0,3).map(group=>group.key),['cleaning','calculation','signal'])
  assert.deepEqual(rules.visibleGroups.value.map(group=>group.key),['calculation','signal'])
  rules.add('outlier');rules.remove('converter')
  assert.deepEqual(rules.visibleGroups.value.map(group=>group.key),['cleaning','signal'])
  assert.equal(rules.visibleGroups.value[0].description,'collectorProcessing.cleaningSourceHint')
})

test('stateful cleaning is configured before conversion and validated independently from smoothing',async t=>{
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  rules.add('outlier');rules.add('converter');rules.add('processor')
  rules.cleaningAction.value='hampel'
  assert.equal(model.managedConfiguration.outlier.provider,'signal')
  assert.equal(model.managedConfiguration.outlier.configuration.window,7)
  assert.equal(rules.cleaningAction.value,'hampel')
  assert.equal(model.managedConfiguration.processor.configuration.algorithm,'ema')
  assert.equal(rules.visibleGroups.value[0].key,'cleaning')
  await assert.doesNotReject(rules.validate())
  model.managedConfiguration.outlier.configuration.window=4
  await assert.rejects(rules.validate(),/collectorSignal.invalid/)
  rules.cleaningAction.value='max-rate'
  model.managedConfiguration.outlier.configuration.limit='2'
  await assert.doesNotReject(rules.validate())
  assert.equal(rules.cleaningOptions.value.some(item=>item.value === 'hampel'),true)
})

test('algorithm switching initializes compatible parameters instead of retaining an invalid window',async t=>{
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  rules.add('processor');rules.signalAlgorithm.value='moving-average'
  assert.equal(model.managedConfiguration.processor.configuration.window,8)
  rules.signalAlgorithm.value='median'
  assert.equal(model.managedConfiguration.processor.configuration.window,3)
  await assert.doesNotReject(rules.validate())
})

test('invalid-value cleaning keeps range drafts and validates markers without changing precision',async t=>{
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  rules.add('outlier');rules.add('converter')
  model.managedConfiguration.outlier.configuration.min='9007199254740993'
  model.managedConfiguration.outlier.configuration.max='9007199254740994'
  rules.cleaningAction.value='valid-number'
  assert.equal(model.managedConfiguration.outlier.provider,'valid-number')
  assert.equal(rules.visibleGroups.value[0].key,'cleaning')
  model.managedConfiguration.outlier.configuration.invalidValues=['9007199254740993','-9999']
  await assert.doesNotReject(rules.validate())
  rules.cleaningAction.value='clamp'
  assert.equal(model.managedConfiguration.outlier.configuration.min,'9007199254740993')
  rules.cleaningAction.value='valid-number'
  assert.deepEqual(model.managedConfiguration.outlier.configuration.invalidValues,['9007199254740993','-9999'])
  model.managedConfiguration.outlier.configuration.invalidValues=['NaN']
  await assert.rejects(rules.validate(),/invalidMarkers/)
})

test('numeric and text states use backend-declared confirmation capabilities',async t=>{
  const capabilities=reactive({dataType:{id:'int'}}),model=point()
  const rules=createRules(t,()=>model,()=>capabilities,algorithm=>algorithm === 'debounce' ? ['number','boolean','string','enum'] : ['number'])
  rules.add('processor');rules.signalAlgorithm.value='debounce'
  assert.equal(rules.signalOptions.value.find(item=>item.value === 'debounce').disabled,false)
  await assert.doesNotReject(rules.validate())
  capabilities.dataType.id='string'
  assert.equal(rules.signalOptions.value.find(item=>item.value === 'debounce').disabled,false)
  assert.equal(rules.signalOptions.value.find(item=>item.value === 'ema').disabled,true)
  rules.signalAlgorithm.value='ema'
  await assert.rejects(rules.validate(),/collectorSignal.invalid/)
})

test('new range cleaning uses a switchable action before conversion without formula controls', t => {
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  rules.add('outlier');rules.add('converter')
  assert.equal(model.managedConfiguration.outlier.provider,'range')
  assert.equal(rules.visibleGroups.value[0].key,'cleaning')
  rules.cleaningAction.value='clamp'
  assert.equal(model.managedConfiguration.outlier.configuration.action,'clamp')
  assert.equal(model.managedConfiguration.outlier.configuration.beforeConversion,true)
  assert.equal(rules.formulas.outlier.value.value,undefined)
  assert.deepEqual(rules.conversionModes.value.map(mode => mode.value), ['simple','formula','linear','enum','bit'])
  rules.cleaningAction.value='ignore'
  assert.equal(rules.formulas.outlier.value.value.root.operands[0].operator,'ge')
})

test('conversion formulas accept null as ignore and arithmetic reset is explicit', t => {
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  rules.add('converter')
  const formula=rules.formulas.converter
  formula.start();formula.update({version:1,root:{type:'literal',valueType:'null',value:null}});formula.done(()=>true)
  assert.equal(formula.editing.value,false)
  assert.equal(formula.invalid.value,false)
  assert.equal(model.managedConfiguration.converter.configuration.expression.root.valueType,'null')
  formula.resetSimple()
  assert.equal(formula.simple.value,true)
  assert.equal(formula.steps.value[0].value,'1')
})
function createRules(t, getModel, capabilities = () => ({}), inputTypes = () => undefined, outputScope) {
  const scope = effectScope()
  t.after(() => scope.stop())
  return scope.run(() => useProcessingRules(getModel, capabilities, inputTypes, outputScope))
}

test('signal processing is optional, follows conversion and retains parameters in the local draft',async t=>{
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  assert.equal(model.managedConfiguration,undefined)
  rules.add('converter');rules.add('processor')
  assert.equal(model.managedConfiguration.processor.configuration.algorithm,'ema')
  assert.deepEqual(rules.visibleGroups.value.flatMap(group=>group.rules.map(rule=>rule.key)),['converter','processor'])
  model.managedConfiguration.processor.configuration.timeMillis=10
  rules.signalAlgorithm.value='median'
  assert.equal(model.managedConfiguration.processor.configuration.window,3)
  rules.signalAlgorithm.value='ema'
  rules.remove('processor');rules.add('processor')
  assert.equal(model.managedConfiguration.processor.configuration.timeMillis,10)
  await assert.doesNotReject(rules.validate())
  model.managedConfiguration.processor.configuration.timeMillis=0
  await assert.rejects(rules.validate(),/collectorSignal.invalid/)
})

test('Boolean points start with debounce and engineering span must be explicitly entered',async t=>{
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'boolean'}}))
  rules.add('processor');assert.equal(model.managedConfiguration.processor.configuration.algorithm,'debounce')
  assert.equal(rules.pushModes.value.find(mode=>mode.value === 'spanPercent').disabled,true)
  const numericModel=point(),numericRules=createRules(t,()=>numericModel,()=>({dataType:{id:'double'}}))
  numericRules.add('deadband');numericRules.pushMode.value='spanPercent'
  assert.equal(numericModel.managedConfiguration.deadband.configuration.high,undefined)
  await assert.rejects(numericRules.validate(),/collectorSignal.invalid/)
  Object.assign(numericModel.managedConfiguration.deadband.configuration,{low:'0',high:'200',threshold:'1'})
  await assert.doesNotReject(numericRules.validate())
  numericRules.pushMode.value='formula'
  assert.equal(numericModel.managedConfiguration.deadband.configuration.expression.root.value,true)
})

test('hysteresis changes the push condition context to Boolean without changing the input schema',t=>{
  const model=point(),rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  rules.add('processor');rules.add('deadband');rules.add('outlier')
  model.managedConfiguration.processor.configuration={algorithm:'hysteresis',lower:10,upper:20}
  assert.equal(rules.formulas.deadband.context.value.references[0].schema.type,'boolean')
  assert.equal(rules.formulas.outlier.context.value.references[0].schema.type,'double')
})

test('reading rules does not dirty the draft and follows a replaced draft', t => {
  const current = ref(point()), rules = createRules(t, () => current.value)
  const before = JSON.stringify(current.value)
  assert.equal(rules.managed.value.converter, undefined)
  assert.equal(rules.enabled('converter'), false)
  assert.equal(rules.error.value, '')
  assert.equal(JSON.stringify(current.value), before)
  current.value = reactive({ ...point(), managedConfiguration:{ converter:{ enabled:true, provider:'scale', configuration:{ factor:2 } } } })
  assert.equal(rules.managed.value.converter.configuration.factor, 2)
})

test('removing and adding rules retains parameters and unrelated features', t => {
  const model = point()
  model.managedConfiguration = { converter:{ enabled:true, provider:'scale', configuration:{ factor:0.1, scale:4 } }, deadband:{ enabled:true, provider:'term', configuration:{ terms:[] } } }
  model.features = ['storageData','vendorFeature']
  const rules = createRules(t, () => model), deadband = JSON.stringify(model.managedConfiguration.deadband)
  rules.remove('converter'); rules.add('converter')
  assert.deepEqual(model.managedConfiguration.converter.configuration, { factor:0.1, scale:4 })
  rules.add('changedOnly'); rules.add('changedOnly')
  rules.storageValues.value = ['storageOutlier','storageDeadband']
  assert.deepEqual(model.features, ['vendorFeature','changedOnly','storageOutlier','storageDeadband'])
  rules.remove('changedOnly'); rules.remove('storage')
  assert.deepEqual(model.features, ['vendorFeature'])
  assert.equal(JSON.stringify(model.managedConfiguration.deadband), deadband)
  rules.remove('converter'); model.managedConfiguration.converter = { enabled:false }; rules.add('converter')
  assert.equal(model.managedConfiguration.converter.provider, 'expression')
})

test('validation respects range bounds and optional scale defaults', async t => {
  const model = point(), rules = createRules(t, () => model)
  model.managedConfiguration = { outlier:{enabled:true,provider:'range',configuration:{min:0,max:0}} }
  await assert.rejects(rules.validate(), /invalidRange/)
  model.managedConfiguration.outlier.configuration.max = 1
  model.managedConfiguration.converter = {enabled:true,provider:'scale',configuration:{factor:0,scale:0}}
  await assert.doesNotReject(rules.validate())
  model.managedConfiguration.converter.configuration = {}
  await assert.doesNotReject(rules.validate())
  model.managedConfiguration.converter.configuration.scale = -1
  assert.ok(rules.errors.value.converter)
  await assert.rejects(rules.validate(), /invalidPrecision/)
  rules.remove('converter')
  await assert.doesNotReject(rules.validate())
})

test('编辑条件公式时切换到最小变化可继续应用，切回公式保留原配置', async t => {
  const model = point()
  const rules = createRules(t, () => model, () => ({ dataType: { id: 'double' } }))
  rules.add('deadband')
  const formula = rules.formulas.deadband
  const original = formula.value.value
  formula.start()
  await assert.rejects(rules.validate(), /finishFormula/)
  rules.pushMode.value = 'absolute'
  assert.equal(formula.editing.value, false)
  await assert.doesNotReject(rules.validate())
  rules.pushMode.value = 'formula'
  assert.deepEqual(formula.value.value, original)
})

test('旧异常值范围和点位死区同时回显，新增映射后保留原有边界和差值条件', async t => {
  const model = point()
  model.managedConfiguration = {
    outlier: { enabled:true, provider:'range', configuration:{ min:0, max:100 } },
    deadband: { enabled:true, provider:'term', configuration:{ terms:[{
      terms:[{ column:"this['currentValue'] - this['lastValue']", termType:'neq', value:5 }]
    }] } }
  }
  const before = JSON.stringify(model.managedConfiguration)
  const rules = createRules(t, () => model, () => ({ dataType:{ id:'double' } }))
  assert.deepEqual(rules.visibleGroups.value.flatMap(group => group.rules.map(rule => rule.key)), ['outlier','deadband'])
  assert.equal(rules.cleaningAction.value, 'ignore')
  assert.deepEqual(rules.formulas.outlier.value.value.root.operands.map(node => node.operator), ['gt','lt'])
  assert.equal(rules.pushMode.value, 'formula')
  const condition = rules.formulas.deadband.value.value.root
  assert.equal(condition.left.operator, 'subtract')
  assert.equal(condition.operator, 'ne')
  assert.equal(condition.right.value, '5')
  rules.add('converter')
  rules.changeConversionMode('linear')
  await rules.validate()
  const { outlier, deadband } = model.managedConfiguration
  assert.equal(JSON.stringify({ outlier, deadband }), before)
})

test('MathLive edits the pass predicate without inversion or rewriting the original on read', async t => {
  const model = point(), rules = createRules(t, () => model)
  rules.add('deadband')
  model.managedConfiguration.deadband = { enabled:true,provider:'term',configuration:{ extension:'keep', terms:[{ key:'group', type:'and', terms:[{ key:'term', column:'currentValue', termType:'gt', value:0 }] }] } }
  const before = JSON.stringify(model)
  const formula=rules.formulas.deadband
  assert.equal(formula.value.value.root.operator, 'gt')
  assert.equal(JSON.stringify(model), before)
  formula.start(); formula.update({version:1,root:{type:'binary',operator:'gt',left:{type:'binary',operator:'subtract',left:{type:'reference',id:'currentValue',path:[]},right:{type:'reference',id:'lastValue',path:[]}},right:{type:'literal',valueType:'int',value:-5}}})
  await assert.rejects(rules.validate(), /finishFormula/)
  formula.done(()=>true)
  assert.equal(model.managedConfiguration.deadband.provider,'expression')
  assert.equal(model.managedConfiguration.deadband.configuration.expression.root.left.operator,'subtract')
  assert.equal(model.managedConfiguration.deadband.configuration.extension, 'keep')
  await assert.doesNotReject(rules.validate())
  const saved=JSON.stringify(model)
  formula.start();formula.update({version:1,root:{type:'literal',valueType:'int',value:42}});formula.done(()=>true)
  assert.equal(formula.typeError.value,true)
  assert.equal(JSON.stringify(model),saved)
  formula.cancel()
})

test('extended conditions and unknown providers remain intact when read or re-enabled', async t => {
  const model = point()
  model.managedConfiguration = { deadband:{ enabled:true, provider:'term', configuration:{ terms:[{ terms:[{ column:'vendorExpression', termType:'btw', value:[1,2] }] }] } }, converter:{ enabled:true, provider:'custom', configuration:{ script:'keep' } } }
  const before = JSON.stringify(model), rules = createRules(t, () => model)
  assert.equal(rules.formulas.deadband.value.value, undefined)
  await assert.doesNotReject(rules.validate())
  rules.remove('deadband'); rules.add('deadband')
  assert.equal(JSON.stringify(model), before)
})

test('alarm loads errors on demand and preserves fields when switching trigger types', async t => {
  let calls = 0
  lookupErrors = async () => { ++calls; return { success:true, result:[{ code:0, description:'Zero code' }] } }
  const model = point(), rules = createRules(t, () => model)
  await nextTick(); assert.equal(calls, 0)
  rules.add('handler'); await nextTick(); await nextTick()
  assert.equal(calls, 1)
  model.managedConfiguration.handler.configuration.alarmName = 'Custom name'
  model.managedConfiguration.handler.configuration.level = 2
  model.managedConfiguration.handler.configuration.shakeLimit.rolling = true
  rules.alarm.trigger.value = 'code:0'
  assert.equal(model.managedConfiguration.handler.configuration.code, 0)
  assert.equal(model.managedConfiguration.handler.configuration.reason, undefined)
  assert.equal(rules.alarm.trigger.value, 'code:0')
  rules.alarm.trigger.value = 'reason:deadband'
  rules.alarm.setLimit({ time:10 })
  assert.equal(model.managedConfiguration.handler.configuration.code, undefined)
  assert.equal(model.managedConfiguration.handler.configuration.reason, 'deadband')
  assert.equal(model.managedConfiguration.handler.configuration.alarmName, 'Custom name')
  assert.equal(model.managedConfiguration.handler.configuration.level, 2)
  assert.equal(model.managedConfiguration.handler.configuration.shakeLimit.rolling, true)
  rules.alarm.setLimit({ threshold:null })
  await assert.rejects(rules.validate(), /incompleteAlarm/)
  rules.alarm.setNumber('time', '0')
  await assert.doesNotReject(rules.validate())
  rules.alarm.setNumber('time', '')
  await assert.rejects(rules.validate(), /incompleteAlarm/)
  rules.alarm.setLimit({ enabled:false })
  await assert.doesNotReject(rules.validate())
})

test('alarm failures can be retried without altering configuration', async t => {
  lookupErrors = async () => { throw new Error('offline') }
  const model = point(), rules = createRules(t, () => model)
  rules.add('handler'); await nextTick(); await nextTick()
  const before = JSON.stringify(model)
  assert.equal(rules.alarm.failed.value, true)
  lookupErrors = async () => ({ success:true, result:[{ code:100, name:'timeout' }] })
  await rules.alarm.load()
  assert.equal(rules.alarm.failed.value, false)
  assert.ok(rules.alarm.options.value.some(option => option.value === 'code:100'))
  assert.equal(JSON.stringify(model), before)
})

test('numeric rule choices follow native and decoded types and ignore stale responses', async t => {
  const pending = new Map()
  lookupType = id => new Promise(resolve => pending.set(id, resolve))
  const model = point(), capabilities = reactive({ dataType:{ id:'boolean' } })
  const rules = createRules(t, () => model, () => capabilities)
  assert.equal(rules.numeric.value, false)
  assert.equal(rules.formulas.outlier.context.value.references[0].schema.type, 'boolean')
  model.managedConfiguration = { codec:'oldCodec' }; await nextTick()
  model.managedConfiguration.codec = 'newCodec'; await nextTick()
  pending.get('newCodec')({ success:true, result:{ dataType:{ id:'boolean' } } }); await nextTick()
  assert.equal(rules.numeric.value, false)
  pending.get('oldCodec')({ success:true, result:{ dataType:{ id:'int' } } }); await nextTick()
  assert.equal(rules.numeric.value, false)
  model.managedConfiguration.codec = undefined; capabilities.dataType.id = 'double'; await nextTick()
  assert.equal(rules.numeric.value, true)
})

test('arithmetic uses the shared decimal steps and retains invalid local drafts', async t => {
  const model=point(), rules=createRules(t,()=>model,()=>({dataType:{id:'double'}}))
  rules.add('converter')
  const formula=rules.formulas.converter
  assert.equal(formula.simple.value,true)
  const steps=[{operator:'divide',value:'100'},{operator:'add',value:'9007199254740993.125'}]
  formula.updateSteps(steps)
  assert.equal(formula.value.value.root.right.value,'9007199254740993.125')
  formula.updateSteps([{operator:'divide',value:'0'},steps[1]])
  await assert.rejects(rules.validate(),/finishFormula/)
  const {processingPending}=load(fileURLToPath(new URL('../utils/processingDraft.ts',import.meta.url)))
  assert.equal(processingPending(model),true)
  const remount=createRules(t,()=>model)
  assert.equal(remount.formulas.converter.steps.value[0].value,'0')
  formula.updateSteps(steps)
  formula.start(); formula.cancel()
  assert.deepEqual(formula.steps.value,steps)
  formula.start();formula.done(()=>true)
  assert.equal(formula.simple.value,false)
  formula.simplify()
  assert.equal(formula.simple.value,true)
  assert.deepEqual(formula.steps.value,steps)
  await assert.doesNotReject(rules.validate())
  assert.equal(processingPending(model),false)
})

test('a corrected formula can be accepted after a result type error and cancellation is lossless', t => {
  const model=point(),rules=createRules(t,()=>model)
  rules.add('outlier')
  const formula=rules.formulas.outlier,before=JSON.stringify(model)
  formula.start(); formula.update({version:1,root:{type:'literal',valueType:'int',value:'1'}});formula.done(()=>true)
  assert.equal(formula.invalid.value,true)
  formula.update({version:1,root:{type:'literal',valueType:'boolean',value:false}});formula.done(()=>true)
  assert.equal(formula.editing.value,false)
  assert.equal(formula.value.value.root.value,false)
  formula.start();formula.update({version:1,root:{type:'literal',valueType:'boolean',value:true}});formula.cancel()
  assert.equal(formula.value.value.root.value,false)
  assert.notEqual(JSON.stringify(model),before)
})

test('legacy cleaning keeps its position until explicitly replaced and long constants keep precision',t=>{
  const model=point(),rules=createRules(t,()=>model)
  model.managedConfiguration={converter:{enabled:true,provider:'scale',configuration:{factor:0.1}},outlier:{enabled:true,provider:'range',configuration:{min:'9007199254740993',max:'9007199254740994'}}}
  assert.equal(rules.visibleGroups.value[0].key,'calculation')
  const formula=rules.formulas.outlier
  assert.equal(formula.value.value.root.operands[0].right.valueType,'long')
  assert.equal(formula.value.value.root.operands[0].right.value,'9007199254740993')
  assert.equal(formula.value.value.root.operands[0].operator,'gt')
  assert.equal(formula.value.value.root.operands[1].operator,'lt')
  formula.start();formula.done(()=>true)
  assert.equal(rules.visibleGroups.value[0].key,'cleaning')
})

test('writable formulas require an explicit write transformation',async t=>{
  const model=point(),rules=createRules(t,()=>model)
  model.accessModes=['read','write'];rules.add('converter')
  await assert.rejects(rules.validate(),/writeFormulaRequired/)
  rules.writeFormula.start();rules.writeFormula.done(()=>true)
  await assert.doesNotReject(rules.validate())
  assert.equal(model.managedConfiguration.converter.configuration.writeExpression.root.id,'currentValue')
  assert.equal(rules.formulas.converter.simple.value,false) // 未知输入类型不推断成数值。
  assert.equal(model.managedConfiguration.converter.configuration.editorMode,undefined)
  assert.equal(model.managedConfiguration.converter.configuration.writeEditorMode,'formula')
})

test('按位提取后用布尔值检测边沿，计次推送和变化推送独立保存', async t => {
  const model = point(), rules = createRules(t, () => model, () => ({dataType:{id:'int'}}))
  for (const key of ['outlier','converter','processor','changedOnly','deadband']) rules.add(key)
  rules.cleaningAction.value = 'quality'
  rules.changeConversionMode('bit')
  rules.signalAlgorithm.value = 'edge'
  rules.pushMode.value = 'count'
  const config = model.managedConfiguration
  assert.deepEqual(config.outlier, {enabled:true,provider:'point-cleaning',configuration:{action:'quality',states:['good']}})
  assert.deepEqual(config.converter, {enabled:true,provider:'point-mapping',configuration:{type:'bit',index:0}})
  assert.deepEqual(config.processor, {enabled:true,provider:'edge',configuration:{direction:'rising'}})
  assert.deepEqual(config.deadband, {enabled:true,provider:'sample',configuration:{type:'count',every:2}})
  assert.equal(rules.pushModes.value.find(m => m.value === 'absolute').disabled, true)
  assert.equal(rules.enabled('changedOnly'), true)
  assert.equal(rules.visibleGroups.value[0].key, 'cleaning')
  await rules.validate()
  config.processor.configuration.direction = 'both'
  rules.pushMode.value = 'interval'
  assert.deepEqual(config.deadband.configuration, {type:'interval',every:1000})
  config.deadband.configuration.every = 0
  await assert.rejects(rules.validate(), /invalid/)
  rules.pushMode.value = 'formula'
  rules.signalAlgorithm.value = 'debounce'
  assert.equal(config.processor.provider, 'signal')
  assert.equal(config.deadband.provider, 'expression')
  await rules.validate()
})

test('清洗参数随算法切换，非法标记、过期时间和连续次数阻止提交', async t => {
  const model = point(), rules = createRules(t, () => model)
  rules.add('outlier')
  const outlier = model.managedConfiguration.outlier
  for (const action of ['fixed','previous','constant','zero','decrease','reset','quality']) {
    rules.cleaningAction.value = action
    assert.equal(outlier.configuration.action, action)
    await rules.validate()
    const invalid = {fixed:{invalidValues:['NaN']}, previous:{maxAgeMillis:0}, constant:{samples:1}, zero:{limit:-1}, quality:{states:[]}}
    if (invalid[action]) {
      Object.assign(outlier.configuration, invalid[action])
      await assert.rejects(rules.validate(), /invalid/)
    }
  }
  rules.cleaningAction.value = 'ignore'
  assert.equal(outlier.provider, 'range')
  await rules.validate()
})

test('range replacement actions keep decimal text, initialize only their own fields and validate bounds', async t => {
  const model = point(), rules = createRules(t, () => model, () => ({ dataType:{ id:'double' } }))
  rules.add('outlier')
  rules.cleaningAction.value = 'rangeFixed'
  assert.deepEqual(model.managedConfiguration.outlier, {
    enabled:true,
    provider:'point-cleaning',
    configuration:{ action:'rangeFixed', min:'', max:'', value:'' },
  })
  await assert.rejects(rules.validate(), /pointProcessing\.invalidMin/)
  Object.assign(model.managedConfiguration.outlier.configuration, {
    min:'9007199254740993', max:'9007199254740994', value:'9007199254740993',
  })
  await assert.doesNotReject(rules.validate())
  model.managedConfiguration.outlier.configuration.value = '9007199254740995'
  await assert.rejects(rules.validate(), /pointProcessing\.invalidReplacementValue/)
  model.managedConfiguration.outlier.configuration.value = '0'
  model.managedConfiguration.outlier.configuration.min = '-0.2'
  model.managedConfiguration.outlier.configuration.max = '1.3'
  await assert.doesNotReject(rules.validate())
  for (const max of [' 1.3', '1e2147483649', '0e-2147483648', '1.0e-2147483647']) {
    model.managedConfiguration.outlier.configuration.max = max
    await assert.rejects(rules.validate(), /pointProcessing\.invalidMax/)
  }
  Object.assign(model.managedConfiguration.outlier.configuration, {
    min:'-1e-2147483647', max:'1.0e2147483649', value:'0e+00000000002147483648',
  })
  await assert.doesNotReject(rules.validate())

  rules.cleaningAction.value = 'rangePrevious'
  assert.deepEqual(model.managedConfiguration.outlier.configuration, { action:'rangePrevious', min:'', max:'', maxAgeMillis:30000 })
  Object.assign(model.managedConfiguration.outlier.configuration, { min:'0', max:'100', maxAgeMillis:9007199254740991 })
  await assert.doesNotReject(rules.validate())
  model.managedConfiguration.outlier.configuration.maxAgeMillis = 0
  await assert.rejects(rules.validate(), /pointProcessing\.invalidMaxAge/)
  model.managedConfiguration.outlier.configuration.maxAgeMillis = 1.5
  await assert.rejects(rules.validate(), /pointProcessing\.invalidMaxAge/)
  model.managedConfiguration.outlier.configuration.maxAgeMillis = 9007199254740992
  await assert.rejects(rules.validate(), /pointProcessing\.invalidMaxAge/)
})

test('range action rules keep decimal strings, distinguish field errors and only accept safe age numbers', async t => {
  const model = point(), rules = createRules(t, () => model, () => ({ dataType:{ id:'double' } }))
  rules.add('outlier')

  rules.cleaningAction.value = 'rangePrevious'
  const config = model.managedConfiguration.outlier.configuration
  assert.deepEqual(config, { action:'rangePrevious', min:'', max:'', maxAgeMillis:30000 })
  assert.equal(invalidPointCleaningField(config, true), 'min')
  await assert.rejects(rules.validate(), /pointProcessing\.invalidMin/)
  config.min = '0'
  assert.equal(invalidPointCleaningField(config, true), 'max')
  await assert.rejects(rules.validate(), /pointProcessing\.invalidMax/)
  config.max = '-1'
  assert.equal(invalidPointCleaningField(config, true), 'range')
  await assert.rejects(rules.validate(), /pointProcessing\.invalidRange/)
  config.max = '100'
  assert.equal(invalidPointCleaningField(config, true), undefined)

  // 规则层：非法原文不会被转成数字，字段错误指向有效期；合规数字文本才转安全整数。
  for (const input of ['', '0', '1.5', '-1', '9007199254740992', '1000 ']) {
    assert.equal(maxAgeMillisFromInput(input), undefined)
    config.maxAgeMillis = input
    assert.equal(config.maxAgeMillis, input)
    assert.equal(invalidPointCleaningField(config, true), 'maxAgeMillis')
    await assert.rejects(rules.validate(), /pointProcessing\.invalidMaxAge/)
  }
  for (const [input, expected] of [['1', 1], ['1000', 1000], ['9007199254740991', 9007199254740991]]) {
    assert.equal(maxAgeMillisFromInput(input), expected)
    config.maxAgeMillis = expected
    assert.equal(invalidPointCleaningField(config, true), undefined)
    await assert.doesNotReject(rules.validate())
  }
  config.maxAgeMillis = '1000'
  assert.equal(invalidPointCleaningField(config, true), 'maxAgeMillis')
  await assert.rejects(rules.validate(), /pointProcessing\.invalidMaxAge/)
  config.maxAgeMillis = 1000

  rules.cleaningAction.value = 'rangeFixed'
  assert.deepEqual(model.managedConfiguration.outlier.configuration,
    { action:'rangeFixed', min:'', max:'', value:'' })
  assert.equal(invalidPointCleaningField(model.managedConfiguration.outlier.configuration, true), 'min')
  Object.assign(model.managedConfiguration.outlier.configuration,
    { min:'9007199254740993e0', max:'9007199254740994', value:'' })
  assert.equal(invalidPointCleaningField(model.managedConfiguration.outlier.configuration, true), 'value')
  await assert.rejects(rules.validate(), /pointProcessing\.invalidReplacementValue/)
  model.managedConfiguration.outlier.configuration.value = '9007199254740995'
  await assert.rejects(rules.validate(), /pointProcessing\.invalidReplacementValue/)
  model.managedConfiguration.outlier.configuration.value = '9007199254740993e0'
  assert.equal(model.managedConfiguration.outlier.configuration.min, '9007199254740993e0')
  assert.equal(model.managedConfiguration.outlier.configuration.value, '9007199254740993e0')
  await assert.doesNotReject(rules.validate())
  Object.assign(model.managedConfiguration.outlier.configuration, { min:'0', max:'0', value:'0' })
  await assert.doesNotReject(rules.validate())
  Object.assign(model.managedConfiguration.outlier.configuration, { min:'1.25', max:'1.5', value:'1.5' })
  await assert.doesNotReject(rules.validate())
  Object.assign(model.managedConfiguration.outlier.configuration, { min:'1.5', max:'1.25', value:'1.3' })
  assert.equal(invalidPointCleaningField(model.managedConfiguration.outlier.configuration, true), 'range')
  await assert.rejects(rules.validate(), /pointProcessing\.invalidRange/)
  Object.assign(model.managedConfiguration.outlier.configuration, { min:'-1.5', max:'0.25', value:'0' })
  await assert.doesNotReject(rules.validate())
  model.managedConfiguration.outlier.configuration.min = ' 1.3'
  await assert.rejects(rules.validate(), /pointProcessing\.invalidMin/)
})
// 真实输入事件、失焦与保存请求由 tests/pointBatchCellEditorDom.test.mjs 的新增用例覆盖（已编写，未执行）；
// 真实浏览器页面、保存后重开与数据库结果待负责人验收。

test('映射校验范围、枚举唯一性、位号和读写权限，重新打开保留原配置', async t => {
  const model = point(), rules = createRules(t, () => model)
  rules.add('converter')
  const converter = model.managedConfiguration.converter
  rules.changeConversionMode('linear')
  converter.configuration.high = converter.configuration.low
  await assert.rejects(rules.validate(), /invalid/)
  rules.changeConversionMode('bit')
  converter.configuration.index = 64
  await assert.rejects(rules.validate(), /invalid/)
  rules.changeConversionMode('enum')
  converter.configuration.entries = [{key:'0',label:'空闲'}, {key:'0',label:'运行'}]
  await assert.rejects(rules.validate(), /invalid/)
  converter.configuration.entries[1].key = '1'
  const reopened = createRules(t, () => model)
  assert.equal(reopened.conversion.value.value, 'enum')
  assert.equal(reopened.signalOptions.value.find(m => m.value === 'edge').disabled, true)
  await reopened.validate()
  model.accessModes = ['read',{value:'write'}]
  await assert.rejects(reopened.validate(), /readOnly/)
  reopened.changeConversionMode('formula')
  assert.equal(reopened.formulas.converter.editing.value, true)
  reopened.formulas.converter.cancel()
  assert.equal(converter.provider, 'point-mapping')
  assert.equal(converter.configuration.entries[1].label, '运行')
  reopened.changeConversionMode('formula')
  reopened.formulas.converter.done(() => true)
  assert.equal(model.managedConfiguration.converter.provider, 'expression')
  assert.equal(model.managedConfiguration.converter.configuration.entries, undefined)
})
