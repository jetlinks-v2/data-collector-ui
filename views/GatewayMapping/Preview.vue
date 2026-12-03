<template>
  <a-modal open centered :width="pickRow ? 'min(62rem, calc(100vw - 24px))' : 'min(54rem, calc(100vw - 24px))'" :title="pickRow ? t('GatewayBatch.pickPointFor',{name:attr(pickRow)}) : editing ? t('GatewayBatch.editTarget') : title" :closable="!saving" :keyboard="!saving" :mask-closable="false" @cancel="back">
    <CatalogSelect v-if="pickRow" inline :api="api" :device-id="pickRow.data.deviceId" :device-name="deviceName(pickRow)" :property="{id:pickRow.data.propertyId,name:attr(pickRow)}"
      :collector="rowSource(pickRow)" :current="fileSource(pickRow)" :title="t('GatewayBatch.point')" @close="pickRow=undefined" @update:value="chooseInList" />
    <template v-else-if="editing"><div class="target-form"><label v-if="!locked">{{ t('GatewayBatch.device') }}<CatalogField :value="editDevice" kind="device" :api="api" :gateway-id="gatewayId" :placeholder="t('GatewayBatch.pickDevice')" @update:value="setEditDevice" /></label>
        <label>{{ t('GatewayBatch.attribute') }}<a-select v-model:value="editProperty" show-search :aria-label="t('GatewayBatch.attribute')" :placeholder="t('GatewayBatch.pickAttribute')" :disabled="!editDevice || fetchingModel" :loading="fetchingModel" :options="editOptions" :filter-option="filterProperty" /></label></div></template>
    <div v-show="!pickRow && !editing" class="choices">
      <div v-if="items.length > 12 || progress" class="list-tools">
        <ConditionFilter v-if="items.length > 12" v-model="filterDraft" class="preview-search" :fields="fields" :disabled="busy"
          :placeholder="t('GatewayBatch.searchChoices')" @change="applyFilter" />
        <span v-if="progress" class="secondary" aria-live="polite">{{ progress }}</span>
      </div>
      <a-alert v-if="error" show-icon type="error" :message="error"><template #action><a-button type="link" size="small" :disabled="busy" @click="retry">{{ t('GatewayBatch.retry') }}</a-button></template></a-alert>
      <j-pro-table class="table-frame" mode="TABLE" row-key="key" size="small" table-layout="fixed" :columns="columns" :request="queryPreview" :params="tableParams"
        :body-style="{padding:0}" :pagination="{disabled:busy}" :alert-show="false" :loading="busy && checkingRow === undefined" :scroll="{x:false,y:'min(43dvh,25rem)'}">
        <template #headerCell="{column}"><template v-if="column.key==='selected'"><a-checkbox v-if="selectable.length" :checked="allChecked" :indeterminate="someChecked && !allChecked" :disabled="busy || !!error" :aria-label="t('GatewayBatch.selectAll')" :title="t('GatewayBatch.selectAll')" @change="toggleAll($event.target.checked)" /></template><template v-else>{{ column.title }}<span v-if="column.key==='attribute'" class="mobile-label"> / {{ t('GatewayBatch.dataPoint') }}</span></template></template>
        <template #selected="{row:r}"><a-checkbox v-if="eligible(r)" :checked="r.checked" :disabled="busy || !!error" :aria-label="t('GatewayBatch.chooseRow', {name: attr(r), n:r.data.line || r.key + 1})" @change="toggle(r, $event.target.checked)" /></template>
        <template #attribute="{row:r}">
          <div class="cell-line"><span class="name" :title="r.data.propertyId">{{ attr(r) }}</span>
            <a-button type="link" size="small" class="edit-target" :disabled="busy || !!error" :aria-label="t('GatewayBatch.editTarget')" :title="t('GatewayBatch.editTarget')" @click="edit(r)"><AIcon type="EditOutlined" /></a-button></div>
          <small :title="r.data.deviceId">{{ t('GatewayBatch.fileLine', {n:r.data.line}) + (locked ? '' : ' · ' + deviceName(r)) }}</small>
        </template>
        <template #point="{row:r}">
          <div class="point-cell"><div class="point-info"><span class="name">{{ pointLabel(r) || '—' }}</span><small>{{ detail(r) }}</small></div><a-button type="link" size="small" :disabled="busy" @click="pickRow=r">{{ t(pointLabel(r) ? 'GatewayBatch.change' : 'GatewayBatch.pickPoint') }}</a-button></div>
        </template>
        <template #emptyText><a-empty :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t('GatewayBatch.noResults')" /></template>
      </j-pro-table>
    </div>
    <template #footer><div v-if="editing" class="actions"><a-button @click="editing=undefined">{{ t('GatewayBatch.backList') }}</a-button><a-button type="primary" :disabled="!editProperty || fetchingModel" @click="useTarget">{{ t('GatewayBatch.useTarget') }}</a-button></div><div v-else-if="!pickRow" class="actions">
      <div class="summary"><a-button type="link" :disabled="busy" :aria-label="t('GatewayBatch.exportResult')" :title="t('GatewayBatch.exportResult')" @click="download"><template #icon><AIcon type="DownloadOutlined" /></template><span class="export-label">{{ t('GatewayBatch.exportResult') }}</span></a-button>
      </div>
      <a-button :disabled="saving" @click="emit('close',true)">{{ t(selected.length ? 'GatewayBatch.cancel' : 'GatewayBatch.done') }}</a-button>
      <a-button v-if="selected.length" type="primary" :disabled="busy || !!error" :loading="saving" @click="save">{{ t('GatewayBatch.saveSelected', {n:selected.length}) }}</a-button>
    </div></template>

  </a-modal>
</template>
<script setup lang="ts">
import { reactive, computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { Empty, message } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import ConditionFilter from '@jetlinks-web-core/components/ConditionFilter';
import { useLocalMappingFilter } from './search';
import CatalogField from './CatalogField.vue';
import CatalogSelect from './CatalogSelect.vue';
import { errorText, pageQuery, tablePage, type TableQuery, sheet, type Adapter, type Choice, type Draft, type Entry, type Verdict } from './model';
interface Item {
    key: number;
    data: Choice;
    result?: Verdict;
    checked: boolean;
    duplicate: boolean;
    preference?: boolean;
}
const props = defineProps<{
    api: Adapter;
    gatewayId: string;
    locked?: string;
    lockedName?: string;
    rows: Choice[];
    title?: string;
    properties: Entry[];
}>();
const emit = defineEmits<{
    close: [
        finished?: boolean
    ];
    saved: [
    ];
}>();
const { t } = useI18n(), busy = ref(false), saving = ref(false), error = ref('');
const items = ref<Item[]>(props.rows.map((data, key) => ({ data: { ...data }, key, checked: false, duplicate: false })));
const pickRow = ref<Item>(), checkingRow = ref<number>();
function back() { if (pickRow.value) {
    pickRow.value = undefined;
}
else if (editing.value) {
    editing.value = undefined;
}
else {
    emit('close');
} }
function chooseInList(p: Entry, c: Entry) { const row = pickRow.value!; pickRow.value = undefined; pickPoint(row, p, c); }
const progress = ref(''), page = ref(1), pageSize = ref(12);
const models = reactive(new Map<string, Map<string, Entry>>()), fetching = new Map<string, Promise<Entry[]>>();
function deviceModel(id: string): Promise<Entry[]> {
    if (models.has(id)) {
        return Promise.resolve([...models.get(id)!.values()]);
    }
    const cached = fetching.get(id);
    if (cached) {
        return cached;
    }
    const next = props.api.model(id).then(data => { models.set(id, new Map(data.map(p => [p.id, p]))); return data; }).finally(() => fetching.delete(id));
    fetching.set(id, next);
    return next;
}
const attr = (r: Item) => r.data.propertyName || models.get(r.data.deviceId)?.get(r.data.propertyId)?.name || r.data.propertyId || t('GatewayBatch.pickAttribute');
const catalog = { device: reactive(new Map<string, Entry>()), collector: reactive(new Map<string, Entry>()), point: reactive(new Map<string, Entry>()) };
const deviceName = (r: Item) => (r.data.deviceId === props.locked && props.lockedName) || catalog.device.get(r.data.deviceId)?.name || r.data.deviceName || r.data.deviceId;
function pointLabel(r: Item) { return r.result?.pointName || catalog.point.get(r.data.pointId || '')?.name || r.data.pointName || r.data.pointKey || r.data.pointId || ''; }
function rowSource(r: Item): Entry | undefined {
    const id = r.data.collectorId;
    return id ? catalog.collector.get(id) || { id, name: r.data.collectorName || id } : undefined;
}
function fileSource(r: Item) {
    const pointId = r.result?.pointId || r.data.pointId;
    if (r.data.collectorId && pointId) {
        return { collectorId: r.data.collectorId, pointId, collectorName: rowSource(r)?.name, pointName: pointLabel(r) };
    }
}
const attributeFields = { propertyName: attr, propertyId: (r: Item) => r.data.propertyId };
const { fields, draft: filterDraft, match, apply: applyFilter, clear: clearFilter } = useLocalMappingFilter<Item>({
    ...attributeFields, deviceName, deviceId: r => r.data.deviceId,
    pointName: pointLabel, pointKey: r => r.data.pointKey, pointId: r => r.result?.pointId || r.data.pointId,
});
const visible = computed(() => match.value ? items.value.filter(match.value) : items.value);
const shown = computed(() => visible.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value));
const tableParams = shallowRef({});
watch(visible, () => { tableParams.value = {}; });
const columns = computed(() => [
    { key: 'selected', width: 44, align: 'center', scopedSlots: true },
    { key: 'attribute', title: t('GatewayBatch.attribute'), scopedSlots: true },
    { key: 'point', title: t('GatewayBatch.dataPoint'), scopedSlots: true },
]);
let revealRow: number | undefined;
async function queryPreview(query: TableQuery) {
    pageSize.value = query.pageSize;
    const pageIndex = revealRow === undefined ? query.pageIndex : Math.floor(revealRow / query.pageSize);
    revealRow = undefined;
    page.value = pageIndex + 1;
    return tablePage(shown.value, visible.value.length, { ...query, pageIndex });
}
// 只为当前页批量取显示名称，导入几万行也不逐行查询设备或点位。
const ids = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))];
const pageIds = computed(() => ({
    device: props.locked ? [] : ids(shown.value.map(r => r.data.deviceId)),
    collector: ids(shown.value.map(r => r.data.collectorId)),
    point: ids(shown.value.map(r => !r.result?.pointName ? r.data.pointId : undefined)),
}));
let labelVersion = 0;
watch(() => JSON.stringify(pageIds.value), async () => {
    const current = ++labelVersion;
    try {
        await Promise.all((['device', 'collector', 'point'] as const).map(async (kind) => {
            const missing = pageIds.value[kind].filter(id => !catalog[kind].has(id));
            if (!missing.length) {
                return;
            }
            const { data } = await props.api.page(kind, pageQuery(kind, kind === 'point' ? '' : props.gatewayId, 0, missing.length, { ids: missing }));
            if (current === labelVersion) {
                data.forEach(entry => catalog[kind].set(entry.id, entry));
            }
        }));
        if (!props.locked && current === labelVersion) {
            const devices = pageIds.value.device.filter(id => catalog.device.has(id) && !models.has(id));
            for (let i = 0; i < devices.length && current === labelVersion; i += 3)
                await Promise.all(devices.slice(i, i + 3).map(deviceModel));
        }
    }
    catch (e) {
        if (current === labelVersion) {
            message.error(errorText(e, t('GatewayBatch.networkError')));
        }
    }
}, { immediate: true });
const selected = computed(() => items.value.filter(r => r.checked));
const writable = (r: Item) => r.result?.status === 'new';
const eligible = (r: Item) => writable(r) || r.duplicate && !r.result;
const selectable = computed(() => visible.value.filter(r => r.result?.status === 'new' && !r.duplicate));
const allChecked = computed(() => !!selectable.value.length && selectable.value.every(r => r.checked));
const someChecked = computed(() => selectable.value.some(r => r.checked));
function toggleAll(on: boolean) {
    for (const r of selectable.value) {
        r.checked = on;
        r.preference = on;
    }
}
const sameTarget = (r: Item) => JSON.stringify([r.data.deviceId, r.data.propertyId]);
function indexTargets() {
    const counts = new Map<string, number>();
    for (const r of items.value) {
        const k = sameTarget(r);
        counts.set(k, (counts.get(k) || 0) + 1);
    }
    for (const r of items.value) {
        r.duplicate = !!r.data.deviceId && !!r.data.propertyId && counts.get(sameTarget(r))! > 1;
        if (r.duplicate && r.preference !== true) {
            r.checked = false;
        }
    }
}
function problem(r: Item) {
    const reason = r.result?.reason;
    if (!reason) {
        return '';
    }
    return t('GatewayBatch.reason.' + reason);
}
function rowHint(r: Item) {
    if (problem(r)) {
        return problem(r);
    }
    if (r.duplicate && !r.checked) {
        return t('GatewayBatch.duplicateChoice');
    }
    if (r.result?.status === 'applied') {
        return t('GatewayBatch.' + r.result.status);
    }
    return '';
}
function detail(r: Item) {
    const from = rowSource(r)?.name;
    return [from, rowHint(r)].filter(Boolean).join(' · ');
}
function requestRow(r: Item, apply: boolean): Draft {
    const { deviceId, propertyId, collectorId, pointId, pointKey, pointName } = r.data;
    return { deviceId, propertyId, collectorId, pointId: apply ? r.result?.pointId : pointId, pointKey, pointName };
}
let version = 0;
onBeforeUnmount(() => { version++; labelVersion++; });
async function check(group: Item[], singleDuplicate = false) {
    const current = ++version;
    checkingRow.value = singleDuplicate && group.length === 1 ? group[0].key : undefined;
    busy.value = true;
    error.value = '';
    try {
        const candidates = group.filter(r => {
            r.checked = false;
            r.result = undefined;
            const d = r.data, reason = props.locked && d.deviceId && props.locked !== d.deviceId ? 'differentDevice'
                : !d.deviceId || !d.propertyId ? 'missingTarget' : !d.collectorId || !(d.pointId || d.pointKey || d.pointName) ? 'missingPoint' : '';
            if (reason) {
                r.result = { status: 'invalid', reason };
            }
            return !reason && (!r.duplicate || singleDuplicate);
        });
        for (let start = 0; start < candidates.length; start += 200) {
            if (candidates.length > 200) {
                progress.value = t('GatewayBatch.checking', { n: start, total: candidates.length });
            }
            const batch = candidates.slice(start, start + 200);
            const results = await props.api.batch(batch.map(r => requestRow(r, false)), false);
            if (current !== version) {
                return;
            }
            if (results.length !== batch.length) {
                throw Error(t('GatewayBatch.incomplete'));
            }
            batch.forEach((r, i) => { r.result = results[i]; r.checked = r.result.status === 'new' && (r.preference ?? !r.duplicate); });
        }
        return true;
    }
    catch (e) {
        if (current === version) {
            error.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (current === version) {
            busy.value = false;
            checkingRow.value = undefined;
            progress.value = '';
        }
    }
}
async function toggle(r: Item, on: boolean) {
    if (on && r.duplicate) {
        if (!r.result) {
            await check([r], true);
        }
        if (!writable(r)) {
            return;
        }
        for (const other of items.value)
            if (other.key !== r.key && sameTarget(other) === sameTarget(r)) {
                other.checked = false;
                other.preference = false;
            }
    }
    r.checked = on;
    r.preference = on;
}
async function pickPoint(r: Item, p: Entry, c: Entry) {
    Object.assign(r.data, { pointId: p.id, pointKey: undefined, pointName: p.name, collectorId: c.id, collectorName: c.name });
    r.preference = undefined;
    await check([r], true);
    if (r.result?.status === 'new') {
        await toggle(r, true);
    }
}
function retry() {
    check(items.value.filter(r => r.result?.status !== 'applied'));
}
async function save() {
    const rows = selected.value.slice();
    let saved = 0, skipped = 0, firstSkipped = 0;
    saving.value = busy.value = true;
    error.value = '';
    try {
        for (let i = 0; i < rows.length; i += 200) {
            const batch = rows.slice(i, i + 200), results = await props.api.batch(batch.map(r => requestRow(r, true)), true);
            if (results.length !== batch.length) {
                throw Error(t('GatewayBatch.incomplete'));
            }
            results.forEach((result, j) => {
                const r = batch[j];
                r.result = result;
                r.checked = false;
                r.preference = undefined;
                if (result.status === 'applied') {
                    saved++;
                }
                else {
                    if (!skipped) {
                        firstSkipped = r.key;
                    }
                    skipped++;
                }
            });
        }
        if (skipped) {
            clearFilter();
            revealRow = firstSkipped;
            tableParams.value = {};
            message.warning(t('GatewayBatch.partial', { saved, n: skipped }));
        }
        else {
            message.success(t('GatewayBatch.savedCount', { n: saved }));
            emit('close', true);
        }
    }
    catch (e) {
        error.value = t('GatewayBatch.interrupted') + ' ' + errorText(e, t('GatewayBatch.networkError'));
    }
    finally {
        saving.value = busy.value = false;
        emit('saved');
    }
}
const editing = ref<Item>(), editDevice = ref<Entry>(), editProperty = ref<string>(), editProperties = shallowRef<Entry[]>([]), fetchingModel = ref(false);
const editOptions = computed(() => editProperties.value.map(p => ({ value: p.id, label: `${p.name} (${p.id})` })));
const filterProperty = (input: string, option?: {
    label?: unknown;
}) => String(option?.label ?? '').toLowerCase().includes(input.toLowerCase());
let modelVersion = 0;
async function setEditDevice(d?: Entry) {
    const current = ++modelVersion;
    editDevice.value = d;
    editProperty.value = undefined;
    editProperties.value = [];
    fetchingModel.value = !!d;
    if (!d) {
        return;
    }
    try {
        const model = d.id === props.locked ? props.properties : await deviceModel(d.id);
        if (current === modelVersion) {
            editProperties.value = model;
        }
    }
    catch (e) {
        if (current === modelVersion) {
            message.error(errorText(e, t('GatewayBatch.networkError')));
        }
    }
    finally {
        if (current === modelVersion) {
            fetchingModel.value = false;
        }
    }
}
async function edit(r: Item) {
    editing.value = r;
    const id = props.locked || r.data.deviceId;
    await setEditDevice(props.locked ? { id, name: id } : catalog.device.get(id));
    if (editing.value?.key === r.key && editProperties.value.some(p => p.id === r.data.propertyId)) {
        editProperty.value = r.data.propertyId;
    }
}
function useTarget() {
    const r = editing.value!, d = editDevice.value!, p = editProperties.value.find(p => p.id === editProperty.value)!;
    const previous = sameTarget(r);
    Object.assign(r.data, { deviceId: d.id, deviceName: d.name, propertyId: p.id, propertyName: p.name });
    r.preference = undefined;
    editing.value = undefined;
    indexTargets();
    check(items.value.filter(item => sameTarget(item) === previous || sameTarget(item) === sameTarget(r)));
}
async function download() {
    try {
        await sheet(t('GatewayBatch.result'), ['row', 'collectorId', 'pointId', 'pointKey', 'pointName', 'deviceId', 'propertyId', 'selected', 'result'], items.value.map(r => [String(r.data.line || r.key + 1), r.data.collectorId, r.result?.pointId || r.data.pointId || '', r.data.pointKey || '', r.result?.pointName || r.data.pointName || '', r.data.deviceId, r.data.propertyId, r.checked ? t('GatewayBatch.selected') : '', rowHint(r)]));
    }
    catch (e) {
        message.error(errorText(e, t('GatewayBatch.networkError')));
    }
}
onMounted(() => { indexTargets(); check(items.value); });
</script>
<style scoped>
.choices, .target-form, .target-form label { display: grid; gap: 10px; min-width: 0; }
.choices { padding-top: 4px; }
.choices .catalog-field { width:100%; }
.list-tools, .actions, .cell-line { display: flex; align-items: center; gap: 8px; min-width: 0; }
.list-tools { justify-content: space-between; flex-wrap: wrap; min-height: 24px; }
.list-tools .secondary { margin-inline-start: auto; font-variant-numeric: tabular-nums; }
.preview-search { flex: 1 1 18rem; min-width: 0; }
.point-cell { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:8px; align-items:center; }
.point-info { min-width:0; }
.point-info .name { display:block; }
.cell-line .name, .point-info .name, .choices small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cell-line :deep(.ant-btn) { flex: none; }
.choices small { display: block; min-height: 16px; font-size: 12px; }
.secondary, .choices small { color: var(--ant-color-text-secondary, #667085); }
.table-frame { height:auto; min-width:0; }
.choices :deep(.ant-table-tbody > tr > td) { padding-block: 6px; }
.choices :deep(.ant-table-row) { height: 54px; }
.edit-target { padding-inline: 3px; }
.actions { justify-content: flex-end; flex-wrap: wrap; }
.actions :deep(.ant-btn + .ant-btn) { margin-inline-start: 0; }
.summary { display:flex; align-items:center; gap:6px; margin-inline-end:auto; min-width:0; }
.mobile-label { display:none; }
.target-form .ant-select { width: 100%; }
@media (max-width: 600px) {
  .actions { flex-wrap:nowrap; gap:4px; }
  .summary .ant-btn { padding-inline:4px; }
  .summary .export-label { display:none; }
  .mobile-label { display:inline; }
  .table-frame :deep(table), .table-frame :deep(thead), .table-frame :deep(tbody) { display:block; }
  .table-frame :deep(colgroup) { display:none; }
  .table-frame :deep(thead tr), .table-frame :deep(.ant-table-row) { display:grid; grid-template-columns:32px minmax(0,1fr); height:auto; }
  .table-frame :deep(thead th:nth-child(3)) { display:none; }
  .table-frame :deep(.ant-table-row > td:first-child) { grid-row:span 2; align-content:center; }
  .table-frame :deep(.ant-table-row > td:nth-child(2)) { border-bottom:0; padding-bottom:0; }
  .table-frame :deep(.ant-table-row > td:nth-child(3)) { padding-top:2px; }
  .point-info small { white-space:normal; line-height:16px; }
  .table-frame :deep(.ant-table-placeholder > td) { display:block; }
}
</style>
