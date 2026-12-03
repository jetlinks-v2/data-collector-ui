<template>
  <component :is="inline ? 'section' : Modal" v-bind="inline ? {} : {open:true, centered:true, title, width:'min(62rem, calc(100vw - 24px))', footer:null, maskClosable:false}" @cancel="emit('close')">
    <div class="point-picker">
      <MappingGuide :api="api" :scope="scope" :device-name="deviceName" :device-id="deviceId" :property="property" allow-all @select="next => scope = next">
        <ConditionFilter :fields="fields" :placeholder="t('GatewayBatch.search.point')" @change="filter => terms = filter.terms" />
        <a-alert v-if="error" type="error" show-icon :message="error" />
        <j-pro-table mode="TABLE" row-key="key" size="small" table-layout="fixed" class="point-catalog-table" :columns="columns" :request="queryPoints" :params="params" :custom-row="pointRow"
          :body-style="{padding:0}" :alert-show="false" :scroll="{x:false, y:'clamp(7rem,30dvh,18rem)'}">
          <template #point="{row}"><div class="point-title">
            <a-button type="link" size="small" :disabled="pending || !!saving || isCurrent(row)" :loading="saving === row.id" @click.stop="selectRow(row)">{{ row.name || row.id }}</a-button>
            <a-tag v-if="isCurrent(row)">{{ t(inline ? 'GatewayBatch.fileSource' : draft ? 'GatewayBatch.selectedPoint' : 'GatewayBatch.connected') }}</a-tag>
          </div><small v-if="!scope.collector" :title="row.id">{{ row.pointKey || row.id }}</small></template>
          <template #code="{row}"><span class="code" :title="row.id">{{ row.pointKey || row.id }}</span></template>
          <template #source="{row}"><strong :title="row.collectorId">{{ collectorLabels.get(row.collectorId) || row.collectorId }}</strong><small v-if="!scope.channel" :title="row.channelId">{{ channelLabels.get(row.channelId) || row.channelId }}</small></template>
          <template #emptyText><a-empty v-if="!pending" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t('GatewayBatch.noResults')" /></template>
        </j-pro-table>
      </MappingGuide>
      <footer class="picker-footer">
        <div class="decision" aria-live="polite">
          <div v-if="current"><span>{{ t(inline ? 'GatewayBatch.fileSource' : draft ? 'GatewayBatch.selectedPoint' : 'GatewayBatch.currentSource') }}</span><strong :title="current.collectorId + ' / ' + current.pointId">{{ [current.collectorName || current.collectorId, current.pointName || current.pointId].join(' / ') }}</strong></div>
          <span>{{ t(inline ? 'GatewayBatch.pickPreviewPoint' : draft ? 'GatewayBatch.pickDraftPoint' : 'GatewayBatch.pickLivePoint') }}</span>
        </div>
        <a-button @click="emit('close')">{{ t(inline ? 'GatewayBatch.backList' : 'GatewayBatch.closePicker') }}</a-button>
      </footer>
    </div>
  </component>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import { Empty, Modal } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import ConditionFilter, { type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter';
import { pointSearchColumns, useMappingFields } from './search';
import MappingGuide from './MappingGuide.vue';
import { catalogLabels, directoryEntries, errorText, pageQuery, tablePage, type TableQuery, type Adapter, type Entry, type SourceScope } from './model';
const props = defineProps<{
    inline?: boolean;
    draft?: boolean;
    api: Adapter;
    title: string;
    deviceId: string;
    deviceName?: string;
    property: Entry;
    collector?: Entry;
    current?: {
        pointId: string;
        collectorId: string;
        pointName?: string;
        collectorName?: string;
    };
    onSelect?: (point: Entry, source: Entry) => Promise<void>;
}>();
const emit = defineEmits<{
    'update:value': [
        point: Entry,
        source: Entry
    ];
    close: [
    ];
}>();
const { t } = useI18n(), saving = ref(''), pending = ref(false), error = ref('');
const terms = shallowRef<ConditionFilterTerm[]>([]), scope = shallowRef<SourceScope>({ collector: props.collector });
const collectors = shallowRef<Entry[]>([]), channels = shallowRef<Entry[]>([]);
const collectorLabels = computed(() => catalogLabels(collectors.value)), channelLabels = computed(() => catalogLabels(channels.value));
const fields = useMappingFields(pointSearchColumns);
const params = computed(() => ({ collectorId: scope.value.collector?.id, channelId: scope.value.collector ? undefined : scope.value.channel?.id, terms: terms.value }));
const columns = computed(() => [
    { key: 'point', title: t('GatewayBatch.edgePoint'), scopedSlots: true },
    ...(!scope.value.collector ? [{ key: 'source', title: t('GatewayBatch.collector'), scopedSlots: true }] : [{ key: 'code', title: t('GatewayBatch.column.pointKey'), scopedSlots: true, ellipsis: true }]),
]);
async function queryPoints(query: TableQuery, { signal }: {
    signal: AbortSignal;
}) {
    const { collectorId, channelId, terms } = params.value;
    pending.value = true;
    error.value = '';
    try {
        const { data, total } = await props.api.page('point', pageQuery('point', collectorId || '', query.pageIndex, query.pageSize, { channelId, terms }));
        if (!collectorId && !signal.aborted) {
            const [sources, paths] = await Promise.all([directoryEntries(props.api, 'collector', data.map(p => p.collectorId)), channelId ? [] : directoryEntries(props.api, 'channel', data.map(p => p.channelId))]);
            if (!signal.aborted) {
                collectors.value = sources;
                channels.value = paths;
            }
        }
        return tablePage(data, total, query);
    }
    catch (e) {
        if (!signal.aborted) {
            error.value = errorText(e, t('GatewayBatch.networkError'));
        }
        return tablePage([], 0, query);
    }
    finally {
        if (!signal.aborted) {
            pending.value = false;
        }
    }
}
function isCurrent(row: Entry) { return props.current?.pointId === row.id && props.current?.collectorId === row.collectorId; }
async function selectRow(row: Entry) {
    if (pending.value || saving.value || !row.collectorId || isCurrent(row)) {
        return;
    }
    const collector = scope.value.collector || collectors.value.find(c => c.id === row.collectorId) || { id: row.collectorId, name: row.collectorId, channelId: row.channelId };
    // 文件内选点更新预览行；其他入口由调用方决定暂存或保存。
    if (props.inline) {
        emit('update:value', row, collector);
        return;
    }
    saving.value = row.id;
    error.value = '';
    try {
        await props.onSelect!(row, collector);
        emit('close');
    }
    catch (e) {
        error.value = errorText(e, t('GatewayBatch.networkError'));
    }
    finally {
        saving.value = '';
    }
}
function pointRow({ row }: {
    row: Entry;
}) { return { onClick: () => selectRow(row), class: isCurrent(row) ? 'picked-point' : '' }; }
</script>
<style scoped>
.point-picker { display:grid; gap:14px; min-width:0; }
.point-catalog-table { min-width:0; height:auto; }
.point-catalog-table :deep(.ant-table-tbody > tr) { cursor:pointer; }
.point-catalog-table :deep(.ant-table-tbody > tr > td) { height:44px; padding:4px 8px; }
.point-catalog-table :deep(.ant-table-body) { overflow-y:auto !important; }
.point-catalog-table :deep(.picked-point > td) { background:var(--ant-color-primary-bg,#eaf3ff); }
.point-title .ant-btn { padding:0; max-width:100%; overflow:hidden; text-overflow:ellipsis; }
.point-title,.picker-footer,.decision > div { display:flex; align-items:center; gap:6px; }
.point-catalog-table small,.point-catalog-table td strong { display:block; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.code,.point-catalog-table small,.decision span { font-size:12px; color:var(--ant-color-text-secondary,#58677a); }
.picker-footer { justify-content:space-between; flex-wrap:wrap; gap:10px; border-top:1px solid var(--ant-color-border-secondary,#e6eaf0); padding-top:12px; }
.decision { display:grid; gap:3px; min-width:0; }
.decision span { flex:none; }
.decision strong { font-weight:500; overflow-wrap:anywhere; }
</style>
