<template>
  <section class="point-plan">
    <p class="plan-note" role="status">{{ progress || (saving ? t('GatewayBatch.connecting') : feedback) || t(canCreate ? 'GatewayBatch.instantHint' : 'GatewayBatch.instantExistingHint') }}</p>
    <div class="tools">
      <ConditionFilter class="point-search" :fields="fields" :placeholder="t('GatewayBatch.search.point')" @change="filter => terms = filter.terms" />
      <a-button-group>
        <a-button type="primary" :disabled="saving || loading || !pageCount" :loading="bulkWorking" @click="connectBulk(false)">{{ t(pageAdditions ? 'GatewayBatch.linkAndCreatePage' : 'GatewayBatch.linkPage',{n:pageCount,added:pageAdditions}) }}</a-button>
        <a-dropdown v-if="total > size" :trigger="['click']" :disabled="saving || loading">
          <a-button type="primary" :aria-label="t('GatewayBatch.moreRanges')" :title="t('GatewayBatch.moreRanges')"><AIcon type="DownOutlined" /></a-button>
          <template #overlay><a-menu><a-menu-item @click="connectBulk(true)">{{ t(terms.length ? 'GatewayBatch.linkFiltered' : 'GatewayBatch.linkCollector') }}</a-menu-item></a-menu></template>
        </a-dropdown>
      </a-button-group>
    </div>
    <a-alert v-if="readError || writeError" show-icon type="error" :message="writeError || readError">
      <template v-if="readError" #action><a-button type="link" size="small" @click="tableRef?.reload()">{{ t('GatewayBatch.retry') }}</a-button></template>
    </a-alert>
    <j-pro-table ref="tableRef" class="plan-table" mode="TABLE" row-key="key" size="small" table-layout="fixed" :columns="columns" :request="queryPoints" :params="params"
      :body-style="{padding:0}" :alert-show="false" :scroll="{x:false,y:'min(51dvh,32rem)'}">
      <template #point="{row}"><strong :title="row.name">{{ row.name || row.id }}</strong><small :title="row.pointKey || row.id">{{ row.pointKey || row.id }}</small></template>
      <template #linked="{row}">
        <span v-if="row.linked.length" class="linked" :title="row.linked.map(label).join('\n')">{{ row.linked.map((p:Entry)=>p.name || p.id).join('、') }}</span>
        <span v-else class="secondary">{{ t('GatewayBatch.noSource') }}</span>
      </template>
      <template #actions="{row}">
        <div class="row-actions">
          <a-button v-if="hasShortcut(row)" size="small" type="link" :disabled="saving || loading" :loading="writingPoint === row.id" :title="actionTitle(row)" @click="connectShortcut(row)">{{ shortcut(row) }}</a-button>
          <PropertyTarget v-if="properties.length && (row.linked.length < properties.length || row.addition)" :api="api" :device="device" :properties="properties" :row="row" :disabled="saving || loading" @pick="choice => commit(() => [choice],row.id)" />
          <span v-if="row.linked.length && row.linked.length === properties.length" class="secondary">{{ t('GatewayBatch.connected') }}</span>
        </div>
        <small v-if="row.hint" class="reason" :title="t('GatewayBatch.'+row.hint)">{{ t('GatewayBatch.'+row.hint) }}</small>
      </template>
      <template #emptyText><a-empty v-if="!loading && !readError" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(terms.length ? 'GatewayBatch.noPoints' : 'GatewayBatch.emptyCollectorPoints')" /></template>
    </j-pro-table>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Empty, message } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import ConditionFilter, { type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import PropertyTarget from './PropertyTarget.vue'
import { pointSearchColumns, useMappingFields } from './search'
import { collectSuggestions, pointPlanner, type Connection, type PointRow } from './pointConnections'
import { errorText, pageQuery, tablePage, type Adapter, type Entry, type MappingWrite, type RunMappingWrite, type TableQuery } from './model'

const props = defineProps<{api:Adapter; device:string; deviceName:string; collector:Entry; properties:Entry[]; canCreate:boolean; saving:boolean; revision:number; runWrite:RunMappingWrite}>()
const { t } = useI18n(), fields = useMappingFields(pointSearchColumns)
const { api, device, collector, deviceName } = props
const planner = computed(()=>pointPlanner(api,device,collector.id,props.properties,props.canCreate,t))
const tableRef = ref<{reload:()=>void}>(), rows = shallowRef<PointRow[]>([]), terms = shallowRef<ConditionFilterTerm[]>([])
const params = computed(()=>({terms:terms.value})), total = ref(0), size = ref(12), loading = ref(false)
const readError = ref(''), writeError = ref(''), progress = ref(''), feedback = ref(''), writingPoint = ref(''), bulkWorking = ref(false)
const columns = computed(()=>[
  {key:'point',title:t('GatewayBatch.edgePoint'),width:'26%',scopedSlots:true},
  {key:'linked',title:t('GatewayBatch.connectedProperties'),width:'28%',scopedSlots:true},
  {key:'actions',title:t('GatewayBatch.connectToProperty'),scopedSlots:true},
])
const label = (p:Entry)=>`${p.name || p.id} (${p.id})`
const hasShortcut = (r:PointRow)=>r.target && (!r.hint || (r.addition && r.hint==='duplicateAttribute')) && r.verdict?.status!=='unchanged'
function shortcut(r:PointRow) {
  return t(r.addition ? 'GatewayBatch.createLinkNamed' : r.verdict?.status==='conflict' ? 'GatewayBatch.replaceLinkNamed' : 'GatewayBatch.linkNamed',{name:r.target!.name || r.target!.id})
}
function actionTitle(r:PointRow) {
  return r.verdict?.status==='conflict' ? `${shortcut(r)} · ${t('GatewayBatch.currentSource')}: ${r.verdict.oldCollectorId} / ${r.verdict.oldPointId}` : shortcut(r)
}
const available = (c:Connection|null):c is Connection => c !== null
const pageSuggestions = computed(()=>{ const items=new Map<string,Connection|null>(); collectSuggestions(items,rows.value); return [...items.values()].filter(available) })
const pageCount = computed(()=>pageSuggestions.value.length)
const pageAdditions = computed(()=>pageSuggestions.value.filter(c=>c.addition).length)
let mounted = true
onBeforeUnmount(()=>{ mounted=false })
watch(()=>props.revision,()=>tableRef.value?.reload())
async function queryPoints(query:TableQuery,{signal}:{signal:AbortSignal}) {
  loading.value=true; readError.value=''; size.value=query.pageSize
  try {
    const part=await api.page('point',pageQuery('point',collector.id,query.pageIndex,query.pageSize,{terms:terms.value,pointConfig:true}))
    const data=signal.aborted ? [] : await planner.value(part.data)
    if (!signal.aborted) {rows.value=data; total.value=part.total}
    return tablePage(data,part.total,query)
  } catch(e) {
    if (!signal.aborted) {rows.value=[]; total.value=0; readError.value=errorText(e,t('GatewayBatch.networkError'))}
    return tablePage([],0,query)
  } finally { if (!signal.aborted) loading.value=false }
}
async function commit(getChoices:(job:MappingWrite)=>Connection[]|Promise<Connection[]>, pointId?:string) {
  if (props.saving || loading.value || writingPoint.value || bulkWorking.value) return
  writeError.value=''; feedback.value=''; writingPoint.value=pointId || ''; bulkWorking.value=!pointId
  try {
    await props.runWrite(device,async job=>{
      let added=0, linked=0
      try {
        const choices=await getChoices(job)
        if (!job.active()) return
        if (!choices.length) {feedback.value=t('GatewayBatch.noRecommendations'); return}
        const additions=choices.flatMap(c=>c.addition ? [c.addition] : [])
        if (additions.length) {
          if (!props.canCreate || !api.addProperties) throw Error(t('GatewayBatch.noModelSave'))
          job.modelChanged=true
          await api.addProperties(device,additions); added=additions.length
        }
        let failure=''
        for (let i=0; job.active() && i<choices.length; i+=200) {
          const part=choices.slice(i,i+200)
          const result=await api.batch(part.map(({pointId,propertyId,expectedCollectorId,expectedPointId})=>({deviceId:device,collectorId:collector.id,pointId,propertyId,expectedCollectorId,expectedPointId})),true)
          for (const r of result) {
            if (r.status==='applied' || r.status==='unchanged') linked++
            else if (!failure) failure=t('GatewayBatch.reason.'+(r.reason || 'changed'))
          }
          if (result.length!==part.length) throw Error(t('GatewayBatch.incomplete'))
          if (choices.length>200) progress.value=t('GatewayBatch.connectProgress',{n:Math.min(i+200,choices.length),total:choices.length})
        }
        if (failure) throw Error(failure)
        if (mounted && job.active()) feedback.value=t(added ? 'GatewayBatch.createdResult' : 'GatewayBatch.savedCount',{added,linked,n:linked})
      } catch(e) {
        const detail=errorText(e,t('GatewayBatch.networkError'))
        const text=added || linked ? `${t('GatewayBatch.createdResult',{added,linked})} · ${detail}` : detail
        if (mounted) writeError.value=text
        else if (job.active()) message.error(`${deviceName} · ${collector.name}: ${text}`)
      }
    })
  } finally { progress.value=''; writingPoint.value=''; bulkWorking.value=false }
}
function connectShortcut(row:PointRow) {
  return commit(()=>[{pointId:row.id,propertyId:row.target!.id,addition:row.addition,
    expectedCollectorId:row.verdict?.oldCollectorId,expectedPointId:row.verdict?.oldPointId}],row.id)
}
function connectBulk(across:boolean) {
  const filter=terms.value, plan=planner.value
  return commit(async job=>{
    if (!across) return pageSuggestions.value
    const choices=new Map<string,Connection|null>()
    for (let page=0;job.active();page++) {
      const part=await api.page('point',pageQuery('point',collector.id,page,200,{terms:filter,pointConfig:true}))
      if (!job.active()) break
      collectSuggestions(choices,await plan(part.data))
      progress.value=t('GatewayBatch.checking',{n:Math.min((page+1)*200,part.total),total:part.total})
      if (!part.data.length || (page+1)*200>=part.total) break
    }
    return [...choices.values()].filter(available)
  })
}
</script>
<style scoped>
.point-plan { display:grid; gap:10px; min-width:0; }
.plan-note { margin:0; min-height:20px; }
.plan-note,.secondary,.point-plan small { color:var(--ant-color-text-secondary,#58677a); }
.tools,.row-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px 10px; min-width:0; }
.tools { justify-content:space-between; }
.point-search { flex:1 1 16rem; max-width:34rem; min-width:0; }
.plan-table { min-width:0; height:auto; }
.point-plan strong,.point-plan small,.linked { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.point-plan strong { font-weight:500; }
.point-plan small { font-size:12px; }
.row-actions .ant-btn-link { height:auto; padding:0; max-width:100%; overflow:hidden; text-overflow:ellipsis; }
.point-plan .reason { white-space:normal; }
</style>
