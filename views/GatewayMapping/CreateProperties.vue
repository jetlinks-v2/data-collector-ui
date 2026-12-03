<template>
  <JlDrawerShell open :width="960" :title="t('GatewayBatch.createFields')" :sub="t('GatewayBatch.createFieldsHint')" @update:open="close">
    <MappingGuide :api="api" :scope="scope" :device-name="target?.name" :device-id="device" @select="chooseSource">
      <CreatePointProperties v-if="scope.collector && canCreate" :key="scope.collector.id" :api="api" :gateway-id="gatewayId"
        :device="device" :device-name="target?.name || device" :collector="scope.collector" :properties="properties" :saving="saving" :revision="revision" :run-write="runWrite" />
      <a-empty v-else-if="scope.collector" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(api.createWhenInactiveOnly ? 'GatewayBatch.emptyEdge' : 'GatewayBatch.noModelSave')" />
      <a-empty v-else :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(scope.channel ? 'GatewayBatch.pickChannelCollector' : 'GatewayBatch.browseCollector')" />
    </MappingGuide>
    <template #foot><a-button :disabled="saving" @click="close">{{ t('GatewayBatch.closePicker') }}</a-button></template>
  </JlDrawerShell>
</template>
<script setup lang="ts">
import { shallowRef } from 'vue';
import { Empty } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import JlDrawerShell from '@jetlinks-web-core/components/JlDrawerShell/index.vue';
import { type Adapter, type Entry, type RunMappingWrite, type SourceScope } from './model';
import MappingGuide from './MappingGuide.vue';
import CreatePointProperties from './CreatePointProperties.vue';
const props = defineProps<{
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
    close: [];
    source: [entry: Entry];
}>();
const { t } = useI18n();
const scope = shallowRef<SourceScope>({ collector: props.initialSource });
function chooseSource(next: SourceScope) {
    scope.value = next;
    if (next.collector) {
        emit('source', next.collector);
    }
}
function close() {
    if (!props.saving) {
        emit('close');
    }
}
</script>
