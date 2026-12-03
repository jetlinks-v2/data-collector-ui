<template>
  <a-select class="target-select" :value="null" :dropdown-match-select-width="320" :dropdown-style="{maxWidth:'calc(100vw - 24px)'}" show-search :filter-option="false" :options="options" :disabled="disabled" :loading="loading"
    :aria-label="t('GatewayBatch.targetFor',{name:row.name})" :placeholder="t(row.linked.length ? 'GatewayBatch.linkAnother' : 'GatewayBatch.pickAttribute')"
    @dropdown-visible-change="open" @search="search" @popup-scroll="more" @select="(_, option) => emit('pick', option.connection)">
    <template #notFoundContent><a-spin v-if="loading" size="small" /><span v-else>{{ error || t('GatewayBatch.noResults') }}</span></template>
  </a-select>
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { bindingsFor, errorText, type Adapter, type Entry } from './model'
import type { Connection, PointRow } from './pointConnections'

const props = defineProps<{api:Adapter; device:string; properties:Entry[]; row:PointRow; disabled:boolean}>()
const emit = defineEmits<{pick:[choice:Connection]}>()
const {t}=useI18n()
interface Option {value:string; label:string; title?:string; connection:Connection}
const options=shallowRef<Option[]>([]), loading=ref(false), error=ref('')
let candidates:Entry[]=[], offset=0, version=0, timer:ReturnType<typeof setTimeout>
function open(visible:boolean) {
  clearTimeout(timer); version++; loading.value=false
  if (visible) filter('')
  else {options.value=[]; candidates=[]}
}
function search(value:string) {
  clearTimeout(timer); version++; options.value=[]; loading.value=true
  timer=setTimeout(()=>filter(value),180)
}
function filter(value:string) {
  const needle=value.trim().toLowerCase(), linked=new Set(props.row.linked.map(p=>p.id))
  const matches=(p:Entry)=>!needle || p.id.toLowerCase().includes(needle) || p.name?.toLowerCase().includes(needle)
  candidates=props.properties.filter(p=>!linked.has(p.id) && matches(p)); offset=0; error.value=''
  const addition=props.row.addition
  options.value=addition && matches(addition) ? [{value:addition.id,label:t('GatewayBatch.createLinkNamed',{name:addition.name}),connection:{pointId:props.row.id,propertyId:addition.id,addition}}] : []
  load()
}
// 下拉只查将要显示的属性。替换提交携带用户在选项里看到的旧来源，不用点击后读到的新来源去覆盖它。
async function load() {
  const run=++version, part=candidates.slice(offset,offset+40)
  if (!part.length) {loading.value=false;return}
  loading.value=true
  try {
    const rows=await bindingsFor(props.api,props.device,part.map(p=>p.id))
    if (run!==version) return
    const bindings=new Map(rows.map(b=>[b.metadataId,b]))
    options.value=[...options.value,...part.map(p=>{
      const old=bindings.get(p.id), name=`${p.name || p.id} (${p.id})`
      return {value:p.id,label:old ? t('GatewayBatch.assignedOption',{name}) : name,
        title:old ? `${t('GatewayBatch.currentSource')}: ${old.collectorId} / ${old.pointId}` : name,
        connection:{pointId:props.row.id,propertyId:p.id,expectedCollectorId:old?.collectorId,expectedPointId:old?.pointId}}
    })]; offset+=part.length
  } catch(e) { if (run===version) {error.value=errorText(e,t('GatewayBatch.networkError')); options.value=[]} }
  finally { if (run===version) loading.value=false }
}
function more(event:Event) {
  const el=event.target as HTMLElement
  if (!loading.value && !error.value && offset<candidates.length && el.scrollHeight-el.scrollTop-el.clientHeight<40) load()
}
onBeforeUnmount(()=>{clearTimeout(timer); version++})
</script>
<style scoped>
.target-select { width:9rem; max-width:100%; }
</style>
