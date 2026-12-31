import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname,resolve} from 'node:path'
import {transformSync} from 'esbuild'
import {parse,compileScript,compileTemplate} from 'vue/compiler-sfc'
import {JSDOM} from 'jsdom'

const dom=new JSDOM('<body></body>',{pretendToBeVisual:true,url:'http://localhost/'})
dom.window.matchMedia=query=>({media:query,matches:false,addListener(){},removeListener(){}})
for(const name of ['window','document','navigator','Element','HTMLElement','Node','SVGElement','ShadowRoot','MutationObserver','getComputedStyle','requestAnimationFrame','cancelAnimationFrame']) {
  const value=['getComputedStyle','requestAnimationFrame','cancelAnimationFrame'].includes(name)?dom.window[name].bind(dom.window):dom.window[name]
  Object.defineProperty(globalThis,name,{value,configurable:true})
}
after(()=>dom.window.close())
// Load runtime-dom and the production Ant control after DOM globals are present.
const vue=await import('vue'),require=createRequire(import.meta.url)
const Switch=require('ant-design-vue/lib/switch').default
const TextArea=require('ant-design-vue/lib/input/TextArea').default
const Select=require('ant-design-vue/lib/select').default,Tag=require('ant-design-vue/lib/tag').default
const Form=require('ant-design-vue/lib/form').default,FormItem=require('ant-design-vue/lib/form/FormItem').default
const Modal=require('ant-design-vue/lib/modal').default
const moduleRoot=resolve(import.meta.dirname,'..'),words=JSON.parse(readFileSync(resolve(moduleRoot,'locales/lang/zh.json'),'utf8'))
const t=key=>key.split('.').reduce((value,name)=>value?.[name],words) || key
const passthrough={setup:(_, {slots})=>()=>vue.h('span',slots.default?.())}
function loader(overrides={}) {
  const cache=new Map()
  function load(filename) {
    filename=resolve(moduleRoot,filename)
    if(cache.has(filename))return cache.get(filename)
    let source=readFileSync(filename,'utf8')
    if(filename.endsWith('.vue')){const {descriptor}=parse(source,{filename});source=compileScript(descriptor,{id:'batch-dom',inlineTemplate:true}).content}
    const module={exports:{}}
    new Function('require','module','exports',transformSync(source,{loader:'ts',format:'cjs'}).code)(name=>{
      if(name==='vue')return overrides.vue || vue
      if(filename.endsWith('useObjectState.ts') && (name.startsWith('../../../api/') || name==='@jetlinks-web/utils'))return {}
      if(name==='vue-i18n')return {I18nT:{setup:(_, {slots})=>()=>vue.h('span', slots.value?.())},useI18n:()=>({t,te:key=>t(key)!==key,locale:vue.ref('zh')})}
      if(name==='@jetlinks-web-core/components')return {SelectOption:load('../../jetlinks-web-core/src/components/SelectOption/index.vue').default,AutoFitText:load('../../jetlinks-web-core/src/components/AutoFitText/index.vue').default}
      if(Object.hasOwn(overrides,name))return overrides[name]
      if(name.startsWith('.')){let path=resolve(dirname(filename),name);if(!existsSync(path))path+='.ts';return load(path)}
      return require(name)
    },module,module.exports)
    cache.set(filename,module.exports);return module.exports
  }
  return load
}
function mount(component,components={},translate=t) {
  const container=document.createElement('div');document.body.append(container)
  const app=vue.createApp(component)
  app.config.globalProperties.$t=translate
  app.component('a-form',Form).component('a-form-item',FormItem).component('a-select',Select).component('a-tag',Tag).component('a-tooltip',passthrough).component('a-checkbox',passthrough).component('a-input',components['a-input'] || passthrough).component('a-button',components['a-button'] || passthrough).component('a-empty',passthrough).component('AIcon',{render:()=>null})
  for(const [name,control] of Object.entries(components))if(app.component(name)!==control)app.component(name,control)
  app.mount(container)
  return {container,close(){app.unmount();container.remove()}}
}
function mouse(target,type){target.dispatchEvent(new dom.window.MouseEvent(type,{bubbles:true,composed:true}))}
const settle=async()=>{await Promise.resolve();await vue.nextTick()}

test('history details virtualize rows, expand structured values and request more only at the bottom',async()=>{
  const load=loader(),Table=load('views/data-collect/components/workspace/PointHistoryTable.vue').default
  const Scroll=load('../../jetlinks-web-core/src/components/VirtualScroll/index.vue').default
  const rows=Array.from({length:1000},(_,i)=>({id:String(i),rowIndex:i+2,timestamp:i,value:i===1?[0,false]:i,reason:'normal'}))
  let more=0
  const state={tableRows:vue.ref(rows),samples:vue.ref(rows),source:vue.ref('stored'),effectiveAggregation:vue.ref('raw'),total:vue.ref(2000),expandedId:vue.ref(),loadMore:()=>more++,formatTime:String,formatClock:String,formatDate:()=> '2026-11-26'}
  const page=mount({setup:()=>()=>vue.h(Table,{state})},{VirtualScroll:Scroll,'a-button':require('ant-design-vue/lib/button').default})
  try {
    await settle()
    assert.ok(page.container.querySelectorAll('[role="row"]').length<30,'offscreen records are not mounted')
    assert.equal(page.container.querySelectorAll('[aria-expanded]').length,1,'scalar values need no expansion control')
    mouse(page.container.querySelector('[aria-expanded]'),'click');await settle()
    assert.equal(state.expandedId.value,'1');assert.ok(page.container.querySelector('pre').textContent.includes('false'))
    const viewport=page.container.querySelector('.cw-history-scroll')
    Object.defineProperties(viewport,{clientHeight:{value:300},scrollHeight:{value:56000}})
    viewport.scrollTop=55700;viewport.dispatchEvent(new dom.window.Event('scroll'));await settle()
    assert.equal(more,1)
    viewport.dispatchEvent(new dom.window.Event('scroll'));await settle();assert.equal(more,1)
  } finally {page.close()}
})

test('网关工作台按滚动位置请求下一页，顶部和右侧统一展示需要关注的点位',async()=>{
  const jumps=[]
  const stub={__esModule:true,default:passthrough}
  const load=loader({
    '@jetlinks-web-core/components/ConditionFilter':stub,
    '@jetlinks-web-core/store/menu':{useMenuStore:()=>({jumpPage:(name,params)=>jumps.push([name,params.query])})},
    '@jetlinks-web-core/utils/comm':{},
    '../../data-collect/components/workspace/PointValueDisplay.vue':stub,
    '../../data-collect/components/workspace/PointIo.vue':stub,
    '@vueuse/core':{...require('@vueuse/core'),useElementSize:()=>({width:vue.ref(680),height:vue.ref(388)})},
  })
  const {pointNeedsAttention}=load('utils/workspaceList.ts')
  const Overview=load('views/DataCollect/GatewayWorkbench/PointOverview.vue').default
  const Scroll=load('../../jetlinks-web-core/src/components/VirtualScroll/index.vue').default
  const points=vue.ref(Array.from({length:30},(_,i)=>({
    id:String(i),name:'Point '+i,collectorId:'c',state:'enabled',runtime:{available:true,runtimeState:'running'},
    latest:{timestamp:10000,parsedData:0},monitoring:{cadence:{count:1,expectedMillis:1000}},
  })))
  const more=vue.ref(false),ranges=[]
  const other=vue.ref([])
  const issues=vue.computed(()=>[...points.value,...other.value].filter(pointNeedsAttention))
  const collectors=[{id:'c',name:'Modbus/TCP'},{id:'d',name:'Modbus/TCP'}]
  let requests=0
  const page=mount({setup:()=>()=>vue.h(Overview,{
    points:points.value,total:40,attentionCount:issues.value.length,issues:issues.value,collectors,pointTrial:{singles:new Map()},favorites:new Set(),concurrencyHistory:[0],rateStats:{},
    pendingWrite:'',loading:false,loadingMore:more.value,pageError:false,
    onRange:(start,end)=>ranges.push([start,end]),onMore:()=>requests++,
  })},{VirtualScroll:Scroll,'a-spin':passthrough,'a-segmented':passthrough})
  try {
    await settle()
    assert.equal(page.container.querySelector('.total strong').textContent,'40')
    const incidents=()=>[...page.container.querySelectorAll('.incident')]
    const counts=()=>[...page.container.querySelectorAll('.counts b')].map(node=>node.textContent)
    assert.equal(page.container.querySelector('.issues'),null)
    points.value[0].runtime.currentFailure={stage:'read'}
    other.value=[{...points.value[0],id:'111',name:'111',collectorId:'d',runtime:{...points.value[0].runtime}}]
    await settle()
    assert.deepEqual(counts(),['38','2'])
    assert.equal(page.container.querySelector('.issue-head h3').textContent,'需要关注')
    assert.equal(page.container.querySelector('.issues .badge').textContent,'2')
    assert.deepEqual(incidents().map(row=>row.querySelector('.identity b').textContent),['Point 0','111'])
    assert.equal(incidents()[0].querySelector('.warning').textContent,'采集异常')
    mouse(incidents()[1],'click')
    assert.deepEqual(jumps.pop(),['data-collect',{scopeType:'collector',scopeId:'d',pointId:'111'}])
    mouse(page.container.querySelector('.issue-head [type="link"]'),'click')
    assert.deepEqual(jumps.pop(),['data-collect',{pointFilter:'attention'}])
    other.value=[]
    delete points.value[0].runtime.currentFailure
    points.value[0].runtime.protectionState='open'
    await settle()
    assert.equal(incidents()[0].querySelector('.warning').textContent,'已熔断')
    delete points.value[0].runtime.protectionState
    points.value[0].monitoring.cadence.count=0
    await settle()
    assert.equal(incidents()[0].querySelector('.warning').textContent,'暂无定时读取记录')
    points.value[0].monitoring.cadence.count=1
    await settle()
    assert.equal(page.container.querySelector('.issues'),null)
    assert.deepEqual(counts(),['40','0'])
    other.value=[{id:'off',name:'Off',collectorId:'d',state:'disabled'}]
    await settle()
    assert.equal(page.container.querySelector('.issues .badge').textContent,'1')
    assert.equal(page.container.querySelector('.point-card.stale'),null)
    assert.ok(ranges.length && ranges[0][1]<30)
    points.value[0].monitoring.cadence={count:3,expectedMillis:1000,ageNanos:3e9}
    await settle()
    assert.equal(page.container.querySelectorAll('.point-card.stale').length,1)
    assert.equal(incidents().length,2,'延迟点位与目录停用并存')
    assert.equal(incidents()[0].querySelector('.identity b').textContent,'Point 0')
    const viewport=page.container.querySelector('.point-scroll')
    Object.defineProperties(viewport,{clientHeight:{value:388},scrollHeight:{value:1940}})
    viewport.scrollTop=400
    viewport.dispatchEvent(new dom.window.Event('scroll'))
    assert.equal(requests,0)
    viewport.scrollTop=1500
    viewport.dispatchEvent(new dom.window.Event('scroll'))
    assert.equal(requests,1)
    more.value=true
    await settle()
    viewport.dispatchEvent(new dom.window.Event('scroll'))
    assert.equal(requests,1)
  } finally {page.close()}
})

test('workspace lists use the platform condition filter and keep raw values for local matching',async()=>{
  let filter
  const ConditionFilter={props:['modelValue','fields','disabled','placeholder'],emits:['update:modelValue','change'],setup(props,{emit}){
    filter={props,emit}
    return ()=>vue.h('div')
  }}
  const Search=loader({'@jetlinks-web-core/components/ConditionFilter':{__esModule:true,default:ConditionFilter}})('views/data-collect/components/workspace/WorkspaceSearch.vue').default
  const points=vue.ref(true),query=vue.ref([]),searches=[]
  const page=mount({setup:()=>()=>vue.h(Search,{value:query.value,points:points.value,label:'Search','onUpdate:value':value=>query.value=value,onSearch:()=>searches.push(query.value)})})
  try {
    assert.deepEqual(filter.props.fields.map(field=>field.dataIndex),['name','pointKey','address'])
    const terms=[{column:'name',termType:'like',value:'10%'}]
    filter.emit('update:modelValue',terms)
    filter.emit('change',{terms:[{...terms[0],value:'%10\\%%'}]})
    await settle()
    assert.deepEqual(searches,[terms])
    assert.deepEqual(filter.props.modelValue,terms)
    filter.emit('update:modelValue',[]);points.value=false;await settle()
    assert.deepEqual(query.value,[])
    assert.deepEqual(filter.props.fields.map(field=>field.dataIndex),['name','id'])
  } finally {page.close()}
})

test('selection replaces the actual list toolbar and exits with its query and ordering preserved',async()=>{
  const {descriptor}=parse(readFileSync(resolve(moduleRoot,'views/data-collect/index.vue'),'utf8'))
  function find(node){if(node.type===1 && node.props.some(prop=>prop.type===6 && prop.name==='class' && prop.value?.content==='cw-toolbar' && node.props.some(attr=>attr.name==='if' && attr.exp?.content==='!batchEditor.open.value')))return node;for(const child of node.children || []){const found=find(child);if(found)return found}}
  const source=find(descriptor.template.ast)?.loc.source;assert.ok(source)
  const compiled=compileTemplate({source,filename:'WorkspaceToolbarHarness.vue',id:'workspace-toolbar'});assert.deepEqual(compiled.errors,[])
  const module={exports:{}}
  new Function('require','module','exports',transformSync(compiled.code,{format:'cjs'}).code)(name=>name==='vue'?vue:require(name),module,module.exports)
  const selection=vue.reactive({selecting:false,keys:[],total:1,busy:false,blocked:false,feedback:'',failed:false}),runs=[]
  const pointSearch=vue.ref([{column:'name',termType:'like',value:'pressure'}]),pointState=vue.ref('attention'),pointSort=vue.ref('name')
  const Action={props:['disabled'],setup:props=>{const slots=vue.useSlots();return ()=>vue.h('button',{disabled:props.disabled},slots.default?.())}}
  const Search={props:['value'],setup:props=>()=>vue.h('input',{'data-query':true,value:props.value[0]?.value})}
  const Control={props:['value','label'],setup:props=>()=>vue.h('button',{'data-list-control':true},`${props.label}: ${props.value}`)}
  const Batch=loader()('views/data-collect/components/workspace/PointBatchToolbar.vue').default
  const page=mount({setup:()=>({pointScope:true,collector:{id:'c'},batchEditor:{open:vue.ref(false)},selection,pointSearch,pointState,pointSort,batchBusy:false,data:{filterPoints(){},filterCollectors(){},loadStateCounts(){}},stateOptions:[],sortOptions:[],indexTime:0,paused:false,inline:true,startBatch:()=>{selection.selecting=true},batch:{all:()=>{selection.keys=selection.keys.length?[]:['a']},clear:()=>{selection.selecting=false;selection.keys=[]},run:action=>runs.push(action)}}),render:module.exports.render},{WorkspaceSearch:Search,WorkspaceListControl:Control,PointBatchToolbar:Batch,'a-button':Action,'j-permission-button':Action})
  try {
    assert.ok(page.container.querySelector('.cw-toolbar-query'));assert.ok(page.container.querySelector('.cw-toolbar-view'))
    mouse([...page.container.querySelectorAll('button')].find(button=>button.textContent==='多选'),'click');await settle()
    assert.equal(page.container.querySelector('.cw-toolbar-query'),null);assert.equal(page.container.querySelector('.cw-toolbar-view'),null)
    assert.equal(page.container.querySelectorAll('.cw-toolbar>.cw-batch-toolbar').length,1)
    const enable=[...page.container.querySelectorAll('button')].find(button=>button.textContent==='启用');assert.equal(enable.disabled,true)
    selection.keys=['a'];await settle();mouse(enable,'click');await settle();assert.deepEqual(runs,['enable'])
    mouse([...page.container.querySelectorAll('button')].find(button=>button.textContent==='退出多选'),'click');await settle()
    assert.ok(page.container.querySelector('.cw-toolbar-query'));assert.ok(page.container.querySelector('.cw-toolbar-view'))
    assert.equal(page.container.querySelector('[data-query]').value,'pressure');assert.equal(pointState.value,'attention');assert.equal(pointSort.value,'name')
  } finally {page.close()}
})

test('batch heading moves into the workspace toolbar with one exit action and retains its scope',async()=>{
  const {descriptor}=parse(readFileSync(resolve(moduleRoot,'views/data-collect/components/workspace/PointBatchEditor.vue'),'utf8'))
  function find(node){if(node.type===1 && node.tag==='Teleport')return node;for(const child of node.children || []){const found=find(child);if(found)return found}}
  const source=find(descriptor.template.ast)?.loc.source;assert.ok(source)
  const compiled=compileTemplate({source,filename:'BatchHeadingHarness.vue',id:'batch-heading'});assert.deepEqual(compiled.errors,[])
  const module={exports:{}}
  new Function('require','module','exports',transformSync(compiled.code,{format:'cjs'}).code)(name=>name==='vue'?vue:require(name),module,module.exports)
  const target=document.createElement('div');document.body.append(target);let exits=0
  const Action={props:['disabled'],setup:(props,{slots})=>()=>vue.h('button',{disabled:props.disabled},slots.default?.())}
  const page=mount({setup:()=>({headingTarget:target,state:{scopeLabel:vue.ref('编辑筛选结果 · 17'),saving:vue.ref(false)},exitHint:'Retain drafts',controls:{close:()=>exits++}}),render:module.exports.render},{'a-button':Action})
  try {
    await settle();assert.equal(page.container.querySelector('.cw-batch-head'),null)
    assert.equal(target.querySelectorAll('.cw-batch-head').length,1)
    assert.ok(target.textContent.includes('点位批量编辑'));assert.ok(target.textContent.includes('编辑筛选结果 · 17'))
    mouse(target.querySelector('button'),'click');await settle();assert.equal(exits,1)
  } finally {page.close();target.remove()}
})

test('history saving exposes real checkboxes and updates only the selected policies',async()=>{
  const Storage=loader()('views/data-collect/components/workspace/PointHistoryStorage.vue').default
  const Checkbox=require('ant-design-vue/lib/checkbox').default
  const original=['storageOutlier'],value=vue.ref(original),updates=[]
  const options=['storageData','storageOutlier','storageDeadband'].map((key,index)=>({value:key,label:t(`collectorProcessing.storage${index}`),description:key,icon:'DatabaseOutlined'}))
  const page=mount({setup:()=>()=>vue.h(Storage,{value:value.value,options,'onUpdate:value':next=>{updates.push(next);value.value=next}})},{'a-checkbox':Checkbox})
  try {
    assert.equal(page.container.querySelector('h2').textContent,'历史保存')
    let inputs=page.container.querySelectorAll('input[type="checkbox"]')
    assert.equal(inputs.length,3);assert.deepEqual([...inputs].map(input=>input.checked),[false,true,false])
    inputs[0].click();await settle();assert.deepEqual(value.value,['storageOutlier','storageData'])
    inputs[1].click();await settle();assert.deepEqual(value.value,['storageData'])
    inputs[0].click();await settle();assert.deepEqual(value.value,[])
    assert.deepEqual(original,['storageOutlier'],'a child control never mutates the supplied policy array')
    assert.equal(updates.length,3);assert.equal([...inputs].some(input=>input.checked),false)
  } finally {page.close()}
})

function runtimeFixture() {
  const stub={__esModule:true,default:passthrough}
  const load=loader({
    vue:{...vue,defineAsyncComponent:()=>({render:()=>vue.h('aside',{'data-runtime-details':true})})},
    './WorkspaceIcon.vue':stub,'./RuntimePointSummary.vue':stub,'./RuntimeDataFlow.vue':stub,'./RuntimeFailureNotice.vue':stub,
    '../../hook/useRuntimeMetricMetadata':{useRuntimeMetricMetadata:()=>({loading:vue.ref(false),error:vue.ref(''),nodeDefinitions:vue.ref({}),definitions:vue.ref([])})},
  })
  const {workspaceObjectStateKey}=load('views/data-collect/hook/useObjectState.ts')
  const {workspaceObjectRuntime}=load('utils/workspaceObjectStatus.ts')
  const stateFor=(_,object)=>({
    configuration:t('collectorWorkspace.'+object.state),state:object.state,runtime:workspaceObjectRuntime(object),
    parentChannel:object.channelId==='parent' ? {id:'parent',name:'Parent'} : undefined,
  })
  function provideStatus(){vue.provide(workspaceObjectStateKey,stateFor)}
  return {load,stateFor,provideStatus}
}

test('navigation keeps attention beside quiet key metrics, including zero, totals and channel traffic',async()=>{
  const {load,provideStatus}=runtimeFixture()
  const Metrics=load('views/data-collect/components/workspace/RuntimeCardMetrics.vue').default
  const object=vue.ref({id:'c',state:'enabled',name:'Collector',runtime:{available:true,state:'running',runtimeState:'running'},monitoring:{collectionRate:12.5,outputRate:0,pointSummary:{states:{collectionError:42}}}}),kind=vue.ref('collector')
  const Icon={props:['type'],setup:props=>()=>vue.h('span',{'data-icon':props.type})}
  let selections=0,changes=0
  const editable=vue.ref(true),action={label:'Disable',confirm:{onConfirm:()=>changes++}}
  const Permission={props:['popConfirm'],setup:props=>()=>vue.h('button',{onClick:props.popConfirm.onConfirm})}
  const page=mount({setup(){
    provideStatus()
    return ()=>vue.h('div',{onClick:()=>selections++},[vue.h(Metrics,{object:object.value,kind:kind.value,variant:'navigation',stateAction:editable.value ? action : undefined})])
  }},{'a-popover':passthrough,AIcon:Icon,'j-permission-button':Permission})
  try {
    await new Promise(requestAnimationFrame)
    const status=page.container.querySelector('.cw-nav-status')
    const action=status.querySelector('.cw-nav-state-group button')
    mouse(action,'click');assert.equal(changes,1);assert.equal(selections,0)
    mouse(status,'click');assert.equal(selections,1)
    const rates=status.querySelector('button.cw-nav-rates')
    assert.equal(rates.querySelectorAll('.cw-nav-metric').length,2)
    mouse(rates.querySelectorAll('b')[1],'click');await settle()
    assert.equal(selections,1);assert.equal(changes,1)
    assert.ok(page.container.querySelector('[data-runtime-details]'))
    editable.value=false;await settle()
    assert.equal(status.querySelector('.cw-nav-state-group button'),null)
    assert.equal(status.querySelector('.cw-nav-rates'),rates)
    assert.equal(status.tabIndex,0)
    mouse(status.querySelector('.cw-nav-state-group'),'click');assert.equal(selections,1)
    assert.equal(page.container.querySelectorAll('.cw-nav-status').length,1)
    assert.equal(status.querySelector('.cw-dot'),null)
    const values=()=>[...page.container.querySelectorAll('.cw-nav-metric b')].map(node=>node.textContent)
    assert.equal(status.querySelector('[data-icon="CheckCircleOutlined"]'),null)
    assert.equal(status.querySelectorAll('[data-icon="CloseCircleOutlined"]').length,1)
    assert.equal(status.querySelector('.cw-nav-attention').textContent,'42')
    assert.equal(status.querySelector('.cw-nav-attention').getAttribute('aria-label'),t('collectorMonitoring.attention.errors'))
    assert.deepEqual(values(),['12.5','0'],'an error keeps collection and output visible, including real zero')
    assert.equal(status.querySelectorAll('.cw-nav-metric [data-icon="PlayCircleOutlined"]').length,1)
    assert.equal(status.querySelectorAll('.cw-nav-metric [data-icon="ExportOutlined"]').length,1)
    assert.ok(status.getAttribute('aria-label').includes(`${t('collectorMonitoring.path.executions')} 12.5/s`))
    assert.ok(status.getAttribute('aria-label').includes(`${t('collectorMonitoring.output')} 0/s`))
    object.value.monitoring.pointSummary.states={retrying:2};await settle()
    assert.equal(status.querySelector('.cw-dot'),null);assert.equal(status.querySelectorAll('[data-icon="ClockCircleOutlined"]').length,1)
    assert.deepEqual(values(),['12.5','0'],'protection states do not hide real metrics')
    object.value.monitoring.pointSummary.states={running:2};await settle()
    assert.equal(status.querySelector('.cw-dot'),null)
    assert.ok(status.querySelector('.cw-nav-state [data-icon="CheckCircleOutlined"]'))
    assert.equal(status.querySelector('.cw-nav-state').getAttribute('aria-label'),t('collectorRuntime.states.running'))
    assert.equal(status.querySelector('.cw-nav-state').textContent,'','healthy collectors use the shared status icon alongside metrics')
    assert.deepEqual(values(),['12.5','0'])
    object.value.monitoring={collectionTotal:120,outputTotal:0,pointSummary:{states:{collectionError:2}}};await settle()
    assert.deepEqual(values(),['120','0'],'the first snapshot uses cumulative values instead of inventing a rate')
    assert.ok(status.getAttribute('aria-label').includes(`${t('collectorMonitoring.collectionTotal')} 120`))
    assert.equal(status.textContent.includes('/s'),false)
    object.value.runtime.runtimeState='collectionError';await settle()
    assert.ok(status.getAttribute('aria-label').includes(t('collectorRuntime.states.collectionError')))
    assert.equal(status.querySelectorAll('[data-icon="CloseCircleOutlined"]').length,1)
    assert.equal(status.querySelector('.cw-nav-attention').textContent,'2')
    assert.deepEqual(values(),['120','0'],'an abnormal runtime can have valid observations')
    object.value.runtime.available=false;await settle()
    assert.equal(status.querySelector('.cw-nav-rates'),null)
    assert.deepEqual(values(),[],'unavailable nodes do not show stale totals as current data')
    kind.value='channel';object.value={id:'ch',name:'Channel',runtime:{available:true,state:'running',runtimeState:'running'},monitoring:{readRate:0,writeRate:0,activeConnections:0}};await settle()
    assert.equal(status.querySelectorAll('.cw-dot').length,0)
    assert.equal(status.querySelector('.cw-nav-attention').getAttribute('aria-label'),t('collectorMonitoring.disconnected'),'traffic keeps its independent connection state')
    assert.deepEqual(values(),['0','0'])
    assert.equal(status.querySelectorAll('[data-icon="DownloadOutlined"]').length,1);assert.equal(status.querySelectorAll('[data-icon="UploadOutlined"]').length,1)
    object.value.monitoring.activeConnections=1;await settle()
    assert.ok(status.querySelector('.cw-nav-state [data-icon="CheckCircleOutlined"]'))
    assert.equal(status.querySelector('.cw-nav-state').getAttribute('aria-label'),t('collectorRuntime.states.running'),'channel traffic must not replace the accessible running state')
    assert.deepEqual(values(),['0','0'])
    object.value.monitoring={activeConnections:0,readRate:0};await settle()
    assert.equal(status.querySelectorAll('button.cw-nav-rates .cw-nav-metric').length,1)
    object.value.monitoring={activeConnections:0};await settle()
    assert.equal(status.querySelector('.cw-nav-rates'),null)
    assert.equal(status.querySelector('.cw-dot'),null);assert.equal(status.querySelectorAll('[data-icon="DisconnectOutlined"]').length,1)
    assert.deepEqual(values(),[])
    object.value.state='disabled';object.value.runtime.available=false;await settle()
    assert.ok(status.querySelector('[data-icon="PauseCircleOutlined"]'))
    assert.ok(status.getAttribute('aria-label').includes(t('collectorWorkspace.disabled')),'the icon and monitoring entry agree for inactive objects without a live instance')
  } finally {page.close()}
})

test('channel navigation lists channels once, counts all linked collectors and keeps mode queries separate',async()=>{
  const Icon={__esModule:true,default:{render:()=>vue.h('span')}},Metrics={__esModule:true,default:{props:['kind','stateAction'],setup:props=>()=>vue.h('span',{'data-runtime-kind':props.kind,'data-action':props.stateAction?.title})}}
  let column='name'
  const Filter={props:['modelValue','placeholder'],emits:['update:modelValue'],setup(props,{emit}){
    return ()=>vue.h('input',{placeholder:props.placeholder,value:props.modelValue[0]?.value || '',onInput:event=>emit('update:modelValue',[{column,termType:'like',value:event.target.value}])})
  }}
  const Navigation=loader({'@jetlinks-web-core/components/ConditionFilter':{__esModule:true,default:Filter},'@vueuse/core':{useElementSize:()=>({height:vue.ref(32)})},'./WorkspaceIcon.vue':Icon,'./RuntimeCardMetrics.vue':Metrics,'./WorkspaceSkeleton.vue':Icon})('views/data-collect/components/workspace/ObjectNavigation.vue').default
  const Input=require('ant-design-vue/lib/input').default
  const Segmented={props:['options'],emits:['update:value'],setup(props,{emit}){return ()=>vue.h('div',props.options.map(option=>vue.h('button',{'data-mode':option.value,onClick:()=>emit('update:value',option.value)},option.payload.title)))}}
  const collectors=[{id:'c1',name:'Pump A',channelId:'a',pointNumber:2},{id:'c2',name:'Pump B',channelId:'a',pointNumber:3},{id:'c3',name:'Other',channelId:'missing',pointNumber:1}],channels=[{id:'a',name:'Line A'},{id:'b',name:'Line B'}]
  const selected=vue.ref('c1'),selectedChannel=vue.ref(),events=[]
  const editable=vue.ref(true)
  const stateActionFor=(kind,id)=>editable.value ? {title:'禁用 '+id,confirm:{}} : undefined
  const page=mount({setup:()=>()=>vue.h(Navigation,{collectors,channels,stateActionFor,selected:selected.value,selectedChannel:selectedChannel.value,drawer:true,onSelectChannel:channel=>events.push(channel.id)})},{'a-input':Input,'a-segmented':Segmented})
  const names=()=>[...page.container.querySelectorAll('.cw-nav-name')].map(node=>node.textContent)
  function search(value,field='name'){column=field;const input=page.container.querySelector('.cw-navigation-search input');input.value=value;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}))}
  try {
    assert.deepEqual(names(),['Pump A','Pump B','Other'])
    search('c2');await settle();assert.deepEqual(names(),[])
    search('c2','id');await settle();assert.deepEqual(names(),['Pump B'])
    search('Pump A');await settle();assert.deepEqual(names(),['Pump A'])
    mouse(page.container.querySelector('[data-mode="channel"]'),'click');await settle()
    assert.deepEqual(names(),['Line A','Line B']);assert.equal(page.container.querySelector('.cw-navigation-search input').placeholder,'搜索通道')
    assert.deepEqual([...page.container.querySelectorAll('.cw-nav-point-count')].map(node=>node.textContent),['2','0'])
    assert.equal(page.container.querySelector('.cw-nav-group-heading'),null)
    assert.equal(page.container.querySelector('.cw-nav-child.selected .cw-nav-name').textContent,'Line A')
    assert.ok([...page.container.querySelectorAll('[data-runtime-kind]')].every(node=>node.dataset.runtimeKind==='channel'))
    const row=page.container.querySelectorAll('.cw-nav-child')[1]
    assert.equal(row.querySelector('[data-runtime-kind]').dataset.runtimeKind,'channel')
    assert.equal(row.querySelector('[data-runtime-kind]').dataset.action,'禁用 b')
    editable.value=false;await settle()
    assert.equal(row.querySelector('[data-runtime-kind]').dataset.action,undefined)
    mouse(page.container.querySelectorAll('.cw-nav-select')[1],'click');await settle();assert.deepEqual(events,['b'])
    assert.equal(page.container.querySelector('.cw-nav-child.selected .cw-nav-name').textContent,'Line A','the route owner must accept navigation before selection changes')
    selected.value=undefined;selectedChannel.value='b';await settle()
    assert.equal(page.container.querySelector('.cw-nav-child.selected .cw-nav-name').textContent,'Line B')
    search('Line B');await settle();assert.deepEqual(names(),['Line B'])
    mouse(page.container.querySelector('[data-mode="collector"]'),'click');await settle()
    assert.equal(page.container.querySelector('.cw-navigation-search input').value,'Pump A');assert.deepEqual(names(),['Pump A'])
    mouse(page.container.querySelector('[data-mode="channel"]'),'click');await settle()
    assert.equal(page.container.querySelector('.cw-navigation-search input').value,'Line B');assert.deepEqual(names(),['Line B'])
  } finally {page.close()}
})

test('icon point status retains accessible meaning for unavailable, disabled and error states',async()=>{
  const Status=loader()('views/data-collect/components/workspace/WorkspaceStatus.vue').default
  const object=vue.ref({id:'point',state:'enabled',runtime:{available:false}})
  const page=mount({setup:()=>()=>vue.h(Status,{object:object.value,iconOnly:true})})
  try {
    const badge=()=>page.container.querySelector('.cw-badge')
    assert.equal(badge().textContent,'');assert.equal(badge().getAttribute('aria-label'),t('collectorWorkspace.unavailable'))
    assert.equal(badge().getAttribute('title'),t('collectorWorkspace.unavailable'))
    object.value={id:'point',state:'disabled'};await settle()
    assert.equal(badge().textContent,'');assert.equal(badge().getAttribute('aria-label'),t('collectorWorkspace.disabled'))
    object.value={id:'point',state:'enabled',runtime:{available:true,currentFailure:{code:1,reason:'test'}}};await settle()
    assert.equal(badge().textContent,'');assert.equal(badge().getAttribute('aria-label'),t('collectorRuntime.states.collectionError'))
    assert.match(badge().getAttribute('title'),/test/)
  } finally {page.close()}
})

test('point status keeps its accessible state while removing the redundant chart icon',async()=>{
  const load=loader({'../../hook/useRuntimeMetricMetadata':{useRuntimeMetricMetadata:()=>({loading:vue.ref(false),error:vue.ref(''),nodeDefinitions:vue.ref({})})}})
  const Metrics=load('views/data-collect/components/workspace/RuntimeCardMetrics.vue').default
  const Popover={setup:(_, {slots})=>()=>slots.default?.()}
  const Icon={props:['type'],setup:props=>()=>vue.h('span',{'data-icon':props.type})}
  const object={id:'point',name:'Point',state:'enabled',runtime:{available:true,currentFailure:{code:1,reason:'failed'}}}
  const page=mount({setup:()=>()=>vue.h(Metrics,{object,kind:'point',variant:'status'})},{'a-popover':Popover,AIcon:Icon})
  try {
    const button=page.container.querySelector('.cw-runtime-status')
    assert.match(button.getAttribute('aria-label'),/运行情况.*采集异常/)
    assert.equal(button.querySelectorAll('[data-icon]').length,1)
    assert.equal(button.querySelector('[data-icon="LineChartOutlined"]'),null)
  } finally {page.close()}
})

test('collector cards isolate settings, runtime, enablement and point navigation',async()=>{
  const {load,provideStatus,stateFor}=runtimeFixture()
  const Overview=load('views/data-collect/components/workspace/CollectorOverview.vue').default
  const Icon={props:['type'],setup:props=>()=>vue.h('span',{'data-icon':props.type})}
  const Permission={props:['popConfirm','popConfirmBefore'],setup:(props,{slots})=>()=>vue.h('button',{
    onClick:props.popConfirm ? ()=>{props.popConfirmBefore();props.popConfirm.onConfirm()} : undefined,
  },slots.default?.())}
  const object=vue.ref({id:'collector',state:'enabled',channelId:'parent',name:'Collector',provider:'test',pointNumber:0,runtime:{available:true,runtimeState:'collectionError'},monitoring:{pointSummary:{states:{collectionError:3}}}})
  const selected=[],edited=[],changes=[],editable=vue.ref(true)
  const stateActionFor=(kind,id)=>editable.value ? {title:'禁用采集器',before(){},confirm:{onConfirm:()=>changes.push([kind,id])}} : undefined
  const page=mount({setup(){
    provideStatus()
    return ()=>vue.h(Overview,{collectors:[object.value],providers:[],stateActionFor,stateFor,canUpdate:editable.value,
      onSelect:value=>selected.push(value.id),onEdit:(value,anchor,trigger)=>edited.push([value.id,anchor,trigger])})
  }},{AIcon:Icon,'a-popover':passthrough,'j-permission-button':Permission},
  (key,params)=>key === 'collectorWorkspace.pointCount' ? t(key).replace('{count}',String(params.count)) : t(key))
  try {
    await new Promise(requestAnimationFrame)
    const card=page.container.querySelector('.cw-collector-card')
    const status=card.querySelector('button.cw-runtime-status')
    assert.equal(card.querySelectorAll('.cw-runtime-status').length,1)
    assert.equal(status.querySelectorAll('[data-icon="CloseCircleOutlined"]').length,1)
    assert.ok(status.getAttribute('aria-label').includes(t('collectorMonitoring.attention.errors')))
    assert.equal(status.querySelector('[data-icon="LineChartOutlined"]'),null)
    assert.equal(card.querySelector('.cw-card-channel').title,'Parent')
    const count=card.querySelector('.cw-collector-point-count')
    assert.equal(count.textContent.trim(),t('collectorWorkspace.pointCount').replace('{count}','0'))
    assert.equal(count.tabIndex,-1)
    assert.equal(card.querySelector('.cw-collector-points').textContent.trim(),t('collectorWorkspace.viewPoints'))
    mouse(count,'click');mouse(card,'click');mouse(card.querySelector('footer'),'click');mouse(card.querySelector('.cw-collector-summary'),'click')
    const name=card.querySelector('.cw-collector-name')
    mouse(name,'click');assert.deepEqual(edited,[['collector',card,name]])
    mouse(card.querySelector('.cw-state-button'),'click')
    assert.deepEqual(changes,[['collector','collector']])
    mouse(status,'click');await settle()
    assert.ok(card.querySelector('[data-runtime-details]'))
    assert.equal(status.getAttribute('aria-expanded'),'true')
    assert.deepEqual(selected,[])
    assert.equal(edited.length,1)
    assert.equal(changes.length,1)
    mouse(card.querySelector('.cw-collector-points'),'click')
    assert.deepEqual(selected,['collector'])
    editable.value=false
    object.value.pointNumber=undefined
    object.value.runtime.runtimeState='running';object.value.monitoring.pointSummary.states={running:3};await settle()
    assert.equal(count.textContent.trim(),'—')
    mouse(card.querySelector('.cw-collector-points'),'click')
    assert.deepEqual(selected,['collector','collector'])
    assert.equal(card.querySelector('.cw-state-button'),null)
    assert.equal(card.querySelector('.cw-collector-name'),null)
    assert.ok(status.querySelector('[data-icon="CheckCircleOutlined"]'))
    assert.ok(status.getAttribute('aria-label').includes(t('collectorRuntime.states.running')))
  } finally {page.close()}
})

test('point lookup waits for the actual Ant modal close callback before moving focus',async()=>{
  const Lookup=loader()('views/data-collect/components/workspace/WorkspacePointLookup.vue').default
  let completed=0
  const state={open:vue.ref(true),keyword:vue.ref(''),loading:vue.ref(false),locating:vue.ref(false),error:vue.ref(''),total:vue.ref(0),results:vue.ref([]),collectorNames:vue.ref(new Map()),destination:vue.ref('target'),search(){},choose(){},finishLocate(){completed++}}
  const NoMotionModal={inheritAttrs:false,setup:(_,{attrs,slots})=>()=>vue.h(Modal,{...attrs,transitionName:'',maskTransitionName:''},slots)}
  const page=mount({setup:()=>()=>vue.h(Lookup,{state})},{'a-modal':NoMotionModal,'a-input-search':passthrough,'a-spin':passthrough})
  try {
    await settle();assert.equal(completed,0)
    state.open.value=false;await settle();await new Promise(resolve=>setTimeout(resolve,50));await settle()
    assert.equal(completed,1)
  } finally {page.close()}
})

test('the real AntSwitch survives mouseup blur until click, then commits both true and false on exit',async()=>{
  const CellEditor=loader()('views/data-collect/components/workspace/PointBatchCellEditor.vue').default
  for(const initial of [true,false]) {
    const active=vue.ref(true),buffer=vue.ref(initial);let commits=0,saved=initial
    const column={dataIndex:'flag',form:{name:['configuration','flag']},template:{components:vue.markRaw(Switch),check:true}}
    const page=mount({setup:()=>()=>vue.h('div',[active.value?vue.h(CellEditor,{column,value:buffer.value,record:{configuration:{flag:initial}},'onUpdate:value':value=>{buffer.value=value},onCommit:()=>{saved=buffer.value;commits++;active.value=false}}):null,vue.h('button',{'data-outside':true},'outside')])})
    try {
      const control=page.container.querySelector('[role="switch"]')
      assert.equal(control.getAttribute('aria-checked'),String(initial))
      mouse(control,'pointerdown');mouse(control,'mousedown');control.focus();mouse(control,'mouseup')
      await settle()
      assert.equal(active.value,true);assert.equal(commits,0);assert.equal(document.activeElement,document.body)
      mouse(control,'click');await settle()
      assert.equal(buffer.value,!initial);assert.equal(control.getAttribute('aria-checked'),String(!initial));assert.equal(commits,0)
      const popup=document.createElement('div');popup.className='ant-select-dropdown';popup.innerHTML='<input />';document.body.append(popup)
      try{mouse(popup.firstChild,'pointerdown');popup.firstChild.focus();mouse(popup.firstChild,'click');await settle();assert.equal(commits,0)}finally{popup.remove()}
      const outside=page.container.querySelector('[data-outside]');mouse(outside,'pointerdown');mouse(outside,'mousedown');outside.focus();mouse(outside,'mouseup');mouse(outside,'click');await settle()
      assert.equal(saved,!initial);assert.equal(commits,1);assert.equal(active.value,false)
    }finally{page.close()}
  }
})

test('grid summaries distinguish default, missing and inapplicable settings while preserving invalid input and its error',async()=>{
  const point={id:'p',name:'Temperature',pointKey:'temperature',configuration:{},managedConfiguration:{codec:'int16'},accessModes:['subscribe'],interval:1000}
  const row={key:'p',point,address:'',baseline:structuredClone(point)},rows=vue.ref([row])
  const grid={window:rows,top:vue.ref(0),bottom:vue.ref(0),start:vue.ref(0),selected:vue.ref(new Set()),allVisible:vue.ref(false),someVisible:vue.ref(false),active:vue.ref(),editable:()=>true,decoding:{codecs:vue.ref([]),error:vue.ref(''),loading:vue.ref(false),capabilities:vue.ref({})},scroll(){},paste(){},keyboard(){}}
  const stub={__esModule:true,default:passthrough}
  const load=loader({'../../hook/usePointBatchGrid':{usePointBatchGrid:()=>grid},'../../hook/useByteLayouts':{useByteLayouts:()=>({options:vue.ref([]),loading:vue.ref(false)})},'../../../../components/ConfigSelect.vue':stub,'./PointBatchColumnFilter.vue':stub,'./PointBatchCellEditor.vue':stub})
  const {pointBatchGridColumns}=load('utils/pointBatchColumns.ts')
  const state={rows,visibleRows:rows,columns:vue.ref(pointBatchGridColumns(undefined,t)),adapter:vue.ref(),codecCatalog:{codecs:vue.ref([])},accessModes:vue.ref(['read']),issues:vue.ref(new Map([['p',[]]])),filters:vue.ref({}),saving:vue.ref(false),message:error=>'error: '+error}
  state.displayColumns=state.columns
  const Grid=load('views/data-collect/components/workspace/PointBatchGrid.vue').default,page=mount({setup:()=>()=>vue.h(Grid,{state})})
  try {
    const cells=[...page.container.querySelectorAll('tbody .cw-batch-cell')]
    // Vue 在文字与可选图标之间保留空格，校验实际可见的整段文案。
    const labels=cells.map(cell=>cell.textContent.trimEnd())
    assert.ok(labels.includes(words.collectorOptions.subscribe))
    assert.equal(labels.includes('subscribe'),false)
    assert.equal(page.container.querySelector('.cw-batch-default')?.textContent.trimEnd(),'默认')
    assert.equal(page.container.querySelector('.cw-batch-default')?.title,words.collectorBatch.defaultLayoutHint)
    assert.equal(point.managedConfiguration.byteLayout,undefined)
    delete rows.value[0].point.managedConfiguration.codec;await settle()
    const missing=page.container.querySelector('.cw-batch-choice')
    assert.equal(missing.textContent.trimEnd(),words.collectorBatch.chooseCodec)
    assert.equal(missing.disabled,false)
    state.adapter.value={isAutoCodec:()=>true};grid.editable=key=>!['codec','byteLayout'].includes(key);await settle()
    const native=[...page.container.querySelectorAll('.cw-batch-cell')]
    assert.ok(native.some(cell=>cell.textContent.trimEnd()===words.collectorBatch.automaticType && cell.disabled && cell.title===words.collectorBatch.typeReadOnly))
    assert.ok(native.some(cell=>cell.textContent.trimEnd()===words.collectorBatch.notApplicable && cell.disabled && cell.title===words.collectorBatch.typeReadOnly))
    rows.value[0].inputs={byteLayout:'invalid raw layout'};rows.value[0].fieldErrors={byteLayout:'invalid layout'};await settle()
    const invalid=[...page.container.querySelectorAll('.cw-batch-cell')].find(cell=>cell.textContent.trimEnd()==='invalid raw layout')
    assert.equal(invalid?.title,'error: invalid layout')
    assert.equal(point.managedConfiguration.byteLayout,undefined)
  }finally{page.close()}
})

test('real access selection translates an existing value absent from candidates without making it selectable',async()=>{
  const ConfigSelect=loader()('components/ConfigSelect.vue').default,value=vue.ref(['subscribe']),options=[{value:'read',label:'读取'}]
  const page=mount({setup:()=>()=>vue.h(ConfigSelect,{value:value.value,options,kind:'access',mode:'multiple',open:true,virtual:false,getPopupContainer:trigger=>trigger.parentElement,'onUpdate:value':next=>{value.value=next}})})
  try {
    await settle()
    const tag=page.container.querySelector('.collector-config-access-tag')
    assert.equal(tag.querySelector('.collector-config-selection').textContent,words.collectorOptions.subscribe)
    assert.deepEqual([...page.container.querySelectorAll('.ant-select-item-option-content')].map(option=>option.textContent),[words.collectorOptions.read+words.collectorOptions.readHint])
    const close=tag.querySelector('.ant-tag-close-icon');assert.ok(close)
    mouse(close,'click');await settle();assert.deepEqual(value.value,[])
    assert.equal(page.container.querySelector('.collector-config-access-tag'),null)
    assert.deepEqual(options,[{value:'read',label:'读取'}])
    assert.equal(page.container.querySelectorAll('.ant-select-item-option-content').length,1)
  }finally{page.close()}
})

test('real select preserves remapped numeric zero, false labels and custom values without changing candidate records',async()=>{
  const ConfigSelect=loader()('components/ConfigSelect.vue').default,value=vue.ref(0)
  const options=[{id:0,name:false,disabled:false},{id:'custom-value',name:'Custom',disabled:false}],before=structuredClone(options)
  const page=mount({setup:()=>()=>vue.h(ConfigSelect,{value:value.value,options,fieldNames:{value:'id',label:'name'},open:true,virtual:false,getPopupContainer:trigger=>trigger.parentElement,'onUpdate:value':next=>{value.value=next}})})
  try {
    await settle()
    assert.equal(page.container.querySelector('.ant-select-selection-item .collector-config-selection').textContent,'false')
    const candidates=[...page.container.querySelectorAll('.ant-select-item-option')]
    assert.deepEqual(candidates.map(option=>option.querySelector('.ant-select-item-option-content').textContent),['false','Custom'])
    mouse(candidates[1],'click');await settle();assert.equal(value.value,'custom-value')
    value.value=0;await settle()
    assert.equal(page.container.querySelector('.ant-select-selection-item .collector-config-selection').textContent,'false')
    assert.deepEqual(options,before)
  }finally{page.close()}
})

test('the actual point editor translates a saved subscription absent from candidates and retains removal',async()=>{
  const stub={__esModule:true,default:passthrough},capabilities=vue.ref({autoCodec:true,accessModes:[{value:'read'}]})
  const load=loader({
    '@jetlinks-web-core/components/IconValue':{IconValueEditor:passthrough},
    './EditorIconPicker.vue':stub,
    './RuntimeCardMetrics.vue':stub,'./PointValueDisplay.vue':stub,'./PointReadFeedback.vue':stub,
    '@jetlinks-web-core/store':{useAuthStore:()=>({hasPermission:()=>true})},
    '../../hook/usePointPlugin':{usePointPlugin:()=>({loading:vue.ref(false),metadataLoading:vue.ref(false),error:vue.ref(''),source:vue.ref(),capabilities})},
    '../../../../components/RenderComponents':stub,'./PointDecoding.vue':stub,'./ProcessingRules.vue':stub,'./WorkspaceIcon.vue':stub,
    '../../../../api/data-collect/collector':{_validateField:async()=>({success:true})},
  })
  const PointEditor=load('views/data-collect/components/workspace/PointEditor.vue').default
  const model=vue.reactive({id:'point',name:'Verify_Counter',pointKey:'counter',provider:'test',configuration:{},accessModes:['subscribe']})
  const page=mount({setup:()=>()=>vue.h(PointEditor,{model,collector:{id:'collector',name:'Collector',configuration:{}},dirty:false,saving:false})},{'a-popover':passthrough,'a-spin':passthrough,'a-input-number':passthrough,'a-textarea':TextArea,'a-alert':passthrough,'a-skeleton':passthrough,'j-permission-button':passthrough})
  try {
    await settle()
    assert.equal(model.description,undefined)
    const notes=page.container.querySelector('textarea[aria-label="备注"]')
    assert.ok(notes)
    // Ant TextArea limits characters itself to preserve composed input and emoji.
    notes.value='备'.repeat(256);notes.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await settle()
    assert.equal(model.description,'备'.repeat(255))
    notes.value='检修后核对温度探头';notes.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await settle()
    assert.equal(model.description,'检修后核对温度探头')
    notes.value='';notes.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await settle();assert.equal(model.description,'')
    const access=page.container.querySelector('.cw-point-settings .ant-select')
    assert.equal(access.querySelector('.collector-config-access-tag .collector-config-selection').textContent,words.collectorOptions.subscribe)
    mouse(access.querySelector('.ant-select-selector'),'mousedown');await settle()
    assert.deepEqual([...document.body.querySelectorAll('.collector-config-options .ant-select-item-option-content')].map(option=>option.textContent),[words.collectorOptions.read+words.collectorOptions.readHint])
    mouse(access.querySelector('.ant-tag-close-icon'),'click');await settle();assert.deepEqual(model.accessModes,[])
    assert.deepEqual(capabilities.value.accessModes,[{value:'read'}])
    model.accessModes=['subscribe'];await settle()
    assert.equal(access.querySelector('.collector-config-access-tag .collector-config-selection').textContent,words.collectorOptions.subscribe)
  }finally{page.close()}
})

test('点位编辑失焦、选择完成、确认公式时才触发保存，新增和无更新权限保留输入', async () => {
  const stub = { __esModule:true, default:passthrough }
  const point = vue.ref({
    id:'existing', name:'Meter', pointKey:'meter', provider:'test', address:'30001', configuration:{}, accessModes:['read'],
    managedConfiguration:{deadband:{enabled:true,provider:'expression',configuration:{
      expression:{version:1,root:{type:'literal',valueType:'boolean',value:true}}
    }}}
  })
  let allowed = true, formula, model, draft, pending
  const saves = []
  const shared=loader()
  const collector=vue.ref({id:'collector',configuration:{}})
  const load = loader({
    '@jetlinks-web-core/store':{useAuthStore:()=>({hasPermission:permission=>allowed && permission === 'data-collect:update'})},
    '@jetlinks-web-core/components/Expression':{
      useExpressionFunctions:()=>({functions:vue.ref([]),error:vue.ref(false)}),
      ...shared('../../jetlinks-web-core/src/components/Expression/editor.ts'),
      ...shared('../../jetlinks-web-core/src/components/Expression/arithmetic.ts'),
      MathExpressionEditor:{inheritAttrs:false,setup:(_, {slots})=>()=>slots['view-tools']({finish:()=>true})},
      MathExpressionView:passthrough, ArithmeticSteps:passthrough
    },
    './EditorIconPicker.vue':stub, './RuntimeCardMetrics.vue':stub, './PointValueDisplay.vue':stub,
    './WorkspaceIcon.vue':stub, './PointDecoding.vue':stub, '../../../../components/RenderComponents':stub,
    '../../../../api/data-collect/collector':{_validateField:async()=>({success:true})},
    '@jetlinks-web/utils':{onlyMessage(){}},
    '../../../api/data-collect/collector':{updatePoint:async(id,payload)=>{
      saves.push({id,payload})
      return {success:true,result:1}
    }},
    '../../hook/usePointPlugin':{usePointPlugin:()=>({loading:vue.ref(false),metadataLoading:vue.ref(false),error:vue.ref(''),source:vue.ref(),capabilities:vue.ref({autoCodec:true,accessModes:[{value:'read'}]})})},
    './ProcessingRules.vue':{__esModule:true,default:{setup(_, {expose}) {
      const { useProcessingRules } = load('views/data-collect/hook/useProcessingRules.ts')
      const rules=useProcessingRules(()=>model,()=>({dataType:{id:'double'}}))
      expose({prepareValidation:rules.prepareValidation,error:rules.error})
      formula=rules.formulas.deadband
      const Formula = load('views/data-collect/components/workspace/ProcessingFormula.vue').default
      return ()=>vue.h(Formula,{editor:formula,saveOnFinish:true})
    }}}
  })
  const Editor=load('views/data-collect/components/workspace/PointEditor.vue').default
  const {usePointDraft}=load('views/data-collect/hook/usePointDraft.ts')
  const page=mount({setup(){
    draft=usePointDraft(point,collector,async()=>{})
    model=draft.model.value
    return ()=>vue.h(Editor,{
      model, resolved:point.value, collector:collector.value, dirty:draft.dirty.value, saving:draft.saving.value,
      error:draft.error.value, onApply:(validate,isCurrent)=>{pending=draft.apply(validate,isCurrent)}
    })
  }},{'a-input':require('ant-design-vue/lib/input').default,'a-popover':passthrough,'a-spin':passthrough,
    'a-input-number':passthrough,'a-textarea':TextArea,'a-button':require('ant-design-vue/lib/button').default,
    'a-alert':passthrough,'a-skeleton':passthrough,'j-permission-button':passthrough})
  try {
    await settle()
    assert.equal(saves.length,0)
    assert.ok(page.container.querySelector('.cw-point-identifiers').textContent.includes('30001'))
    point.value.address='10001'
    await settle()
    assert.ok(page.container.querySelector('.cw-point-identifiers').textContent.includes('10001'))
    assert.equal(saves.length,0)
    const condition={version:1,root:{type:'binary',operator:'gt',
      left:{type:'reference',id:'currentValue',path:[]},right:{type:'literal',valueType:'int',value:2}}}
    formula.start()
    formula.update(condition)
    await settle()
    assert.equal(saves.length,0)
    mouse(page.container.querySelector('.cw-finish-formula'),'click')
    await settle()
    await pending
    assert.equal(saves.length,1)
    assert.equal(saves[0].id,'existing')
    assert.deepEqual(saves[0].payload.managedConfiguration.deadband.configuration.expression,condition)
    assert.equal(draft.dirty.value,false)
    const input=page.container.querySelector('.cw-name-field input')
    input.focus()
    input.value='Meter A'
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
    await settle()
    assert.equal(saves.length,1)
    input.blur()
    await settle()
    await pending
    assert.equal(saves[1].payload.name,'Meter A')
    mouse(page.container.querySelector('.ant-tag-close-icon'),'click')
    await settle()
    await pending
    assert.deepEqual(saves[2].payload.accessModes,[])
    formula.start()
    formula.update({version:1,root:{type:'literal',valueType:'int',value:2}})
    await settle()
    mouse(page.container.querySelector('.cw-finish-formula'),'click')
    await settle()
    assert.equal(formula.typeError.value,true)
    assert.equal(saves.length,3)
    formula.cancel()
    await settle()
    await pending
    assert.equal(draft.dirty.value,false)
    allowed=false
    model.name='denied'
    await settle()
    await pending
    assert.equal(saves.length,3)
    assert.ok(page.container.querySelector('.cw-editor-footer .ant-btn'))
    allowed=true
    model.id='_new:1'
    model.name='new'
    await settle()
    await pending
    assert.equal(saves.length,3)
  } finally {page.close()}
})

test('运行诊断仅点击展开，移出后保持，点击外部关闭',async()=>{
  const DiagnosticTrigger=loader()('views/data-collect/components/workspace/DiagnosticTrigger.vue').default
  const open=vue.ref(false),visibility=[]
  const Popover={props:['open','trigger'],emits:['openChange'],setup(props,{slots,emit}){assert.deepEqual(props.trigger,[]);return ()=>vue.h('div',{'data-popover':true,onMouseenter:()=>emit('openChange',true),onMouseleave:()=>emit('openChange',false)},[slots.default?.(),props.open?slots.content?.():null])}}
  const Icon={props:['type'],setup:props=>()=>vue.h('span',{class:'anticon','data-icon':props.type})}
  const page=mount({setup:()=>()=>vue.h(DiagnosticTrigger,{open:open.value,label:'运行诊断',onVisibility:value=>{visibility.push(value);open.value=value}},()=>vue.h('span',{'data-recording':true},'Recent execution'))},{'a-popover':Popover,AIcon:Icon})
  try {
    const button=page.container.querySelector('.cw-diagnostic-trigger'),popover=page.container.querySelector('[data-popover]')
    assert.equal(button.type,'button');assert.equal(button.title,'运行诊断');assert.equal(button.getAttribute('aria-label'),'运行诊断')
    assert.equal(button.querySelector('[data-icon]')?.dataset.icon,'FileSearchOutlined')
    mouse(popover,'mouseenter');await settle();assert.equal(open.value,false)
    mouse(popover,'mouseleave');await settle();assert.equal(open.value,false)
    mouse(button,'click');await settle();assert.equal(button.getAttribute('aria-expanded'),'true')
    mouse(popover,'mouseleave');await settle();assert.equal(open.value,true)
    mouse(page.container.querySelector('[data-recording]'),'pointerdown');await settle();assert.equal(open.value,true)
    mouse(document.body,'pointerdown');await settle();assert.equal(open.value,false)
    assert.deepEqual(visibility,[true,false])
  }finally{page.close()}
})

test('新建采集时两处名称分别编辑，选择复用通道后不重命名已有通道', async () => {
  const savedChannels=[], savedCollectors=[]
  const load=loader({
    './WorkspaceIcon.vue':{__esModule:true,default:passthrough},
    './ObjectConfiguration.vue':{__esModule:true,default:{props:['value'],setup(props,{expose}) {
      expose({model:vue.reactive({...props.value}),validate:async()=>{},dirty:false})
      return ()=>null
    }}},
    './useObjectConfiguration':{collectorPayload:model=>model},
    '../../../api/data-collect/channel':{save:async value=>{savedChannels.push(value);return {success:true,result:{id:'new'}}}},
    '../../../api/data-collect/collector':{save:async value=>{savedCollectors.push(value);return {success:true,result:{id:'collector'}}}},
  })
  const Setup=load('views/data-collect/components/workspace/CollectionSetup.vue').default
  const channels=[{id:'old',provider:'test',name:'Original'}]
  const Auto={props:['value'],emits:['search','select'],setup(props,{emit}) {
    return ()=>vue.h('input',{value:props.value,onInput:e=>emit('search',e.target.value),onChange:()=>emit('select','old')})
  }}
  const page=mount({render:()=>vue.h(Setup,{provider:{id:'test',name:'Test'},channels})},{
    'a-auto-complete':Auto,'a-input':require('ant-design-vue/lib/input').default,
    'j-permission-button':require('ant-design-vue/lib/button').default,
  })
  try {
    await settle()
    const [channel,collector]=page.container.querySelectorAll('.cw-setup-name-row input')
    assert.equal(channel.value,'Test 通道')
    assert.equal(collector.value,'Test')
    channel.value='Custom';channel.dispatchEvent(new dom.window.Event('input'))
    collector.value='Meter';collector.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
    await settle()
    assert.equal(collector.value,'Meter')
    assert.equal(channel.value,'Custom')
    channel.dispatchEvent(new dom.window.Event('change'))
    await settle()
    assert.equal(channel.value,'Original')
    mouse(page.container.querySelector('.cw-connection-actions button'),'click')
    await settle()
    assert.equal(savedChannels.length,0)
    assert.equal(savedCollectors[0].channelId,'old')
    assert.equal(savedCollectors[0].name,'Meter')
    assert.equal(channels[0].name,'Original')
  } finally {page.close()}
})

test('the actual workspace heading keeps the same plugin tools and adapter while entering and leaving batch editing',async()=>{
  const {descriptor}=parse(readFileSync(resolve(moduleRoot,'views/data-collect/index.vue'),'utf8'))
  function context(node){if(node.type===1 && node.props.some(prop=>prop.type===6 && prop.name==='class' && prop.value?.content.split(' ').includes('cw-head-actions')))return node;for(const child of node.children || []){const found=context(child);if(found)return found}}
  const source=context(descriptor.template.ast)?.loc.source;assert.ok(source)
  const compiled=compileTemplate({source,filename:'WorkspaceContextHarness.vue',id:'workspace-context'});assert.deepEqual(compiled.errors,[])
  const module={exports:{}}
  new Function('require','module','exports',transformSync(compiled.code,{format:'cjs'}).code)(name=>name==='vue'?vue:require(name),module,module.exports)
  const open=vue.ref(false),pointTools=vue.ref(),adapter=vue.markRaw({getAddress:()=>''});let mounts=0,unmounts=0
  const Tools={setup(_,{expose}){expose({batchAdapter:adapter});vue.onMounted(()=>mounts++);vue.onBeforeUnmount(()=>unmounts++);return ()=>vue.h('span',{'data-tools':true},'Tools')}}
  const Action={inheritAttrs:false,setup:(_,{attrs,slots})=>()=>vue.h('button',attrs,slots.default?.())}
  const page=mount({setup:()=>({pointScope:true,collectors:[{id:'collector'}],choosingProvider:false,collector:vue.ref({id:'collector',name:'Collector',channelName:'Channel'}),channel:vue.ref(),batchEditor:{open},pointTools,inline:true,batchBusy:false,saving:false,pointLoading:false,ordering:false,batchEntryLabel:'编辑全部 · 17',draft:{hasCurrentChanges:vue.ref(false)},data:{loadPoints(){},trial(){}},pointAction:action=>{assert.equal(action,'batch');open.value=true}}),render:module.exports.render},{WorkspacePointTools:Tools,RuntimeCardMetrics:passthrough,WorkspaceStatus:passthrough,'j-permission-button':Action})
  try {
    await settle()
    const tools=page.container.querySelector('[data-tools]'),instance=pointTools.value
    assert.equal(mounts,1);assert.equal(instance.batchAdapter,adapter)
    mouse([...page.container.querySelectorAll('button')].find(button=>button.textContent==='编辑全部 · 17'),'click');await settle()
    assert.equal(open.value,true);assert.equal(page.container.querySelector('.cw-head-actions').style.display,'none')
    assert.equal(pointTools.value,instance);assert.equal(pointTools.value.batchAdapter,adapter);assert.equal(page.container.querySelector('[data-tools]'),tools)
    open.value=false;await settle()
    assert.notEqual(page.container.querySelector('.cw-head-actions').style.display,'none')
    assert.equal(pointTools.value,instance);assert.equal(pointTools.value.batchAdapter,adapter);assert.equal(mounts,1);assert.equal(unmounts,0)
  }finally{page.close()}
})

test('hover displays the trend before clicking, and expanding preserves the active history session',async()=>{
  const opened=vue.ref(false),preview=vue.ref(false),point=vue.shallowRef(),shown=[]
  let owner
  const history={open:opened,preview,point,show(value,trigger,asPreview){shown.push({value,asPreview});owner=trigger;point.value=value;opened.value=true;preview.value=asPreview},hidePreview(trigger){if(preview.value && owner===trigger)opened.value=false},expand(){preview.value=false}}
  const load=loader({'./PointHistoryPreview.vue':{__esModule:true,default:{render:()=>vue.h('div',{'data-inline-trend':true},'trend')}},'../../../api/data-collect/workspace':{observePointValues:()=>({subscribe:()=>({unsubscribe(){}})})}})
  const Value=load('views/data-collect/components/workspace/PointValueDisplay.vue').default
  const {POINT_HISTORY}=load('views/data-collect/hook/context.ts')
  const Popover=require('ant-design-vue/lib/popover').default
  const page=mount({setup(){vue.provide(POINT_HISTORY,history);return ()=>vue.h(Value,{point:{id:'p',name:'Temperature',latest:{parsedData:12.5}},emptyText:'empty'})}},{'a-popover':Popover,'a-radio-group':passthrough,'a-radio-button':passthrough})
  try {
    mouse(page.container.querySelector('.cw-value-anchor'),'mouseenter')
    const deadline=Date.now()+2000
    while(!document.querySelector('[data-inline-trend]') && Date.now()<deadline){await new Promise(resolve=>setTimeout(resolve,20));await settle()}
    assert.equal(shown.length,1);assert.equal(shown[0].asPreview,true)
    assert.ok(document.querySelector('[data-inline-trend]'),'trend is already visible without a click')
    const expand=[...document.querySelectorAll('span')].find(node=>node.textContent==='展开历史与明细')
    assert.ok(expand);mouse(expand,'click');await settle()
    assert.equal(preview.value,false);assert.equal(opened.value,true)
    assert.equal(shown.length,1,'expansion does not create a second viewing session')
    assert.equal(document.querySelector('.cw-value-inspector'),null)
  } finally {page.close()}
})

test('scalar and array values preview on hover or focus, pin on click and keep position during frequent updates',async()=>{
  for(const initial of [12.5,[true,false,true]]) {
    const point=vue.ref({id:'point',collectorId:'collector',name:'Temperature',latest:{parsedData:initial}})
    let subscriptions=0,disposed=0
    const load=loader({'../../../api/data-collect/workspace':{observePointValues:()=>({subscribe(observer){subscriptions++;observer.next([{hex:'0102'}]);return {unsubscribe(){disposed++}}}})}})
    const Value=load('views/data-collect/components/workspace/PointValueDisplay.vue').default
    const Popover={props:['open','trigger','overlayStyle','placement','arrow'],emits:['openChange'],setup(props,{slots,emit}){assert.deepEqual(props.trigger,['hover','focus']);assert.equal(props.arrow,true);return ()=>vue.h('div',{'data-value-popover':true,'data-placement':props.placement,style:props.overlayStyle,onMouseenter:()=>emit('openChange',true),onMouseleave:()=>emit('openChange',false),onFocusin:()=>emit('openChange',true)},[slots.default?.(),props.open?slots.content?.():null])}}
    const Group={props:['value'],emits:['update:value'],setup(_,{slots}){return ()=>vue.h('div',{'data-view-group':true},slots.default?.())}}
    const page=mount({setup:()=>()=>vue.h(Value,{point:point.value,emptyText:'等待数据'})},{'a-popover':Popover,'a-radio-group':Group,'a-radio-button':passthrough})
    try {
      const popover=page.container.querySelector('[data-value-popover]'),trigger=page.container.querySelector('.cw-value-trigger')
      const anchor=page.container.querySelector('.cw-value-anchor'),up=Array.isArray(initial)
      anchor.getBoundingClientRect=()=>({left:100,right:180,top:up?window.innerHeight-60:200,bottom:up?window.innerHeight-32:228})
      mouse(popover,'mouseenter');await settle();assert.ok(page.container.querySelector('.cw-value-inspector'))
      assert.equal(popover.style.getPropertyValue('--cw-panel-top'),up?'auto':'236px')
      assert.equal(popover.style.getPropertyValue('--cw-panel-bottom'),up?'68px':'auto')
      assert.equal(popover.getAttribute('data-placement'),up?'topLeft':'bottomLeft')
      assert.equal(anchor.classList.contains('is-open'),true)
      const position=popover.getAttribute('style')
      assert.equal(subscriptions,0)
      // Content updates do not invoke positioning or open more data subscriptions.
      for(let index=0;index<100;index++){point.value.latest={parsedData:Array.isArray(initial)?[false,true,index%2===0]:index};await settle()}
      assert.equal(subscriptions,0);assert.equal(trigger.getAttribute('aria-expanded'),'true');assert.equal(popover.getAttribute('style'),position)
      mouse(popover,'mouseleave');await settle();assert.equal(page.container.querySelector('.cw-value-inspector'),null)
      assert.equal(anchor.classList.contains('is-open'),false)
      trigger.dispatchEvent(new dom.window.FocusEvent('focusin',{bubbles:true}));await settle();assert.ok(page.container.querySelector('.cw-value-inspector'))
      mouse(trigger,'click');await settle();mouse(popover,'mouseleave');await settle();assert.ok(page.container.querySelector('.cw-value-inspector'))
      mouse(page.container.querySelector('.cw-value-inspector'),'pointerdown');await settle();assert.ok(page.container.querySelector('.cw-value-inspector'))
      const group=page.container.querySelector('[data-view-group]').__vueParentComponent
      group.emit('update:value','bytes');await settle();assert.equal(subscriptions,1)
      document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await settle()
      assert.equal(page.container.querySelector('.cw-value-inspector'),null);assert.equal(disposed,1);assert.equal(document.activeElement,Array.isArray(initial)?page.container.querySelector('.cw-value-strip'):trigger)
      mouse(trigger,'click');await settle();mouse(document.body,'pointerdown');await settle();assert.equal(page.container.querySelector('.cw-value-inspector'),null)
    }finally{page.close()}
  }
})

test('点位清洗规则的失焦保存和显式应用等待当前解码类型并保留非法草稿', async () => {
  const stub = { __esModule:true, default:passthrough }
  const point = vue.ref({
    id:'existing', name:'Meter', pointKey:'meter', provider:'test', address:'30001', configuration:{}, accessModes:['read'],
    managedConfiguration:{ outlier:{ enabled:true, provider:'point-cleaning',
      configuration:{ action:'rangePrevious', min:'0', max:'100', maxAgeMillis:30000 } } }
  })
  let allowed = true, model, draft, pending, rules
  let updateGate, keyGate, nextValidation
  const gate = () => ({ started:Promise.withResolvers(), response:Promise.withResolvers() })
  const saves = [], creates = [], confirmed = []
  const codecReplies = new Map()
  const PermissionButton = { props:['disabled'], setup:(props, { slots }) =>
    () => vue.h('button', { disabled:props.disabled }, slots.default?.()) }
  const Decoding = { props:['model'], setup:props => () => vue.h('div',
    ['hex', 'int16', 'int32'].map(codec => vue.h('button', {
      type:'button', 'data-codec':codec,
      onClick:() => { props.model.managedConfiguration.codec = codec },
    }, codec))) }
  const shared = loader()
  const collector = vue.ref({id:'collector', configuration:{}})
  const load = loader({
    '@jetlinks-web-core/store':{useAuthStore:()=>({hasPermission:permission=>allowed && permission === 'data-collect:update'})},
    '@jetlinks-web-core/components/Expression':{
      useExpressionFunctions:()=>({functions:vue.ref([]),error:vue.ref(false)}),
      ...shared('../../jetlinks-web-core/src/components/Expression/editor.ts'),
      ...shared('../../jetlinks-web-core/src/components/Expression/arithmetic.ts'),
      MathExpressionEditor:{inheritAttrs:false,setup:(_, {slots})=>()=>slots['view-tools']({finish:()=>true})},
      MathExpressionView:passthrough, ArithmeticSteps:passthrough
    },
    './EditorIconPicker.vue':stub, './RuntimeCardMetrics.vue':stub, './PointValueDisplay.vue':stub,
    './WorkspaceIcon.vue':stub, './PointDecoding.vue':{__esModule:true,default:Decoding}, '../../../../components/RenderComponents':stub,
    '../../../../api/data-collect/collector':{_validateField:async(id, fields)=>{
      if (!keyGate) return {success:true}
      keyGate.started.resolve({id, fields})
      return keyGate.response.promise
    }},
    '@jetlinks-web/utils':{onlyMessage(){}},
    '../../../api/data-collect/collector':{
      updatePoint:async(id,payload)=>{
        saves.push({id,payload})
        if (!updateGate) return {success:true,result:1}
        updateGate.started.resolve()
        return updateGate.response.promise
      },
      savePoint:async(payload)=>{ creates.push(payload); return {success:true,result:{id:'created'}} },
      getPointDataType:codec=>new Promise(resolve=>codecReplies.set(codec, resolve)),
      getCollectorError:async()=>({success:true,result:[]}),
      getCollectorExpressionFunctions:async()=>[],
    },
    '../../hook/usePointPlugin':{usePointPlugin:()=>({loading:vue.ref(false),metadataLoading:vue.ref(false),error:vue.ref(''),source:vue.ref(),capabilities:vue.ref({autoCodec:false,accessModes:[{value:'read'}]})})},
    './ProcessingRules.vue':{__esModule:true,default:{props:['model'],setup(props, {expose}) {
      rules = load('views/data-collect/hook/useProcessingRules.ts').useProcessingRules(()=>props.model, ()=>({dataType:{id:'double'}}))
      expose({prepareValidation:rules.prepareValidation, error:rules.error, codecTypeLoading:rules.codecTypeLoading})
      const Fields = load('views/data-collect/components/workspace/PointProcessingFields.vue').default
      // 与 ProcessingRules.vue 第 37～41 行一致：provider 加 v-model:configuration。
      return ()=>vue.h(Fields,{
        provider:props.model.managedConfiguration.outlier.provider,
        configuration:props.model.managedConfiguration.outlier.configuration,
        'onUpdate:configuration':value=>{ props.model.managedConfiguration.outlier.configuration = value },
      })
    }}}
  })
  const Editor = load('views/data-collect/components/workspace/PointEditor.vue').default
  const {usePointDraft} = load('views/data-collect/hook/usePointDraft.ts')
  const {stateValue} = load('types/workspace.ts')
  const page = mount({setup(){
    draft = usePointDraft(point, collector, async(_oldId, value)=>{ confirmed.push(value) })
    return ()=>{
      model = draft.model.value
      return vue.h(Editor,{
        key:`${collector.value.id}:${model.id}:${stateValue(model.state)}:${draft.revision.value}`,
        model, resolved:point.value, collector:collector.value, dirty:draft.dirty.value, saving:draft.saving.value,
        error:draft.error.value, onRestore:draft.restore, onApply:(validate, isCurrent)=>{
          const completed = nextValidation
          nextValidation = undefined
          pending = draft.apply(async () => {
            await validate()
            completed?.resolve()
          }, isCurrent)
        }
      })
    }
  }},{'a-input':require('ant-design-vue/lib/input').default,'a-popover':passthrough,'a-spin':passthrough,
    'a-input-number':passthrough,'a-textarea':TextArea,'a-button':require('ant-design-vue/lib/button').default,
    'a-alert':passthrough,'a-skeleton':passthrough,'j-permission-button':PermissionButton})
  const label = key => key.split('.').reduce((value,name)=>value?.[name],words) || key
  const field = name => {
    const target = label(name)
    const node = [...page.container.querySelectorAll('.cw-processing-phrase input')].find(item=>item.getAttribute('aria-label') === target)
    assert.ok(node, `未找到无障碍名称为 ${target} 的输入控件`)
    return node
  }
  const type = async (input, value) => {
    input.focus()
    input.value = value
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
    await settle()
  }
  const blur = async input => {
    input.blur()
    await settle()
    if (pending) await pending
    await settle()
  }
  try {
    await settle()
    assert.equal(field('pointProcessing.maxAge').value,'30000')
    for (const raw of ['','0','1.5','-1','9007199254740992']) {
      const age = field('pointProcessing.maxAge')
      assert.equal(saves.length, 0)
      assert.equal(creates.length, 0)
      await type(age, raw)
      assert.equal(saves.length, 0, '输入非法有效期时不更新')
      assert.equal(creates.length, 0, '输入非法有效期时不创建')
      assert.equal(age.value, raw, '草稿保留原文')
      assert.equal(model.managedConfiguration.outlier.configuration.maxAgeMillis, raw)
      assert.equal(rules.error.value, label('pointProcessing.invalidMaxAge'))
      await blur(age)
      assert.equal(saves.length, 0, '非法有效期失焦后不更新')
      assert.equal(creates.length, 0, '非法有效期失焦后不创建')
      assert.equal(field('pointProcessing.maxAge').value, raw, '失焦后草稿保留原文')
      assert.equal(model.managedConfiguration.outlier.configuration.maxAgeMillis, raw)
      assert.equal(rules.error.value, label('pointProcessing.invalidMaxAge'))
    }
    const age = field('pointProcessing.maxAge')
    await type(age, '1000')
    assert.equal(rules.error.value, '')
    assert.equal(saves.length, 0, '修正后失焦前不更新')
    assert.equal(creates.length, 0)
    await blur(age)
    assert.equal(saves.length, 1, '失焦后仅一次更新')
    assert.equal(creates.length, 0)
    assert.equal(saves[0].id, 'existing')
    const maxAgeMillis = saves[0].payload.managedConfiguration.outlier.configuration.maxAgeMillis
    assert.equal(maxAgeMillis, 1000)
    assert.equal(typeof maxAgeMillis, 'number')
    const max = field('collectorProcessing.max')
    await type(max, '9007199254740994')
    await blur(max)
    const min = field('collectorProcessing.min')
    await type(min, '9007199254740993e0')
    await blur(min)
    const latest = saves.at(-1).payload.managedConfiguration.outlier.configuration
    assert.equal(latest.max,'9007199254740994')
    assert.equal(latest.min,'9007199254740993e0')
    assert.equal(typeof latest.max,'string')
    assert.equal(typeof latest.min,'string')
    const deniedBefore = saves.length
    allowed = false
    const deniedMin = field('collectorProcessing.min')
    await type(deniedMin, '1')
    await blur(deniedMin)
    assert.equal(saves.length, deniedBefore, '无更新权限失焦不自动更新')
    allowed = true
    const selectCodec = async codec => {
      page.container.querySelector(`[data-codec="${codec}"]`).click()
      await settle()
    }
    const replyCodec = (codec, type) => {
      const reply = codecReplies.get(codec)
      assert.ok(reply, `未发起 ${codec} 的类型查询`)
      codecReplies.delete(codec)
      reply({success:true,result:type ? {dataType:{id:type}} : {}})
    }
    const finishCodec = async (codec, type) => {
      replyCodec(codec, type)
      await settle()
      if (pending) await pending
      await settle()
    }
    await selectCodec('hex')
    assert.equal(saves.length, deniedBefore, '文本解码器详情等待中不发送 PUT')
    await finishCodec('hex', 'string')
    assert.equal(saves.length, deniedBefore, '文本解码器与原规则不兼容')
    assert.equal(model.managedConfiguration.codec, 'hex')
    assert.ok(rules.error.value)

    await selectCodec('int16')
    await selectCodec('int32')
    await finishCodec('int16', 'string')
    assert.equal(saves.length, deniedBefore, '迟到响应不能放行新解码器')
    assert.equal(rules.codecTypeLoading.value, true)
    assert.equal(rules.error.value, '')
    await finishCodec('int32', 'int')
    assert.equal(saves.length, deniedBefore + 1)
    assert.equal(saves.at(-1).payload.managedConfiguration.codec, 'int32')

    for (const secondTypePending of [false, true]) {
      const before = saves.length
      const originalCodec = model.managedConfiguration.codec
      const numericCodec = originalCodec === 'int32' ? 'int16' : 'int32'
      const renamed = secondTypePending ? 'Meter B' : 'Meter A'
      const name = page.container.querySelector('.cw-name-field input')
      const renameGate = gate()
      updateGate = renameGate
      await type(name, renamed)
      name.blur()
      await renameGate.started.promise
      const renaming = pending
      assert.equal(saves.length, before + 1)
      assert.equal(saves[before].payload.name, renamed)

      await selectCodec('hex')
      const validated = Promise.withResolvers()
      nextValidation = validated
      replyCodec('hex')
      await validated.promise
      const obsolete = pending
      assert.notEqual(obsolete, renaming)
      assert.equal(saves.length, before + 1, '未知类型校验通过后等待前序 PUT')

      await selectCodec(numericCodec)
      await selectCodec('hex')
      replyCodec(numericCodec, 'int')
      if (!secondTypePending) replyCodec('hex', 'string')
      await settle()
      assert.equal(rules.codecTypeLoading.value, secondTypePending)
      if (!secondTypePending) assert.ok(rules.error.value)

      updateGate = undefined
      renameGate.response.resolve({success:true,result:1})
      await Promise.all([renaming, obsolete])
      await settle()
      assert.equal(saves.length, before + 1, '重选同一解码器后仅前序改名 PUT 完成')
      assert.equal(confirmed[before].name, renamed, '已发送的改名 PUT 仍正常确认')
      assert.equal(confirmed[before].managedConfiguration.codec, originalCodec)
      assert.equal(draft.error.value, '')
      assert.equal(draft.dirty.value, true)
      assert.equal(model.managedConfiguration.codec, 'hex')
      if (secondTypePending) await finishCodec('hex', 'string')
      assert.ok(rules.error.value)

      await selectCodec(numericCodec)
      await finishCodec(numericCodec, 'int')
      assert.equal(saves.length, before + 2, '最新的合法数值类型只更新一次')
      assert.equal(saves.at(-1).payload.managedConfiguration.codec, numericCodec)
      assert.equal(saves.at(-1).payload.name, renamed)
      assert.equal(draft.dirty.value, false)
    }

    const action = key => [...page.container.querySelectorAll('.cw-editor-footer button')]
      .find(button => button.textContent.replace(/\s+/g, '') === label(key).replace(/\s+/g, ''))
    const retry = () => action('collectorWorkspace.retry')
    const restore = () => action('collectorWorkspace.restore')
    const initial = point.value
    const other = {
      ...initial, id:'other', name:'Other', pointKey:'other'
    }
    for (const scenario of ['retry', 'continue', 'clean']) {
      const before = saves.length
      const originalCodec = model.managedConfiguration.codec
      const renameGate = gate()
      updateGate = renameGate
      const name = page.container.querySelector('.cw-name-field input')
      const renamed = `Meter ${scenario}`
      await type(name, renamed)
      name.blur()
      await renameGate.started.promise
      const renaming = pending

      if (scenario !== 'clean') {
        const numericCodec = originalCodec === 'int32' ? 'int16' : 'int32'
        await selectCodec(numericCodec)
        const validated = Promise.withResolvers()
        nextValidation = validated
        replyCodec(numericCodec, 'int')
        await validated.promise
        assert.notEqual(pending, renaming)
      }
      const queued = pending
      const nextCodec = model.managedConfiguration.codec
      const originalDraft = model
      const originalEditor = page.container.querySelector('.cw-editor')
      assert.equal(saves.length, before + 1)
      point.value = other
      await settle()
      assert.equal(model.id, other.id)
      assert.equal(originalEditor.isConnected, false)
      point.value = initial
      await settle()
      assert.equal(model, originalDraft)
      assert.notEqual(page.container.querySelector('.cw-editor'), originalEditor)
      assert.equal(draft.dirty.value, true)
      assert.equal(draft.saving.value, true)
      assert.equal(retry(), undefined)
      assert.equal(restore(), undefined)
      replyCodec(nextCodec, 'int')
      await settle()
      assert.equal(rules.error.value, '')

      const currentName = page.container.querySelector('.cw-name-field input')
      assert.equal(currentName.value, renamed)
      if (scenario === 'continue') await type(currentName, 'Meter continued')

      updateGate = undefined
      renameGate.response.resolve({success:true,result:1})
      await Promise.all([renaming, queued])
      await settle()
      assert.equal(saves.length, before + 1, '重挂后只确认已经发出的改名 PUT')
      assert.equal(confirmed[before].managedConfiguration.codec, originalCodec)
      assert.equal(draft.saving.value, false)
      assert.equal(draft.error.value, '')
      assert.equal(draft.dirty.value, scenario !== 'clean')
      assert.equal(model.managedConfiguration.codec, nextCodec)

      if (scenario === 'retry') {
        assert.equal(restore()?.disabled, false)
        assert.equal(retry()?.disabled, false)
        retry().click()
        await pending
        await settle()
      } else {
        assert.equal(retry(), undefined)
        assert.equal(restore(), undefined)
        if (scenario === 'continue') await blur(currentName)
      }
      assert.equal(saves.length, before + (scenario === 'clean' ? 1 : 2))
      assert.equal(saves.at(-1).payload.managedConfiguration.codec, nextCodec)
      assert.equal(saves.at(-1).payload.name, scenario === 'continue' ? 'Meter continued' : renamed)
      assert.equal(draft.dirty.value, false)
      assert.equal(retry(), undefined)
      assert.equal(restore(), undefined)
    }

    point.value = {...confirmed.at(-1), id:'_new:1'}
    await settle()
    await finishCodec(model.managedConfiguration.codec, 'int')
    const newBefore = saves.length
    const newMin = field('collectorProcessing.min')
    await type(newMin, '2')
    await blur(newMin)
    assert.equal(saves.length, newBefore, '新建点位失焦不自动更新')
    assert.equal(creates.length, 0, '新建点位仅点击应用才创建')
    const apply = () => action('collectorWorkspace.apply')
    await selectCodec('hex')
    assert.equal(apply().disabled, true)
    apply().click()
    assert.equal(creates.length, 0, '文本解码器详情等待中不发送 POST')
    await finishCodec('hex', 'string')
    assert.equal(apply().disabled, true)
    assert.equal(creates.length, 0)
    await selectCodec('int16')
    await finishCodec('int16')
    assert.equal(apply().disabled, false)
    const identifierGate = gate()
    keyGate = identifierGate
    apply().click()
    const obsolete = pending
    assert.deepEqual(await identifierGate.started.promise, {
      id:collector.value.id, fields:{pointKey:'meter', id:undefined}
    })
    assert.equal(creates.length, 0, '显式应用等待标识校验')

    await selectCodec('int32')
    await selectCodec('int16')
    replyCodec('int32', 'int')
    replyCodec('int16', 'int')
    await settle()
    assert.equal(rules.error.value, '')
    assert.equal(rules.codecTypeLoading.value, false)
    keyGate = undefined
    identifierGate.response.resolve({success:true,result:{passed:true}})
    await obsolete
    await settle()
    assert.equal(creates.length, 0, '已过期的显式应用和选择完成均不创建点位')
    assert.equal(draft.error.value, '')
    assert.equal(draft.dirty.value, true)

    assert.equal(apply().disabled, false)
    apply().click()
    await pending
    assert.equal(creates.length, 1)
    assert.equal(creates[0].managedConfiguration.codec, 'int16')
    assert.equal(confirmed.at(-1).id, 'created')
  } finally {page.close()}
})
