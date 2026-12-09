<template>
  <section v-if="part === 'detail'" :id="`cw-packet-${point.id}`" class="cw-packet-detail" :aria-label="`${point.name} · ${$t('collectorPointView.detail')}`" @keydown.esc.stop.prevent="$emit('close')">
    <header><strong>{{ $t('collectorPointView.detail') }}</strong><a-radio-group :value="mode" size="small" :aria-label="$t('collectorValue.view')" @update:value="$emit('mode', $event)"><a-radio-button v-for="m in ['bytes','bits','value']" :key="m" :value="m">{{ $t(`collectorValue.${m}`) }}</a-radio-button></a-radio-group><a-button type="text" size="small" @click="$emit('close')">{{ $t('collectorWorkspace.collapse') }}</a-button></header>
    <template v-if="mode === 'value'"><PointValueGrid v-if="Array.isArray(value) && value.length" :values="value" mode="value" :compact="booleans"/><pre v-else>{{ formatPointValue(value, emptyText) }}</pre></template>
    <PointValueGrid v-else-if="bytes?.length" :values="bytes" :mode="mode || 'bytes'" />
    <span v-else class="cw-sample-empty">{{ bytes ? '0 B' : $t(point.latest ? 'collectorValue.noRaw' : 'collectorPointView.noSample') }}</span>
    <footer><span v-if="bytes">{{ $t('collectorValue.rawBytes', {count: size}) }}<template v-if="mode === 'bits'"> · b7 → b0</template><template v-if="size > bytes.length"> · {{ $t('collectorValue.previewLimit',{count:bytes.length}) }}</template></span><time v-if="point.latest?.timestamp">{{ dayjs(point.latest.timestamp).format('HH:mm:ss') }}</time></footer>
  </section>
  <div v-else class="cw-point-sample" :class="'cw-sample-'+part" @click.stop>
    <small v-if="label" class="cw-sample-label">{{ $t(part === 'bytes' ? 'collectorPointView.raw' : last ? 'collectorPointView.last' : 'collectorPointView.parsed') }}</small>
    <div class="cw-sample-line">
      <PointValueStrip v-if="part==='value' && Array.isArray(value) && value.length" :value="value" :compact="booleans" />
      <button type="button" :id="`cw-${part}-${point.id}`" :aria-label="`${point.name} · ${$t(part==='bytes'?'collectorPointView.raw':'collectorPointView.parsed')} · ${summary}`" :aria-expanded="expanded" :aria-controls="expanded ? `cw-packet-${point.id}` : undefined" :title="$t('collectorValue.inspect')" :class="{'cw-sample-missing':part==='bytes' ? !bytes?.length : value==null}" @click="$emit('inspect',part==='bytes'?'bytes':'value')"><b>{{ summary }}</b><small v-if="part==='bytes' && bytes && size>4">+{{ size-4 }} B</small><AIcon :type="expanded?'UpOutlined':'DownOutlined'" /></button>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import dayjs from 'dayjs'
import { useI18n } from 'vue-i18n'
import { objectDisplayState, stateValue, type PointRow } from '../../../../types/workspace'
import { pointRawBytes } from '../../../../utils/pointValueView'
import { formatPointValue } from '../../../../utils/pointValue'
import PointValueGrid from './PointValueGrid.vue'
import PointValueStrip from './PointValueStrip.vue'
const props=defineProps<{point:PointRow;part:'bytes'|'value'|'detail';mode?:string;expanded?:boolean;label?:boolean;emptyText:string}>()
defineEmits<{inspect:[mode:'bytes'|'value'];mode:[mode:string];close:[]}>()
const {t}=useI18n()
const bytes=computed(()=>pointRawBytes(props.point.latest?.hex))
const size=computed(()=>props.point.latest?.rawByteLength ?? bytes.value?.length ?? 0)
const value=computed(()=>{const s=props.point.latest;return s && ('parsedData' in s ? s.parsedData : s.parseData)})
const booleans=computed(()=>Array.isArray(value.value) && value.value.every(v=>typeof v==='boolean'))
const last=computed(()=>!!props.point.latest && ['disabled','paused','stopped','collectionError','open','retrying','unavailable'].includes(stateValue(objectDisplayState(props.point))))
const summary=computed(()=>{
  if(props.part==='bytes')return bytes.value?.length ? bytes.value.slice(0,4).map(b=>b.toString(16).padStart(2,'0').toUpperCase()).join(' ') : bytes.value ? '0 B' : t(props.point.latest?'collectorPointView.noBytes':'collectorPointView.noSample')
  if(Array.isArray(value.value))return t('collectorValue.elements',{count:value.value.length})
  return formatPointValue(value.value,props.emptyText)+(value.value!=null && props.point.unit?' '+props.point.unit:'')
})
</script>
