<template>
  <component :is="source ? 'section' : Modal" v-bind="source ? {'aria-label': t('GatewayBatch.auto')} : {open: true, centered: true, title: t('GatewayBatch.previewTitle'), width: 'min(62rem, calc(100vw - 2rem))', footer: null, closable: !working, maskClosable: false, keyboard: !working}" @cancel="emit('close')">
    <div class="preview-body">
      <slot name="context" :busy="working" />
      <div v-if="noMatches" class="match-hint" role="status"><AIcon type="InfoCircleOutlined" /><span>{{ t('GatewayBatch.noneMatched', {name: source!.name, rule: t(matchBy === 'id' ? 'GatewayBatch.byKey' : 'GatewayBatch.byName')}) }}</span></div>
      <div class="preview-toolbar"><a-space wrap><a-tag v-for="(n,key) in counts" :key="key" :color="colors[key]">{{ t('GatewayBatch.'+key) }} {{ n }}</a-tag></a-space>
        <a-space wrap><a-checkbox v-model:checked="onlyIssues">{{ t('GatewayBatch.onlyIssues') }}</a-checkbox>
          <a-button v-if="!source" size="small" :disabled="working" @click="download"><template #icon><AIcon type="DownloadOutlined" /></template>{{ t('GatewayBatch.exportResult') }}</a-button></a-space></div>
      <a-progress v-if="working && statusRows.length > 200" :percent="progress" size="small" />
      <a-alert v-if="failure" type="error" show-icon :message="failure"><template #action><a-button size="small" @click="retry">{{ t('GatewayBatch.retry') }}</a-button></template></a-alert>
      <a-table row-key="index" size="small" :data-source="pageRows" :pagination="false" :scroll="{x: 560}" :loading="working && statusRows.length <= 200">
        <a-table-column v-if="!source" :title="t('GatewayBatch.line')" data-index="index" :width="66" />
        <a-table-column :title="t('GatewayBatch.attribute')"><template #default="{record:r}">
          {{ propertyNames?.[r.row.propertyId] || r.row.propertyId || '—' }}<small>{{ source ? r.row.propertyId : r.row.deviceId }}</small>
        </template></a-table-column>
        <a-table-column :title="t('GatewayBatch.point')"><template #default="{record:r}">
          <template v-if="r.result.pointName">{{ r.result.pointName }}</template>
          <span v-else-if="needsPoint(r)" class="muted">{{ t('GatewayBatch.notMatched') }}</span>
          <template v-else>{{ r.row.pointName || r.row.pointKey || r.row.pointId || '—' }}</template>
          <small v-if="!source || r.row.collectorId !== source.id">{{ r.collector?.name || r.row.collectorId }}</small>
        </template></a-table-column>
        <a-table-column :title="t('GatewayBatch.result')"><template #default="{record:r}">
          <template v-if="needsPoint(r)">{{ t(r.result.reason === 'ambiguous' ? 'GatewayBatch.multipleMatches' : matchBy === 'id' ? 'GatewayBatch.noKeyMatch' : 'GatewayBatch.noNameMatch') }}</template>
          <template v-else><a-tag :color="colors[r.result.status]">{{ t('GatewayBatch.' + r.result.status) }}</a-tag>
            <small v-if="r.result.reason">{{ reasonText(r.row, r.result.reason) }}</small></template>
          <small v-if="r.result.status === 'conflict'">{{ t('GatewayBatch.previousPoint') }}：{{ r.result.oldCollectorId }} / {{ r.result.oldPointId }}</small>
        </template></a-table-column>
        <a-table-column v-if="source || canRepair" :title="t('GatewayBatch.actions')" :width="108"><template #default="{record:r}">
          <CatalogSelect v-if="(source && r.result.status !== 'applied' && r.result.status !== 'invalid') || repairable(r.result)" kind="point" button-type="link" :api="api" :gateway-id="gatewayId" :disabled="working || !ready"
            :collector="r.collector || (source?.id === r.row.collectorId ? source : {id:r.row.collectorId, name:r.row.collectorId})" :title="t('GatewayBatch.pickPointFor', {name: propertyNames?.[r.row.propertyId] || r.row.propertyId})"
            :button-text="t(r.result.pointId ? 'GatewayBatch.changePoint' : 'GatewayBatch.pickPoint')" @update:value="(point, collector) => correct(r.position, point, collector!)" />
        </template></a-table-column>
        <template #emptyText><a-empty :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t('GatewayBatch.noIssues')" /></template>
      </a-table>
      <a-pagination v-if="visible.length > 10" v-model:current="page" :page-size="10" :total="visible.length" :show-size-changer="false" class="pager" />
      <div class="preview-footer"><a-checkbox v-if="counts.conflict" v-model:checked="replace" :disabled="working">{{ t('GatewayBatch.replaceChoice', {count: counts.conflict}) }}</a-checkbox>
        <a-space><a-button :disabled="working" @click="emit('close')">{{ t(source ? 'GatewayBatch.backToBindings' : 'GatewayBatch.close') }}</a-button>
          <a-button v-if="counts.new || counts.conflict" type="primary" :loading="working" :disabled="!ready || !applicable" @click="run(true)">{{ t('GatewayBatch.apply') }} ({{ applicable }})</a-button></a-space>
      </div>
    </div>
  </component>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, triggerRef, watch } from 'vue'
import { Empty, Modal } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import CatalogSelect from './CatalogSelect.vue'
import { sheet, type Adapter, type Draft, type Entry, type Verdict } from './model'
const props = defineProps<{api: Adapter; rows: Draft[]; gatewayId: string; locked?: string; source?: Entry; matchBy?: 'id'|'name'; propertyNames?: Record<string, string>; chosen?: Record<string, Entry & {source: Entry}>}>()
const emit = defineEmits<{ close: []; saved: [rows: Draft[]]; busy: [value: boolean]; corrected: [property: string, point: Entry, collector: Entry] }>()
const { t } = useI18n()
interface Item {index: number; position: number; row: Draft; result: Verdict; collector?: Entry}
const statusRows = shallowRef<Item[]>(props.rows.map((row, i) => ({index: row.line ?? i+1, position: i, row, result: {status:'pending'}, collector: props.chosen?.[row.propertyId]?.source})))
const needsPoint = (item: Item) => !!props.source && !item.row.pointId && item.result.status === 'invalid' && (item.result.reason === 'point' || item.result.reason === 'ambiguous')
const counts = computed(() => {
  const total: Record<string, number> = {}
  for (const item of statusRows.value) {
    const key = needsPoint(item) ? 'needsPoint' : item.result.status
    total[key] = (total[key] || 0) + 1
  }
  return total
})
const working=ref(false),ready=ref(false),onlyIssues=ref(false),replace=ref(false),progress=ref(0),failure=ref('')
const colors:Record<string,string>={needsPoint:'gold',invalid:'red',conflict:'orange',applied:'green',new:'blue',replace:'orange'}
const repairable = (v: Verdict) => v.status === 'invalid' && ['point','ambiguous','type'].includes(v.reason || '')
const canRepair = computed(() => statusRows.value.some(e => repairable(e.result)))
const noMatches = computed(() => props.source && ready.value && statusRows.value.length && statusRows.value.every(e => e.result.reason === 'point' && !e.row.pointId))
const visible=computed(()=>onlyIssues.value?statusRows.value.filter(r=>['invalid','conflict','pending'].includes(r.result.status)):statusRows.value)
const page=ref(1)
const pageRows=computed(()=>{
  // 只交给表格当前页，批次状态替换也要触发表格重新渲染。
  const rows=onlyIssues.value?visible.value:statusRows.value
  return rows.slice((page.value-1)*10,page.value*10).map(entry=>({...entry}))
})
watch(onlyIssues,()=>page.value=1)
watch(() => visible.value.length, n => { page.value = Math.min(page.value, Math.ceil(n / 10) || 1) })
const applicable=computed(()=>(counts.value.new||0)+(replace.value?(counts.value.conflict||0):0))
function missingFields(row: Draft) {
  const fields: string[] = []
  if (!row.deviceId) fields.push('deviceId')
  if (!row.propertyId) fields.push('propertyId')
  if (!row.collectorId) fields.push('collectorId')
  if (!row.pointId && !row.pointKey && !row.pointName) fields.push('pointId / pointKey / pointName')
  return fields
}
function reasonText(row: Draft, reason?: string) {
  if (reason === 'missing') return t('GatewayBatch.reason.missing', {fields: missingFields(row).join(', ')})
  return reason ? t('GatewayBatch.reason.' + reason) : ''
}
const keyOf=(row:Draft)=>JSON.stringify([row.deviceId,row.propertyId])
let disposed = false
onBeforeUnmount(() => { disposed = true })
async function run(apply: boolean, corrected?: Item){
  const entries=statusRows.value
  if(!apply && !corrected){
    const seen=new Set<string>(), duplicate=new Set<string>()
    for(const {row} of entries){const key=keyOf(row); if(seen.has(key)) duplicate.add(key); seen.add(key)}
    for(const entry of entries){
      const r=entry.row
      const reason=missingFields(r).length ? 'missing'
        : props.locked && r.deviceId!==props.locked ? 'differentDevice' : duplicate.has(keyOf(r)) ? 'duplicate' : ''
      if(reason) entry.result={status:'invalid',reason}
    }
  }
  const candidates=corrected ? [corrected] : entries.filter(({result})=>apply
    ? result.status==='new' || (result.status==='conflict' && replace.value) : result.status==='pending')
  working.value=true; emit('busy', true); progress.value=0; failure.value=''
  const saved: Draft[] = []
  try {
    for(let i=0;i<candidates.length;i+=200){
      if (disposed) return
      const group=candidates.slice(i,i+200)
      const rows=group.map(({row,result})=>{
        const {line, ...binding}=row
        return {...binding,pointId:apply?result.pointId:row.pointId,...(apply && result.status==='conflict'
          ? {expectedPointId:result.oldPointId,expectedCollectorId:result.oldCollectorId} : {})}
      })
      const results=await props.api.batch(rows,apply)
      if(results.length!==group.length) throw Error(t('GatewayBatch.incomplete'))
      results.forEach((v,j)=>{group[j].result=v; if(v.status==='applied') saved.push({...group[j].row, pointId: v.pointId})})
      progress.value=Math.round(100*Math.min(i+200,candidates.length)/candidates.length)
      triggerRef(statusRows)
    }
    ready.value=true; if (apply) replace.value=false
  } catch(err) {
    failure.value=t('GatewayBatch.interrupted')+' '+(err instanceof Error?err.message:''); ready.value=false
  } finally {
    working.value=false; triggerRef(statusRows); if (!disposed) { emit('busy', false); if(saved.length) emit('saved', saved) }
  }
}
function correct(position: number, point: Entry, collector: Entry) {
  const entry = statusRows.value[position]
  entry.row = {...entry.row, collectorId: collector.id, pointId: point.id, pointName: point.name, pointKey: undefined}
  entry.collector = collector; entry.result = {status: 'pending'}; replace.value = false
  if (props.source) emit('corrected', entry.row.propertyId, point, collector)
  run(false, entry)
}
function retry(){
  for(const entry of statusRows.value){
    if(entry.result.status!=='applied') entry.result={status:'pending'}
  }
  replace.value=false; run(false)
}
async function download(){
  const rows=visible.value.map(({row:r,result:v,index})=>[String(index),r.collectorId,v.pointId||r.pointId||'',r.pointKey||'',
    v.pointName||r.pointName||'',r.deviceId,r.propertyId,t('GatewayBatch.'+v.status),reasonText(r, v.reason)])
  try { await sheet(t('GatewayBatch.result'),['row','collectorId','pointId','pointKey','pointName','deviceId','propertyId','status','reason'],rows) }
  catch(err){ failure.value=String(err) }
}
onMounted(()=>run(false))
</script>
<style scoped>
.preview-body { display: grid; gap: 16px; min-width: 0; }
.preview-toolbar, .preview-footer { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 12px; }
.preview-footer > :last-child { margin-inline-start: auto; }
.match-hint { display:flex; align-items:baseline; gap:8px; color:var(--ant-color-text-secondary, #595959); }
.match-hint .anticon { color:var(--ant-color-primary, #1677ff); }
.muted { color:var(--ant-color-text-secondary, #595959); }
.preview-body small { display: block; margin-top: 3px; font-size: 12px; color: var(--ant-color-text-secondary, #595959); overflow-wrap: anywhere; }
.pager { justify-self: end; }
</style>
