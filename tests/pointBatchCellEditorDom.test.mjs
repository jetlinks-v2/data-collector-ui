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
      if(name==='vue')return vue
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
function mount(component,components={}) {
  const container=document.createElement('div');document.body.append(container)
  const app=vue.createApp(component)
  app.config.globalProperties.$t=t
  app.component('a-form',Form).component('a-form-item',FormItem).component('a-select',Select).component('a-tag',Tag).component('a-tooltip',passthrough).component('a-checkbox',passthrough).component('a-input',components['a-input'] || passthrough).component('a-button',components['a-button'] || passthrough).component('a-empty',passthrough).component('AIcon',{render:()=>null})
  for(const [name,control] of Object.entries(components))if(app.component(name)!==control)app.component(name,control)
  app.mount(container)
  return {container,close(){app.unmount();container.remove()}}
}
function mouse(target,type){target.dispatchEvent(new dom.window.MouseEvent(type,{bubbles:true,composed:true}))}
const settle=async()=>{await Promise.resolve();await vue.nextTick()}

test('signal history columns keep real zero, missing fields and exact expanded values distinct', async () => {
  const load = loader(), Table = load('views/data-collect/components/workspace/PointHistoryTable.vue').default
  const Scroll = load('../../jetlinks-web-core/src/components/VirtualScroll/index.vue').default
  const value = { peak: 0, rms: 3.5355339059327378, other: '18446744073709551615' }
  const rows = vue.ref([{ id: 'x', timestamp: 1000, rowIndex: 2, value, reason: 'normal' }])
  const state = {
    tableRows: rows, samples: rows, source: vue.ref('stored'), effectiveAggregation: vue.ref('raw'),
    total: vue.ref(1), expandedId: vue.ref(), formatTime: String, formatClock: String, formatDate: () => '2026-12-29',
    signalColumns: vue.ref([{ id: 'rms', name: 'RMS' }, { id: 'peak', name: 'Peak' }, { id: 'mean', name: 'Mean' }]),
  }
  const page = mount({ setup: () => () => vue.h(Table, { state }) }, { VirtualScroll: Scroll, 'a-button': require('ant-design-vue/lib/button').default })
  try {
    await settle()
    const cells = role => [...page.container.querySelectorAll(`[role="${role}"].cw-history-number`)]
    assert.deepEqual(cells('columnheader').map(cell => cell.textContent), ['RMS', 'Peak', 'Mean'])
    assert.deepEqual(cells('cell').map(cell => cell.textContent), ['3.5355', '0', '—'])
    assert.equal(cells('cell')[0].title, String(value.rms))
    mouse(page.container.querySelector('[aria-expanded]'), 'click')
    await settle()
    assert.deepEqual(JSON.parse(page.container.querySelector('pre').textContent), value)
  } finally { page.close() }
})

test('history details virtualize rows, expand structured values and request more only at the bottom',async()=>{
  const load=loader(),Table=load('views/data-collect/components/workspace/PointHistoryTable.vue').default
  const Scroll=load('../../jetlinks-web-core/src/components/VirtualScroll/index.vue').default
  const rows=Array.from({length:1000},(_,i)=>({id:String(i),rowIndex:i+2,timestamp:i,value:i===1?[0,false]:i,reason:'normal'}))
  let more=0
  const state={tableRows:vue.ref(rows),samples:vue.ref(rows),signalColumns:vue.ref([]),source:vue.ref('stored'),effectiveAggregation:vue.ref('raw'),total:vue.ref(2000),expandedId:vue.ref(),loadMore:()=>more++,formatTime:String,formatClock:String,formatDate:()=> '2026-11-26'}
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

test('navigation keeps attention beside quiet key metrics, including zero, totals and channel traffic',async()=>{
  const stub={__esModule:true,default:passthrough}
  const load=loader({'./RuntimePointSummary.vue':stub,'./RuntimeDataFlow.vue':stub,'./RuntimeFailureNotice.vue':stub,'../../hook/useRuntimeMetricMetadata':{useRuntimeMetricMetadata:()=>({})}})
  const Metrics=load('views/data-collect/components/workspace/RuntimeCardMetrics.vue').default
  const object=vue.ref({id:'c',name:'Collector',runtime:{available:true,state:'running',runtimeState:'running'},monitoring:{collectionRate:12.5,outputRate:0,pointSummary:{states:{collectionError:42}}}}),kind=vue.ref('collector')
  const Icon={props:['type'],setup:props=>()=>vue.h('span',{'data-icon':props.type})}
  const page=mount({setup:()=>()=>vue.h(Metrics,{object:object.value,kind:kind.value,variant:'navigation'})},{'a-popover':passthrough,AIcon:Icon})
  try {
    let status=page.container.querySelector('.cw-nav-status')
    assert.equal(status.tagName,'BUTTON','the status row owns the named, keyboard accessible monitoring entry')
    assert.equal(page.container.querySelector('.cw-nav-monitor'),null,'navigation has one monitoring entry')
    assert.equal(status.querySelector('.cw-dot'),null)
    const values=()=>[...status.querySelectorAll('.cw-nav-metric b')].map(node=>node.textContent)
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
    object.value.runtime.available=false;await settle()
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
    object.value.monitoring={activeConnections:0};await settle()
    assert.equal(status.querySelector('.cw-dot'),null);assert.equal(status.querySelectorAll('[data-icon="DisconnectOutlined"]').length,1)
    assert.deepEqual(values(),[])
    object.value.state='disabled';object.value.runtime.available=false;await settle()
    assert.ok(status.querySelector('.cw-nav-state [data-icon="PauseCircleOutlined"]'))
    assert.ok(status.getAttribute('aria-label').includes(t('collectorWorkspace.disabled')),'the icon and monitoring entry agree for inactive objects without a live instance')
  } finally {page.close()}
})

test('channel navigation lists channels once, counts all linked collectors and keeps mode queries separate',async()=>{
  const Icon={__esModule:true,default:{render:()=>vue.h('span')}},Metrics={__esModule:true,default:{props:['kind'],setup:props=>()=>vue.h('span',{'data-runtime-kind':props.kind})}}
  let column='name'
  const Filter={props:['modelValue','placeholder'],emits:['update:modelValue'],setup(props,{emit}){
    return ()=>vue.h('input',{placeholder:props.placeholder,value:props.modelValue[0]?.value || '',onInput:event=>emit('update:modelValue',[{column,termType:'like',value:event.target.value}])})
  }}
  const Navigation=loader({'@jetlinks-web-core/components/ConditionFilter':{__esModule:true,default:Filter},'@vueuse/core':{useElementSize:()=>({height:vue.ref(32)})},'./WorkspaceIcon.vue':Icon,'./RuntimeCardMetrics.vue':Metrics,'./WorkspaceSkeleton.vue':Icon})('views/data-collect/components/workspace/ObjectNavigation.vue').default
  const Input=require('ant-design-vue/lib/input').default
  const Segmented={props:['options'],emits:['update:value'],setup(props,{emit}){return ()=>vue.h('div',props.options.map(option=>vue.h('button',{'data-mode':option.value,onClick:()=>emit('update:value',option.value)},option.payload.title)))}}
  const collectors=[{id:'c1',name:'Pump A',channelId:'a',pointNumber:2},{id:'c2',name:'Pump B',channelId:'a',pointNumber:3},{id:'c3',name:'Other',channelId:'missing',pointNumber:1}],channels=[{id:'a',name:'Line A'},{id:'b',name:'Line B'}]
  const selected=vue.ref('c1'),selectedChannel=vue.ref(),events=[]
  const page=mount({setup:()=>()=>vue.h(Navigation,{collectors,channels,selected:selected.value,selectedChannel:selectedChannel.value,drawer:true,onSelectChannel:channel=>events.push(channel.id)})},{'a-input':Input,'a-segmented':Segmented})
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

test('collector cards combine state and counts in one entry that selects the collector',async()=>{
  const stub={__esModule:true,default:passthrough}
  const load=loader({'./RuntimeDataFlow.vue':stub,'./WorkspaceIcon.vue':stub,'../../hook/useRuntimeMetricMetadata':{useRuntimeMetricMetadata:()=>({loading:vue.ref(false),error:vue.ref(''),nodeDefinitions:vue.ref({})})}})
  const Overview=load('views/data-collect/components/workspace/CollectorOverview.vue').default
  const Icon={props:['type'],setup:props=>()=>vue.h('span',{'data-icon':props.type})}
  const Popover={setup:(_,{slots})=>()=>slots.default?.()}
  const object=vue.ref({id:'collector',name:'Collector',provider:'test',runtime:{available:true,runtimeState:'collectionError'},monitoring:{pointSummary:{states:{collectionError:3}}}})
  const selected=[]
  const page=mount({setup:()=>()=>vue.h(Overview,{collectors:[object.value],providers:[],onSelect:value=>selected.push(value.id)})},{AIcon:Icon,'a-popover':Popover,'j-permission-button':passthrough})
  try {
    const card=page.container.querySelector('.cw-collector-card')
    const status=card.querySelector('.cw-runtime-entry')
    assert.equal(card.querySelectorAll('.cw-runtime-entry').length,1)
    assert.equal(status.querySelectorAll('[data-icon="CloseCircleOutlined"]').length,1)
    assert.equal(status.textContent,'3')
    assert.equal(card.querySelector('[data-icon="LineChartOutlined"]'),null)
    assert.equal(card.querySelector('.cw-badge'),null,'the error count replaces the duplicate state badge')
    mouse(status,'click');await settle()
    assert.deepEqual(selected,['collector'],'the status follows the same card selection handler exactly once')
    assert.equal(status.hasAttribute('aria-expanded'),false)
    object.value.runtime.runtimeState='running';object.value.monitoring.pointSummary.states={running:3};await settle()
    assert.equal(status.textContent,'')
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
    assert.ok(cells.some(cell=>cell.textContent===words.collectorOptions.subscribe));assert.equal(cells.some(cell=>cell.textContent==='subscribe'),false)
    assert.equal(page.container.querySelector('.cw-batch-default')?.textContent,'默认')
    assert.equal(page.container.querySelector('.cw-batch-default')?.title,words.collectorBatch.defaultLayoutHint)
    assert.equal(point.managedConfiguration.byteLayout,undefined)
    delete rows.value[0].point.managedConfiguration.codec;await settle()
    assert.ok([...page.container.querySelectorAll('.cw-batch-cell')].some(cell=>cell.textContent===words.collectorBatch.pluginType))
    state.adapter.value={isAutoCodec:()=>true};grid.editable=key=>!['codec','byteLayout'].includes(key);await settle()
    const native=[...page.container.querySelectorAll('.cw-batch-cell')]
    assert.ok(native.some(cell=>cell.textContent===words.collectorBatch.automaticType && cell.disabled && cell.title===words.collectorBatch.typeReadOnly))
    assert.ok(native.some(cell=>cell.textContent===words.collectorBatch.notApplicable && cell.disabled && cell.title===words.collectorBatch.typeReadOnly))
    rows.value[0].inputs={byteLayout:'invalid raw layout'};rows.value[0].fieldErrors={byteLayout:'invalid layout'};await settle()
    const invalid=[...page.container.querySelectorAll('.cw-batch-cell')].find(cell=>cell.textContent==='invalid raw layout')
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
      expose({validate:rules.validate,error:rules.error})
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
      error:draft.error.value, onApply:validate=>{pending=draft.apply(validate)}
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

test('window feature checkboxes share the validated feature list and preview field units', async () => {
  const load = loader()
  const Settings = load('views/data-collect/components/workspace/PointSignalSettings.vue').default
  const { signalFeatureIds, validSignalOutputs } = load('utils/signalFeatures.ts')
  const outputs = vue.ref([]), storage = vue.ref(['storageOutlier', 'storageDeadband'])
  const page = mount({ setup: () => () => vue.h(Settings, {
    outputs: outputs.value, storage: storage.value, unit: 'm/s²',
    'onUpdate:outputs': next => { outputs.value = next }, 'onUpdate:storage': next => { storage.value = next }
  }) }, { 'a-checkbox': require('ant-design-vue/lib/checkbox').default })
  try {
    const inputs = [...page.container.querySelectorAll('.cw-wave-options input[type=checkbox]')]
    assert.equal(inputs.length, 8)
    for (const input of [...inputs].reverse()) {
      input.click()
      await settle()
      assert.equal(validSignalOutputs(outputs.value), true)
    }
    assert.deepEqual(outputs.value, [...signalFeatureIds].reverse())
    assert.equal(page.container.querySelector('details').open, false)
    assert.ok(page.container.querySelector('.cw-wave-title').textContent.includes('8/8'))
    assert.equal(page.container.querySelectorAll('details .cw-wave-field').length, 8)
    const fields = [...page.container.querySelectorAll('.cw-wave-field')]
    assert.equal(fields.length, 8)
    for (const field of fields) {
      const id = field.querySelector('code').textContent
      assert.equal(field.textContent.includes('m/s²'), id !== 'crestFactor')
    }
    assert.ok(page.container.textContent.includes(words.collectorWaveEdit.zeroWindow))
    inputs[signalFeatureIds.indexOf('crestFactor')].click()
    await settle()
    assert.equal(page.container.textContent.includes(words.collectorWaveEdit.zeroWindow), false)
    outputs.value = ['max', 'futureFeature', 'peak', 'rms']
    await settle()
    inputs[signalFeatureIds.indexOf('mean')].click()
    await settle()
    assert.deepEqual(outputs.value, ['max', 'futureFeature', 'peak', 'rms', 'mean'])
    inputs[signalFeatureIds.indexOf('peak')].click()
    await settle()
    assert.deepEqual(outputs.value, ['max', 'futureFeature', 'rms', 'mean'])
    assert.equal(validSignalOutputs(outputs.value), false)
    const store = [...page.container.querySelectorAll('input[type=checkbox]')].at(-1)
    store.click()
    await settle()
    assert.deepEqual(storage.value, ['storageOutlier', 'storageDeadband', 'storageData'])
    store.click()
    await settle()
    assert.deepEqual(storage.value, ['storageOutlier', 'storageDeadband'])
  } finally { page.close() }
})

test('signal directory values show units per field without interpreting ordinary object keys as signal features', async () => {
  const load = loader({
    './PointHistoryPreview.vue': { __esModule: true, default: passthrough },
    '../../../api/data-collect/workspace': { observePointValues: () => ({ subscribe: () => ({ unsubscribe() {} }) }) }
  })
  const Value = load('views/data-collect/components/workspace/PointValueDisplay.vue').default
  const point = vue.ref({ id: 'sample', name: 'Measurement', inputType: 'signal', latest: { parsedData: { mean: 3, crestFactor: 1.25 } } })
  const page = mount({ setup: () => () => vue.h(Value, { point: point.value, unit: 'g', emptyText: 'empty' }) }, { 'a-popover': passthrough })
  try {
    const reading = () => page.container.querySelector('.cw-reading').textContent.trim()
    assert.equal(reading(), '均值 3 g · 波峰因子 1.25')
    point.value.latest.parsedData = { mean: 0 }
    await settle()
    assert.equal(reading(), '均值 0 g')
    point.value.latest.parsedData = { crestFactor: 1.5 }
    await settle()
    assert.equal(reading(), '波峰因子 1.5')
    point.value.inputType = 'object'
    point.value.dataType = { type: 'object', properties: [{ id: 'crestFactor', name: 'Reading', valueType: { type: 'double', unit: 'V' } }] }
    await settle()
    assert.equal(reading(), 'Reading 1.5 V')
  } finally { page.close() }
})

test('signal summaries mark the last valid window and show ordered, precise details on demand',async()=>{
  const load = loader({
    './PointHistoryPreview.vue': { __esModule: true, default: passthrough },
    '../../../api/data-collect/workspace': { observePointValues: () => { throw Error('no additional sampling') } }
  })
  const Value = load('views/data-collect/components/workspace/PointValueDisplay.vue').default
  const Popover = { props:['open'], setup(props,{slots}) { return () => vue.h('div', [slots.default?.(),props.open ? slots.content?.() : null]) } }
  const latest = { timestamp: 1000, parsedData: { min:-4, acRms:3.5, max:3, mean:-0.5, rms:3.5355339059327378, peak:4, peakToPeak:7, crestFactor:1.131370849898476 } }
  const point = vue.ref({ id:'p', name:'Wave', inputType:'signal', latest })
  const page = mount({setup:()=>()=>vue.h(Value,{point:point.value,previewBytes:'inline',emptyText:'—',unit:'g'})},{'a-popover':Popover})
  try {
    const find = selector => page.container.querySelector(selector)
    assert.equal(find('.cw-signal-label').textContent, words.collectorWaveView.lastValid)
    assert.equal(find('.cw-reading').textContent.trim(), 'RMS 3.5355 · 绝对峰值 4 g')
    assert.equal(find('.cw-value-count').textContent, '+6')
    mouse(find('.cw-value-trigger'),'click')
    await settle()
    assert.equal(page.container.querySelectorAll('.cw-signal-fields dd').length, 8)
    assert.equal(find('.cw-signal-fields dd').title, String(latest.parsedData.rms))
    assert.equal(find('.cw-signal-fields div:last-child small'), null)
    point.value.latest = {timestamp: 2000,parsedData: { crestFactor:1.25 }}
    await settle()
    assert.equal(find('.cw-reading').textContent.trim(), '波峰因子 1.25')
    assert.equal(find('.cw-value-count'), null)
  } finally { page.close() }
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
