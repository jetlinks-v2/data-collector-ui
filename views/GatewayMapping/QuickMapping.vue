<template>
  <section class="quick-mapping">
    <header class="batch-heading">
      <div>
        <h3>{{ t(mode === 'bind' ? 'GatewayBatch.quickBind' : 'GatewayBatch.createFields') }}</h3>
        <p>{{ t(mode === 'bind' ? 'GatewayBatch.quickBindHint' : 'GatewayBatch.createFieldsHint') }}</p>
      </div>
      <div class="guide-actions">
        <a-button v-if="mode === 'bind' && canCreate" type="link" @click="emit('update:mode','create')">{{ t('GatewayBatch.createFields') }}</a-button>
        <a-button v-if="mode === 'create' && properties.length" type="link" @click="emit('update:mode','bind')">{{ t('GatewayBatch.quickBind') }}</a-button>
        <a-button @click="emit('back')"><template #icon><AIcon type="ArrowLeftOutlined" /></template>{{ t('GatewayBatch.backToLinks') }}</a-button>
      </div>
    </header>
    <MappingGuide :api="api" :scope="scope" :device-name="target?.name" :device-id="device" @select="chooseSource">
      <component v-if="scope.collector && (mode === 'bind' || canCreate)" :is="mode === 'bind' ? FromPoints : CreatePointProperties" :key="scope.collector.id"
        :api="api" :gateway-id="gatewayId" :device="device" :device-name="target?.name || device" :collector="scope.collector" :properties="properties" :saving="saving" :revision="revision" :run-write="runWrite" />
      <a-empty v-else-if="scope.collector" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(api.createWhenInactiveOnly ? 'GatewayBatch.emptyEdge' : 'GatewayBatch.noModelSave')" />
      <a-empty v-else :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(scope.channel ? 'GatewayBatch.pickChannelCollector' : 'GatewayBatch.browseCollector')" />
    </MappingGuide>
  </section>
</template>
<script setup lang="ts">
import { shallowRef } from 'vue';
import { Empty } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import { type Adapter, type Entry, type RunMappingWrite, type SourceScope } from './model';
import MappingGuide from './MappingGuide.vue';
import FromPoints from './FromPoints.vue';
import CreatePointProperties from './CreatePointProperties.vue';
const props = defineProps<{
    mode: 'bind' | 'create';
    api: Adapter;
    gatewayId: string;
    device: string;
    target?: Entry;
    initialSource?: Entry;
    canCreate: boolean;
    properties: Entry[];
    saving: boolean;
    revision: number;
    runWrite: RunMappingWrite;
}>();
const emit = defineEmits<{
    'update:mode': [
        mode: 'bind' | 'create'
    ];
    back: [
    ];
    source: [
        entry: Entry
    ];
}>();
const { t } = useI18n();
const scope = shallowRef<SourceScope>({ collector: props.initialSource });
function chooseSource(next: SourceScope) {
    scope.value = next;
    if (next.collector) {
        emit('source', next.collector);
    }
}
</script>
<style scoped>
.quick-mapping { display:grid; align-content:start; gap:14px; min-width:0; }
.batch-heading { display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px 16px; border-bottom:1px solid var(--ant-color-border-secondary,#e6eaf0); padding-bottom:10px; }
.guide-actions { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; }
.batch-heading p { margin:4px 0 0; color:var(--ant-color-text-secondary,#58677a); font-size:13px; }
.batch-heading h3 { margin:0; font-size:16px; font-weight:600; }
</style>
