import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {transformSync} from 'esbuild'
import {parse,compileScript} from 'vue/compiler-sfc'
import * as vue from 'vue'
import {renderToString} from 'vue/server-renderer'
import {JSDOM} from 'jsdom'
import * as presentation from '../utils/runtimePresentation.ts'
import * as timeline from '../utils/recordingTimeline.ts'

const require=createRequire(import.meta.url)
const words=JSON.parse(readFileSync(new URL('../locales/lang/zh.json',import.meta.url),'utf8'))
const t=(key,args={})=>String(key.split('.').reduce((value,name)=>value?.[name],words) || key).replace('{count}',args.count)
const {descriptor}=parse(readFileSync(new URL('../views/data-collect/components/workspace/DiagnosticContent.vue',import.meta.url),'utf8'))
const {content}=compileScript(descriptor,{id:'diagnostic-summary',inlineTemplate:true})
const module={exports:{}}
new Function('require','module','exports',transformSync(content,{loader:'ts',format:'cjs'}).code)(name=>{
  if(name==='vue-i18n')return {useI18n:()=>({t,te:key=>key.startsWith('collectorRuntime.decisions.') && words.collectorRuntime?.decisions?.[key.split('.').at(-1)] !== undefined})}
  if(name.endsWith('WorkspaceStatus.vue'))return {default:{render:()=>null}}
  if(name.endsWith('runtimePresentation'))return presentation
  if(name.endsWith('recordingTimeline'))return timeline
  return require(name)
},module,module.exports)

async function render(actions,failure) {
  const app=vue.createSSRApp(module.exports.default,{embedded:true,state:{loading:false,error:'',definitions:[],recording:{active:true,executions:[{id:1,status:'completed',actions,failure}]}}})
  app.config.globalProperties.$t=t
  for(const name of ['a-spin','a-alert','a-collapse','a-collapse-panel'])
    app.component(name,{setup:(_, {slots})=>()=>vue.h('div',slots.default?.())})
  app.component('AIcon',{render:()=>null})
  return renderToString(app)
}
const action={id:0,parentId:-1,action:'execution',timestamp:1,status:'completed',useNanos:0,startOffsetNanos:0,attributes:{}}
/** 只取明细摘要文本，逐条比较内容与出现次数，不做整页宽泛否定。 */
function summaries(html) {
  const {window}=new JSDOM(`<body>${html}</body>`)
  try {
    return [...window.document.querySelectorAll('.cw-action-summary')].map(node=>node.textContent)
  } finally {window.close()}
}
test('summary renders counts and available duration without inventing a timeline',async()=>{
  const html=await render([{...action,useNanos:20e6,attributes:{summary:true,occurrences:25,decision:'slow',thresholdNanos:10e6}}])
  assert.match(html,/已合并 25 次同类摘要/)
  assert.match(html,/20 ms/)
  assert.match(html,/10 ms/)
  assert.match(html,/采集耗时偏长/)
  assert.match(html,/仅保留摘要/)
  assert.doesNotMatch(html,/cw-timeline/)
  const failure=await render([{...action,attributes:{summary:true,occurrences:1}}],{timestamp:1,reason:'Bad_Timeout'})
  assert.doesNotMatch(failure,/0 μs|0 ns|cw-timeline/)
})
test('detailed sampled execution retains its actual timeline',async()=>{
  const html=await render([{...action,useNanos:2000}])
  assert.match(html,/cw-timeline/)
  assert.doesNotMatch(html,/仅保留摘要/)
})

test('outlier summaries show the exact reason text with status code and never arbitrary reasons',async()=>{
  const rows=[
    {code:0,decision:'passed',reason:undefined,text:'已通过'},
    {code:0,decision:'passed',reason:'rangeFixed',text:'越界，已用固定值替换'},
    {code:0,decision:'passed',reason:'rangePrevious',text:'越界，已用前值替换'},
    {code:0x80000000,decision:'filtered',reason:'rangeNoPrevious',text:'越界，无有效前值，已过滤 · 0x80000000'},
    {code:0x80000000,decision:'filtered',reason:'rangeExpired',text:'越界，前值已过期，已过滤 · 0x80000000'},
    {code:0x80000000,decision:'filtered',reason:'rangeInvalid',text:'非有效数值，已过滤 · 0x80000000'},
  ]
  for (const row of rows) {
    const html=await render([{...action,action:'outlier',tags:{pointId:'point-a'},attributes:{
      code:row.code,decision:row.decision,...(row.reason === undefined ? {} : {reason:row.reason}),
    }}])
    assert.deepEqual(summaries(html),[row.text])
  }
  // 未知、缺失、空串与原型键原因都保留原决策与状态码，不拼出任意 reason 原文。
  for (const attributes of [{reason:'unrecognized'},{reason:''},{reason:'constructor'},{reason:'toString'},{}]) {
    const html=await render([{...action,action:'outlier',tags:{pointId:'point-a'},
      attributes:{code:0x80000000,decision:'filtered',...attributes}}])
    assert.deepEqual(summaries(html),['已过滤 · 0x80000000'])
  }
  const otherStage=await render([{...action,action:'signal',tags:{pointId:'point-a'},
    attributes:{code:0x80000000,decision:'filtered',reason:'rangeFixed'}}])
  assert.deepEqual(summaries(otherStage),['已过滤 · 0x80000000'])
})

const outlier={...action,id:1,parentId:0,action:'outlier',tags:{pointId:'point-a'}}
const failure={pointId:'point-a',reason:'Bad_Timeout',code:0x800A0000}

test('range filters keep their original reason and code without displacing the latest timeout',()=>{
  const timeout={id:1,status:'failed',failure,actions:[
    action,
    {...outlier,action:'collect',status:'failed',attributes:{code:0x800A0000,decision:'failed'}},
  ]}
  for (const reason of ['rangeNoPrevious','rangeExpired','rangeInvalid']) {
    for (const code of [0x80000000,-2147483648]) {
      const step={...outlier,attributes:{code,decision:'filtered',reason}}
      const filtered={id:2,status:'completed',actions:[action,step]}
      assert.equal(presentation.actionTone(step),'gray')
      const replay=presentation.pointRecording({executions:[filtered]},'point-a')
      assert.equal(replay.executions.length,1)
      const [latest]=replay.executions
      assert.equal(latest.status,'completed')
      assert.equal(latest.failure,undefined)
      assert.deepEqual(latest.actions.map(item=>item.id),[1])
      assert.deepEqual(latest.actions[0].attributes,{code,decision:'filtered',reason})
      assert.deepEqual(presentation.recordingChoices(replay.executions),{latest,failed:undefined})

      const history=presentation.pointRecording({executions:[timeout,filtered]},'point-a')
      const choices=presentation.recordingChoices(history.executions)
      assert.deepEqual(choices.latest,latest)
      assert.equal(choices.failed.id,1)
      assert.equal(choices.failed.status,'failed')
      assert.deepEqual(choices.failed.failure,failure)
      assert.equal(presentation.actionTone(choices.failed.actions[0]),'bad')
    }
  }
})

test('a failure on the same point takes priority over a completed range filter',()=>{
  const step={...outlier,attributes:{code:0x80000000,decision:'filtered',reason:'rangeExpired'}}
  const execution={id:1,status:'failed',failure,actions:[action,step]}
  const replay=presentation.pointRecording({executions:[execution]},'point-a')
  assert.equal(replay.executions[0].status,'failed')
  assert.deepEqual(presentation.recordingChoices(replay.executions).failed.failure,failure)
})

test('explicit errors, other Bad codes and unrelated actions stay failed in point replay',()=>{
  const attributes={code:0x80000000,decision:'filtered',reason:'rangeInvalid'}
  const step={...outlier,attributes}
  for (const change of [
    {status:'failed'}, {status:'cancelled'}, {errorType:'ReadError'}, {errorMessage:'timeout'},
    {attributes:{...attributes,success:false}},
    {attributes:{...attributes,code:0x800A0000}},
    {attributes:{...attributes,code:0x180000000}},
    {attributes:{...attributes,reason:'unknown'}},
    {attributes:{code:0x80000000,decision:'filtered'}},
    {action:'collect'}, {attributes:{...attributes,decision:'passed'}},
  ]) {
    const failed={...step,...change}
    assert.equal(presentation.actionTone(failed),'bad',JSON.stringify(change))
    const replay=presentation.pointRecording({executions:[{id:1,status:'completed',actions:[action,failed]}]},'point-a')
    assert.equal(replay.executions[0].status,'failed')
    assert.equal(presentation.recordingChoices(replay.executions).failed.id,1)
  }
})
