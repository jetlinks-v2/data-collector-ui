<template>
  <section class="guide">
    <div class="guide-columns">
      <aside class="guide-source" :class="{expanded}">
        <header class="source-heading"><h4 class="side-heading"><AIcon type="ApartmentOutlined" />{{ t('GatewayBatch.edgeSources') }}</h4>
          <a-button class="source-toggle" size="small" type="link" :aria-expanded="expanded" @click="expanded=!expanded">{{ t(expanded ? 'GatewayBatch.hideSources' : 'GatewayBatch.findSource') }} <AIcon :type="expanded ? 'UpOutlined' : 'DownOutlined'" /></a-button>
        </header>
        <SourceDirectory :api="api" :scope="scope" :allow-all="allowAll" @select="emit('select',$event)" />
      </aside>
      <section class="guide-target">
        <div class="target-heading">
          <span class="side-heading"><AIcon type="CloudOutlined" />{{ t('GatewayBatch.device') }}</span>
          <strong :title="[deviceName,deviceId].join(' · ')">{{ deviceName || deviceId }}</strong>
          <template v-if="property"><AIcon type="RightOutlined" class="separator" /><span :title="property.id">{{ property.name || property.id }}</span></template>
        </div>
        <div class="source-path"><span>{{ t('GatewayBatch.pointsFrom') }}</span><b v-if="scope.channel" :title="scope.channel.id">{{ scope.channel.name || scope.channel.id }}</b><AIcon v-if="scope.channel && scope.collector" type="RightOutlined" /><b v-if="scope.collector" :title="scope.collector.id">{{ scope.collector.name || scope.collector.id }}</b><b v-if="!scope.collector && !scope.channel">{{ t(allowAll ? 'GatewayBatch.allPoints' : 'GatewayBatch.pickCollector') }}</b></div>
        <slot />
      </section>
    </div>
  </section>
</template>
<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import SourceDirectory from './SourceDirectory.vue';
import type { Adapter, Entry, SourceScope } from './model';
const props = defineProps<{
    api: Adapter;
    scope: SourceScope;
    deviceName?: string;
    deviceId: string;
    property?: Entry;
    allowAll?: boolean;
}>();
const emit = defineEmits<{
    select: [
        scope: SourceScope
    ];
}>();
const { t } = useI18n(), expanded = ref(false);
watch(() => props.scope.collector?.id, id => { if (id) {
    expanded.value = false;
} });
</script>
<style scoped>
.guide { container:source-guide / inline-size; min-width:0; }
.guide-columns { display:grid; grid-template-columns:clamp(15rem,27%,19rem) minmax(0,1fr); align-items:start; gap:20px; }
.guide-source,.guide-target { display:grid; align-content:start; min-width:0; gap:10px; }
.guide-source { padding-inline-end:16px; border-inline-end:1px solid var(--ant-color-border-secondary,#e6eaf0); }
.source-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.source-toggle.ant-btn { display:none; }
.side-heading,.target-heading,.source-path { display:flex; align-items:center; min-width:0; gap:7px; }
.side-heading { margin:0; font-size:14px; font-weight:600; min-height:28px; }
.side-heading .anticon { color:var(--ant-color-primary,#1677ff); }
.target-heading { flex-wrap:wrap; min-height:28px; gap:4px 10px; }
.target-heading .side-heading { color:var(--ant-color-text-secondary,#526174); font-weight:500; }
.target-heading strong { font-weight:600; font-size:16px; }
.target-heading strong,.target-heading span,.source-path b { overflow-wrap:anywhere; }
.separator,.source-path .anticon { font-size:10px; color:var(--ant-color-text-tertiary,#8793a1); }
.source-path { min-height:30px; flex-wrap:wrap; font-size:13px; color:var(--ant-color-text-secondary,#58677a); }
.source-path b { font-weight:500; color:var(--ant-color-text,#263347); }
@container source-guide (max-width:42rem) {
  .guide-columns { grid-template-columns:minmax(0,1fr); gap:12px; }
  .guide-source { padding:0 0 12px; border-inline-end:0; border-bottom:1px solid var(--ant-color-border-secondary,#e6eaf0); }
  .source-toggle.ant-btn { display:inline-flex; align-items:center; }
  .guide-source:not(.expanded) > nav { display:none; }
  .guide-source :deep(.source-list) { max-height:9rem; }
}
</style>
