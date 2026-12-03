<template>
  <JlDrawerShell open :width="880" icon="PlusOutlined" :title="t('GatewayBatch.createFields')" :sub="t('GatewayBatch.createFieldsHint')" @update:open="close">
    <div class="create-context">
      <div class="context-target"><span>{{ t('GatewayBatch.targetDevice') }}</span><strong :title="device">{{ target?.name || device }}</strong></div>
      <div class="context-source">
        <span>{{ t('GatewayBatch.sourceCollector') }}</span>
        <a-popover v-model:open="sourceOpen" trigger="click" placement="bottomLeft">
          <a-button class="source-trigger" :disabled="saving" :aria-expanded="sourceOpen"><span>{{ scope.collector?.name || t('GatewayBatch.pickCollector') }}</span><AIcon type="DownOutlined" /></a-button>
          <template #content><div class="source-menu"><SourceDirectory :api="api" :scope="scope" @select="chooseSource" /></div></template>
        </a-popover>
      </div>
    </div>
    <CreatePointProperties v-if="scope.collector && canCreate" ref="form" :key="scope.collector.id" :api="api" :gateway-id="gatewayId"
      :device="device" :device-name="target?.name || device" :collector="scope.collector" :properties="properties" :saving="saving" :revision="revision" :run-write="runWrite" />
    <a-empty v-else-if="scope.collector" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(api.createWhenInactiveOnly ? 'GatewayBatch.emptyEdge' : 'GatewayBatch.noModelSave')" />
    <a-empty v-else :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(scope.channel ? 'GatewayBatch.pickChannelCollector' : 'GatewayBatch.browseCollector')" />
    <template #foot>
      <StickyActionBar position="inline" :hint="form?.status || t('GatewayBatch.fieldsSelected',{n:form?.selectionCount || 0})">
        <a-button :disabled="saving" @click="close">{{ t('GatewayBatch.cancel') }}</a-button>
        <a-button :disabled="!form?.selectionCount || form?.busy" :loading="form?.submitting === 'create'" @click="form?.submit('create')">{{ t('GatewayBatch.onlyCreate') }}</a-button>
        <a-button type="primary" :disabled="!form?.selectionCount || form?.busy" :loading="form?.submitting === 'bind'" @click="form?.submit('bind')">{{ t('GatewayBatch.createAndBind') }}</a-button>
      </StickyActionBar>
    </template>
  </JlDrawerShell>
</template>
<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import { Empty } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import JlDrawerShell from '@jetlinks-web-core/components/JlDrawerShell/index.vue';
import StickyActionBar from '@jetlinks-web-core/components/StickyActionBar/index.vue';
import { type Adapter, type Entry, type RunMappingWrite, type SourceScope } from './model';
import SourceDirectory from './SourceDirectory.vue';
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
const sourceOpen = ref(!props.initialSource), form = ref<InstanceType<typeof CreatePointProperties>>();
function chooseSource(next: SourceScope) {
    if (next.collector && next.collector.id !== scope.value.collector?.id) {
        sourceOpen.value = false;
    }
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
<style scoped>
.create-context { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.1fr); gap:20px; padding:12px 16px; margin-bottom:4px; border:1px solid var(--ant-color-border-secondary,#e8ebef); border-radius:8px; background:var(--ant-color-fill-quaternary,#fafbfc); }
.context-target,.context-source { display:grid; align-content:start; gap:6px; min-width:0; }
.context-target > span,.context-source > span { font-size:12px; color:var(--ant-color-text-secondary,#667085); }
.context-target strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:14px; font-weight:500; line-height:32px; }
.source-trigger { display:flex; align-items:center; gap:12px; width:100%; }
.source-trigger > span:first-child { flex:1; overflow:hidden; text-overflow:ellipsis; text-align:start; }
.source-trigger > .anticon { color:var(--ant-color-text-tertiary,#8793a1); font-size:12px; }
.source-menu { width:min(22rem,calc(100vw - 64px)); }
.source-menu :deep(.source-list) { max-height:min(36dvh,18rem); }
@media (max-width:640px) {
  .create-context { grid-template-columns:minmax(0,1fr); gap:12px; }
}
</style>
