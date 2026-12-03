<template>
  <section class="quick-mapping">
    <header class="batch-heading"><h3>{{ t('GatewayBatch.auto') }}</h3><a-button @click="emit('back')"><template #icon><AIcon type="ArrowLeftOutlined" /></template>{{ t('GatewayBatch.backToLinks') }}</a-button></header>
    <MappingGuide :api="api" :scope="scope" :device-name="target?.name" :device-id="device" @select="chooseSource">
      <FromPoints v-if="scope.collector" :key="scope.collector.id" :api="api" :device="device" :device-name="target?.name || device" :collector="scope.collector" :properties="properties" :can-create="canCreate"
        :saving="saving" :revision="revision" :run-write="runWrite" />
      <a-empty v-else :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(scope.channel ? 'GatewayBatch.pickChannelCollector' : 'GatewayBatch.browseCollector')" />
    </MappingGuide>
  </section>
</template>
<script setup lang="ts">
import { shallowRef } from 'vue'
import { Empty } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import { type Adapter, type Entry, type RunMappingWrite, type SourceScope } from './model'
import MappingGuide from './MappingGuide.vue'
import FromPoints from './FromPoints.vue'

const props = defineProps<{ api:Adapter; device:string; target?:Entry; initialSource?:Entry; canCreate:boolean; properties:Entry[]; saving:boolean; revision:number; runWrite:RunMappingWrite }>()
const emit = defineEmits<{ back:[]; source:[entry:Entry] }>()
const { t } = useI18n()
const scope = shallowRef<SourceScope>({collector:props.initialSource})
function chooseSource(next:SourceScope) {
  scope.value = next
  if (next.collector) emit('source',next.collector)
}
</script>
<style scoped>
.quick-mapping { display:grid; align-content:start; gap:14px; min-width:0; }
.batch-heading { display:flex; justify-content:space-between; align-items:center; gap:8px; border-bottom:1px solid var(--ant-color-border-secondary,#e6eaf0); padding-bottom:10px; }
.batch-heading h3 { margin:0; font-size:16px; font-weight:600; }
</style>
