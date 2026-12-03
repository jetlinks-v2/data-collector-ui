<template>
  <section class="create-points">
    <div class="tools">
      <ConditionFilter class="point-search" :fields="fields" :disabled="saving" :placeholder="t('GatewayBatch.search.point')" @change="filter => changeFilter(filter.terms)" />
      <div class="actions">
        <a-button v-if="total > size" type="link" size="small" :disabled="loading || saving" :loading="scanning" @click="selectScope">{{ t(terms.length ? 'GatewayBatch.selectFilteredFields' : 'GatewayBatch.selectCollectorFields') }}</a-button>
        <a-button v-if="selected.size" type="link" size="small" :disabled="busy" @click="selected = new Map()">{{ t('GatewayBatch.clearFieldSelection') }}</a-button>
      </div>
    </div>
    <a-alert v-if="readError || actionError" type="error" show-icon :message="actionError || readError">
      <template v-if="readError" #action><a-button type="link" size="small" @click="tableRef?.reload()">{{ t('GatewayBatch.retry') }}</a-button></template>
    </a-alert>
    <j-pro-table ref="tableRef" class="plan-table" mode="TABLE" row-key="key" size="small" table-layout="fixed" :columns="columns" :request="queryPoints" :params="params"
      :body-style="{padding:0}" :alert-show="false" :scroll="{x:false,y:'min(51dvh,32rem)'}">
      <template #headerCell="{column}">
        <a-checkbox v-if="column.key === 'select'" :aria-label="t('GatewayBatch.selectPageFields')" :title="t('GatewayBatch.selectPageFields')"
          :checked="!!pageChoices.length && pageSelected === pageChoices.length" :indeterminate="pageSelected > 0 && pageSelected < pageChoices.length" :disabled="busy || !pageChoices.length" @change="togglePage($event.target.checked)" />
        <template v-else>{{ column.title }}</template>
      </template>
      <template #select="{row}"><a-checkbox v-if="row.field" :aria-label="t('GatewayBatch.chooseField',{name:row.field.name,id:row.field.id})" :checked="selected.get(row.field.id)?.pointId === row.id"
        :disabled="busy" @change="toggleRow(row,$event.target.checked)" /></template>
      <template #point="{row}"><strong :title="row.name">{{ row.name || row.id }}</strong><small :title="row.pointKey || row.id">{{ row.pointKey || row.id }}</small></template>
      <template #field="{row}">
        <template v-if="row.field">
          <strong :title="row.field.name">{{ row.field.name }}</strong><small :title="row.field.id">{{ row.field.id }}</small>
          <small v-if="taken(row) || pageFields.get(row.field.id) === null" class="reason">{{ t(taken(row) ? 'GatewayBatch.fieldIdSelected' : 'GatewayBatch.chooseOneField') }}</small>
        </template>
        <span v-else class="secondary">{{ unavailable(row) }}</span>
      </template>
      <template #type="{row}"><a-tag v-if="row.field" class="type-tag">{{ row.field.valueType.type }}</a-tag><span v-else class="secondary">—</span></template>
      <template #emptyText><a-empty v-if="!loading && !readError" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(terms.length ? 'GatewayBatch.noPoints' : 'GatewayBatch.emptyCollectorPoints')" /></template>
    </j-pro-table>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Empty, message } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import ConditionFilter, { type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter';
import { pointSearchColumns, useMappingFields } from './search';
import { applyConnections, pointPages, propertyPlanner, type PropertyRow } from './pointConnections';
import { errorText, pageQuery, tablePage, type Adapter, type DeviceProperty, type Entry, type RunMappingWrite, type TableQuery } from './model';
const props = defineProps<{
    api: Adapter;
    gatewayId: string;
    device: string;
    deviceName: string;
    collector: Entry;
    properties: Entry[];
    saving: boolean;
    revision: number;
    runWrite: RunMappingWrite;
}>();
const { api, device, deviceName, collector } = props, { t } = useI18n(), fields = useMappingFields(pointSearchColumns);
const planner = computed(() => propertyPlanner(api, device, collector.id, props.properties, t, props.gatewayId));
const terms = shallowRef<ConditionFilterTerm[]>([]), params = computed(() => ({ terms: terms.value }));
const tableRef = ref<{
    reload: () => void;
}>(), rows = shallowRef<PropertyRow[]>([]), total = ref(0), size = ref(12);
const loading = ref(false), scanning = ref(false), submitting = ref<'create' | 'bind'>(), status = ref(''), readError = ref(''), actionError = ref('');
const busy = computed(() => loading.value || scanning.value || !!submitting.value || props.saving);
const columns = computed(() => [
    { key: 'select', width: 40, scopedSlots: true }, { key: 'point', title: t('GatewayBatch.sourcePoint'), scopedSlots: true },
    { key: 'field', title: t('GatewayBatch.attribute'), scopedSlots: true },
    { key: 'type', title: t('GatewayBatch.propertyType'), width: 100, scopedSlots: true },
]);
interface Choice {
    pointId: string;
    field: DeviceProperty;
}
const selected = shallowRef(new Map<string, Choice>());
const selectionCount = computed(() => selected.value.size);
defineExpose({ selectionCount, busy, submitting, status, submit });
function collectFields(map: Map<string, Choice | null>, items: PropertyRow[]) {
    for (const { id, field } of items)
        if (field) {
            map.set(field.id, map.has(field.id) ? null : { pointId: id, field });
        }
    return map;
}
const pageFields = computed(() => collectFields(new Map<string, Choice | null>(), rows.value));
const pageChoices = computed(() => rows.value.flatMap(({ id, field }) => {
    const choice = field && (selected.value.get(field.id) || pageFields.value.get(field.id));
    return choice?.pointId === id ? [choice] : [];
}));
const pageSelected = computed(() => pageChoices.value.filter(c => selected.value.has(c.field.id)).length);
function taken(r: PropertyRow) { const other = r.field && selected.value.get(r.field.id); return !!other && other.pointId !== r.id; }
function unavailable(r: PropertyRow) {
    if (r.linked.length || r.target) {
        return t('GatewayBatch.fieldExists', { name: r.linked.length ? r.linked.map(p => p.name || p.id).join('、') : r.target!.name || r.target!.id });
    }
    return t('GatewayBatch.' + (r.hint === 'ambiguousAttribute' ? 'fieldNameExists' : r.hint));
}
function toggleRow(row: PropertyRow, on: boolean) {
    if (!row.field) {
        return;
    }
    const next = new Map(selected.value);
    if (on) {
        next.set(row.field.id, { pointId: row.id, field: row.field });
    }
    else {
        next.delete(row.field.id);
    }
    selected.value = next;
}
function togglePage(on: boolean) {
    const next = new Map(selected.value);
    for (const c of pageChoices.value) {
        if (on) {
            next.set(c.field.id, c);
        }
        else {
            next.delete(c.field.id);
        }
    }
    selected.value = next;
}
let version = 0, mounted = true;
function cancelScan() { version++; scanning.value = false; status.value = ''; }
function changeFilter(next: ConditionFilterTerm[]) { cancelScan(); terms.value = next; actionError.value = ''; }
onBeforeUnmount(() => { mounted = false; version++; });
watch(() => props.revision, () => {
    cancelScan();
    if (selected.value.size) {
        const ids = new Set(props.properties.map(p => p.id));
        selected.value = new Map([...selected.value].filter(([id]) => !ids.has(id)));
    }
    tableRef.value?.reload();
});
async function queryPoints(query: TableQuery, { signal }: {
    signal: AbortSignal;
}) {
    loading.value = true;
    readError.value = '';
    size.value = query.pageSize;
    try {
        const part = await api.page('point', pageQuery('point', collector.id, query.pageIndex, query.pageSize, { terms: terms.value, pointConfig: true }));
        const data = signal.aborted ? [] : await planner.value(part.data);
        if (!signal.aborted) {
            rows.value = data;
            total.value = part.total;
        }
        return tablePage(data, part.total, query);
    }
    catch (e) {
        if (!signal.aborted) {
            rows.value = [];
            total.value = 0;
            readError.value = errorText(e, t('GatewayBatch.networkError'));
        }
        return tablePage([], 0, query);
    }
    finally {
        if (!signal.aborted) {
            loading.value = false;
        }
    }
}
async function selectScope() {
    if (busy.value) {
        return;
    }
    const run = ++version, plan = planner.value, all = new Map<string, Choice | null>();
    let checked = 0;
    scanning.value = true;
    actionError.value = '';
    try {
        for await (const part of pointPages(api, collector.id, terms.value, true)) {
            if (run !== version) {
                return;
            }
            const data = await plan(part.data);
            if (run !== version) {
                return;
            }
            collectFields(all, data);
            checked += data.length;
            status.value = t('GatewayBatch.checking', { n: checked, total: part.total });
        }
        // 跨页或跨筛选追加选择，不覆盖手选来源，也不替重复标识选点。
        const picks = new Map(selected.value);
        for (const [id, c] of all)
            if (c && !picks.has(id)) {
                picks.set(id, c);
            }
        if (picks.size === selected.value.size) {
            message.info(t('GatewayBatch.noFieldsToSelect'));
        }
        selected.value = picks;
    }
    catch (e) {
        if (run === version) {
            actionError.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (run === version) {
            scanning.value = false;
            status.value = '';
        }
    }
}
async function submit(mode: 'create' | 'bind') {
    if (busy.value || !selected.value.size) {
        return;
    }
    const picks = [...selected.value.values()];
    actionError.value = '';
    submitting.value = mode;
    try {
        await props.runWrite(device, async (job) => {
            let created = 0, linked = 0;
            try {
                if (!api.addProperties) {
                    throw Error(t('GatewayBatch.noModelSave'));
                }
                job.modelChanged = true;
                await api.addProperties(device, picks.map(c => c.field));
                created = picks.length;
                if (mounted) {
                    selected.value = new Map();
                }
                if (mode === 'bind') {
                    const choices = picks.map(c => ({ pointId: c.pointId, propertyId: c.field.id }));
                    let failure = '';
                    await applyConnections(api, device, collector.id, choices, job.active, t, (results, processed) => {
                        for (const r of results) {
                            if (r.status === 'applied') {
                                linked++;
                            }
                            else if (!failure) {
                                failure = t(r.reason ? 'GatewayBatch.reason.' + r.reason : 'GatewayBatch.incomplete');
                            }
                        }
                        if (choices.length > 200) {
                            status.value = t('GatewayBatch.connectProgress', { n: processed, total: choices.length });
                        }
                    });
                    if (failure) {
                        throw Error(failure);
                    }
                }
                if (job.active()) {
                    message.success(t(mode === 'create' ? 'GatewayBatch.onlyCreated' : 'GatewayBatch.createdResult', { added: created, linked }));
                }
            }
            catch (e) {
                const detail = errorText(e, t('GatewayBatch.networkError'));
                const text = created ? t('GatewayBatch.createdWithUnbound', { added: created, linked }) + ' · ' + detail : detail;
                if (mounted) {
                    actionError.value = text;
                }
                else if (job.active()) {
                    message.error(deviceName + ' · ' + collector.name + ': ' + text);
                }
            }
        });
    }
    finally {
        submitting.value = undefined;
        status.value = '';
    }
}
</script>
<style scoped>
.create-points { display:grid; align-content:start; gap:12px; min-width:0; }
.tools,.actions { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; min-width:0; }
.tools { justify-content:space-between; min-height:32px; }
.plan-table { min-width:0; height:auto; }
.point-search { flex:1 1 16rem; min-width:0; }
.secondary,small { color:var(--ant-color-text-secondary,#667085); }
.plan-table :deep(.ant-table.ant-table-small .ant-table-tbody > tr > td) { padding:10px 12px; }
.plan-table :deep(.ant-table.ant-table-small .ant-table-thead > tr > th) { padding:8px 12px; }
.type-tag { margin:0; color:var(--ant-color-text-secondary,#667085); background:var(--ant-color-fill-quaternary,#fafbfc); }
strong,small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
strong { font-weight:500; }
small { font-size:12px; }
.reason { white-space:normal; }
</style>
