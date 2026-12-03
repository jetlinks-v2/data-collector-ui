<template>
  <section class="mapping-workspace" :style="tableHost ? {'--mapping-table-top': `${Math.max(0, tableTop)}px`} : undefined">
    <div class="mapping-layout" :class="{ 'with-directory': !device }">
      <DeviceDirectory v-if="!device" :key="gatewayId" :api="api" :gateway-id="gatewayId" :value="selectedDevice" :disabled="unbinding || editing || savingLinks"
        @select="d => selectedDevice = d" @loading="v => directoryLoading = v" />
      <section v-if="activeDevice" class="connections" :inert="!device && directoryLoading ? true : undefined">
        <header v-if="!device" class="heading">
          <div class="identity">
            <span>{{ t('GatewayBatch.targetDevice') }}</span>
            <h3 :title="target?.name || activeDevice">{{ target?.name || activeDevice }}</h3>
            <span class="device-id" :title="activeDevice">ID {{ activeDevice }}</span>
          </div>
        </header>
        <div class="tools">
          <ConditionFilter v-if="!emptyDevice" :key="activeDevice" v-model="propertyDraft" class="search" :fields="propertyFields" :disabled="unbinding || matching || savingLinks"
            :placeholder="t('GatewayBatch.searchProperty')" @change="filterProperties" />
          <StickyActionBar v-if="editing" position="inline" class="edit-actions">
            <a-button :disabled="savingLinks" @click="cancelEditing">{{ t('GatewayBatch.cancel') }}</a-button>
            <a-button type="primary" :disabled="matching || !drafts.size" :loading="savingLinks" @click="saveDrafts">{{ t('GatewayBatch.saveBindings', {n:drafts.size}) }}</a-button>
          </StickyActionBar>
          <div v-else-if="unbinding" class="buttons" role="status">
            <span>{{ t('GatewayBatch.disconnecting', {n:completed,total:requested}) }}</span>
            <a-button :disabled="stopping" @click="stopping=true">{{ t(stopping ? 'GatewayBatch.stopping' : 'GatewayBatch.stopAfter') }}</a-button>
          </div>
          <div v-else-if="selected.size || counting" class="buttons">
            <a-button v-if="filtered.length > size" type="link" :loading="counting" @click="selectMatching">{{ t(matchProperty ? 'GatewayBatch.selectFilteredLinks' : 'GatewayBatch.scopeDevice') }}</a-button>
            <a-button :disabled="counting || !selected.size" danger type="primary" @click="unbindMappings([...selected.values()])">{{ t('GatewayBatch.disconnectCount',{n:selected.size}) }}</a-button>
            <a-button @click="clearSelection">{{ t('GatewayBatch.cancelSelection') }}</a-button>
          </div>
          <div v-else class="buttons">
            <a-button v-if="!emptyDevice" type="primary" :disabled="loading || savingLinks || !modelReady || !properties.length" @click="startEditing"><template #icon><AIcon type="LinkOutlined" /></template>{{ t('GatewayBatch.bindPoints') }}</a-button>
            <a-dropdown :trigger="['click']" :disabled="savingLinks || loading">
              <a-button>{{ t('GatewayBatch.moreActions') }}<AIcon type="DownOutlined" /></a-button>
              <template #overlay><a-menu>
                <a-menu-item v-if="canCreate" key="create" :disabled="!modelReady" @click="creating = true"><AIcon type="PlusOutlined" /> {{ t('GatewayBatch.createFields') }}</a-menu-item>
                <a-menu-item key="import" @click="openFile"><AIcon type="ImportOutlined" /> {{ t('GatewayBatch.excel') }}</a-menu-item>
              </a-menu></template>
            </a-dropdown>
            <a-tooltip v-if="!emptyDevice" :title="t('GatewayBatch.refresh')"><a-button :aria-label="t('GatewayBatch.refresh')" :loading="loading" @click="loadDevice"><template #icon><AIcon type="ReloadOutlined" /></template></a-button></a-tooltip>
          </div>
          <div v-if="editing" class="binding-tools">
            <span>{{ t('GatewayBatch.collector') }}</span>
            <CatalogField v-model:value="editCollector" kind="collector" :api="api" :gateway-id="gatewayId" :placeholder="t('GatewayBatch.pickCollector')" :disabled="matching || savingLinks" />
            <a-button :disabled="!editCollector || savingLinks || !filtered.length" :loading="matching" @click="matchPoints">{{ t('GatewayBatch.autoMatch') }}</a-button>
            <span class="secondary" role="status">{{ matchHint || t('GatewayBatch.editBindingsHint') }}</span>
          </div>
        </div>
        <div ref="tableHost" class="mapping-results">
          <a-alert v-if="streamError" type="warning" show-icon :message="streamError" />
          <a-alert v-if="error || selectionError || editError" type="error" :message="error || selectionError || editError" show-icon />
          <a-empty v-if="emptyDevice" class="mapping-empty" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t('GatewayBatch.noAttributesYet')">
            <a-button v-if="canCreate" type="primary" :disabled="savingLinks" @click="creating = true"><template #icon><AIcon type="PlusOutlined" /></template>{{ t('GatewayBatch.createFields') }}</a-button>
            <p v-else>{{ t(api.createWhenInactiveOnly ? 'GatewayBatch.emptyEdge' : 'GatewayBatch.noModelSave') }}</p>
          </a-empty>
          <a-spin v-else-if="!modelReady && modelLoading" class="model-loading" />
          <j-pro-table v-else-if="modelReady" ref="tableRef" mode="TABLE" row-key="key" class="property-table" size="small" table-layout="fixed"
            :columns="columns" :request="queryProperties" :params="tableParams" :pagination="{disabled:unbinding || savingLinks}" :scroll="{x:editing ? 580 : compact ? 650 : 840}"
            :body-style="{padding:0}" :alert-show="false">
            <template #headerCell="{column}">
              <a-checkbox v-if="column.key==='selected'" :aria-label="t('GatewayBatch.selectPageLinks')" :title="t('GatewayBatch.selectPageLinks')" :checked="!!bindings?.length && onPageSelected === bindings.length" :indeterminate="onPageSelected > 0 && onPageSelected < (bindings?.length || 0)" :disabled="!bindings?.length || loading || counting || unbinding || savingLinks" @change="togglePage($event.target.checked)" />
              <span v-else-if="column.key==='sample'" :title="t('GatewayBatch.valueHint.' + api.valueSource)">{{ t('GatewayBatch.value.' + api.valueSource) }}</span>
              <template v-else>{{ column.title }}</template>
            </template>
            <template #selected="{row:r}"><a-checkbox v-if="bound[r.id]" :aria-label="t('GatewayBatch.chooseUnbind', {name:r.name})" :checked="selected.has(r.id)" :disabled="loading || counting || unbinding || savingLinks" @change="toggle(bound[r.id], $event.target.checked)" /></template>
            <template #attribute="{row:r}">
              <span class="cell-text" :title="r.name + ' · ' + r.id">{{ r.name }}</span></template>
            <template #collector="{row:r}">
              <span v-if="drafts.has(r.id)" class="cell-text" :title="drafts.get(r.id)?.collector.id">{{ drafts.get(r.id)?.collector.name }}</span>
              <span v-else class="cell-text" :title="sourceTitle(r.id, 'collector')">{{ (isGatewaySource(bound[r.id]) && collectorLabels.get(bound[r.id].collectorId)) || bound[r.id]?.collectorId || '—' }}</span></template>
            <template #point="{row:r}">
              <div v-if="drafts.has(r.id)" class="draft-point"><span class="cell-text" :title="drafts.get(r.id)?.point.id">{{ drafts.get(r.id)?.point.name }}</span><a-tag color="processing">{{ t('GatewayBatch.pendingSave') }}</a-tag></div>
              <span v-else-if="bound[r.id]" class="cell-text" :title="sourceTitle(r.id, 'point')">{{ pointFor(bound[r.id])?.name || bound[r.id].pointId }}</span>
              <span v-else class="cell-text secondary">{{ bindings ? t('GatewayBatch.noSource') : '—' }}</span></template>
            <template #sample="{row:r}">
                <span v-if="latest.has(r.id)" class="cell-text sample" :title="latest.get(r.id)?.text">{{ latest.get(r.id)?.text }}</span>
                <span v-else class="cell-text secondary" :title="bound[r.id] ? t('GatewayBatch.valueHint.' + api.valueSource) : undefined">{{ bound[r.id] ? t('GatewayBatch.noValue.' + api.valueSource) : '—' }}</span></template>
            <template #time="{row:r}">
              <time class="sample secondary" :title="latest.get(r.id)?.fullTime">{{ latest.get(r.id)?.time || '—' }}</time></template>
            <template #actions="{row:r}">
              <div v-if="editing" class="row-edit-actions">
                <a-button size="small" type="link" :disabled="matching || savingLinks" @click="pickProperty(r)">{{ t(drafts.has(r.id) || bound[r.id] ? 'GatewayBatch.changePoint' : 'GatewayBatch.pickPoint') }}</a-button>
                <a-button v-if="drafts.has(r.id)" size="small" type="text" :disabled="matching || savingLinks" @click="drafts.delete(r.id)">{{ t('GatewayBatch.undoChange') }}</a-button>
              </div>
              <TableActions v-else>
                <TableActionsItem v-if="can(pointFor(bound[r.id]),'read')" common>
                  <a-button size="small" type="text" :aria-label="t('GatewayBatch.readPoint')" :title="t('GatewayBatch.readPoint')" :loading="reading.has(r.id)" @click="readValue(r.id)"><template v-if="!compact" #icon><AIcon type="SyncOutlined" /></template><span>{{ t('GatewayBatch.readPoint') }}</span></a-button>
                </TableActionsItem>
                <TableActionsItem v-if="can(pointFor(bound[r.id]),'write')" common>
                  <a-button size="small" type="text" :disabled="unbinding" :aria-label="t('GatewayBatch.writePoint')" :title="t('GatewayBatch.writePoint')" :loading="opening===r.id" @click="openWrite(r.id)"><template v-if="!compact" #icon><AIcon type="FormOutlined" /></template><span>{{ t('GatewayBatch.writePoint') }}</span></a-button>
                </TableActionsItem>
                <TableActionsItem :common="!bound[r.id] || !can(pointFor(bound[r.id]),'read') && !can(pointFor(bound[r.id]),'write')">
                  <a-button type="text" size="small" :disabled="loading || savingLinks || unbinding || !bindings" @click="pickProperty(r)"><template #icon><AIcon :type="bound[r.id] ? 'SwapOutlined' : 'LinkOutlined'" /></template>{{ t(bound[r.id] ? 'GatewayBatch.changePoint' : 'GatewayBatch.pickPoint') }}</a-button>
                </TableActionsItem>
              </TableActions></template>
            <template #emptyText><a-empty :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(loading ? 'GatewayBatch.loading' : 'GatewayBatch.noResults')" /></template>
          </j-pro-table>
        </div>
      </section>
    </div>
    <CreateProperties v-if="creating && activeDevice" :api="api" :gateway-id="gatewayId" :device="activeDevice" :target="target" :can-create="canCreate"
      :properties="properties" :initial-source="preferredSource" :saving="savingLinks" :revision="mappingRevision" :run-write="runMappingWrite" @source="s => lastCollector = s" @close="creating = false" />
    <CatalogSelect v-if="picking" :key="picking.property.id" :api="api" :device-id="activeDevice" :device-name="target?.name" :property="picking.property" :collector="picking.collector" :current="picking.source" :draft="editing"
      :title="t('GatewayBatch.pickPointFor',{name:picking.property.name})" :on-select="savePoint" @close="picking=undefined" />
    <WritePoint v-if="writing" :key="writing.id" :title="t('GatewayBatch.writeTitle',{name:writing.name})" :data="writing" :send="writeMapped" :permission="api.writePermission" @close="writing=undefined" @save="writing=undefined" />
    <a-modal v-if="fileOpen && !preview" open centered :width="'min(34rem, calc(100vw - 24px))'" :title="t('GatewayBatch.excel')" :footer="null" :closable="!preparing" :keyboard="!preparing" :mask-closable="false" @cancel="fileOpen = false">
      <div class="file-panel">
        <a-checkbox v-if="!device" v-model:checked="fileMulti" :disabled="preparing">{{ t('GatewayBatch.fileMultiple') }}</a-checkbox>
        <a-upload-dragger accept=".xlsx,.csv" :show-upload-list="false" :disabled="preparing" :before-upload="importFile">
          <p class="ant-upload-drag-icon"><AIcon :type="preparing ? 'LoadingOutlined' : 'InboxOutlined'" /></p><p class="ant-upload-text">{{ t('GatewayBatch.import') }}</p><p class="ant-upload-hint">{{ t('GatewayBatch.fileHint') }}</p>
        </a-upload-dragger>
        <div class="template"><span>{{ t('GatewayBatch.templateHint') }}</span><CatalogField v-model:value="templateSource" kind="collector" :api="api" :gateway-id="gatewayId" :placeholder="t('GatewayBatch.pickCollector')" :disabled="preparing" /><a-button :disabled="!templateSource || preparing" @click="templateSource && downloadTemplate(templateSource)">{{ t('GatewayBatch.download') }}</a-button></div>
        <a-alert v-if="dialogError" type="error" show-icon :message="dialogError" />
      </div>
    </a-modal>
    <Preview v-if="preview" :api="api" :gateway-id="gatewayId" :locked="fileDevice || undefined" :locked-name="fileDevice ? target?.name : undefined" :rows="preview.rows" :title="preview.title" :properties="properties"
      @close="closePreview" @saved="loadPage" />
  </section>
</template>
<script setup lang="ts">
import { computed, onActivated, onDeactivated, onBeforeUnmount, ref, shallowReactive, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Empty, message } from 'ant-design-vue';
import WritePoint from '../data-collect/components/Point/components/WritePoint.vue';
import { useElementBounding, useResizeObserver } from '@vueuse/core';
import dayjs from 'dayjs';
import { formatPointValue, newerPointSample, type PointValueData } from '../../utils/pointValue';
import { can, type PointDetail } from './pointAccess';
import ConditionFilter from '@jetlinks-web-core/components/ConditionFilter';
import TableActions, { TableActionsItem } from '@jetlinks-web-core/components/TableActions';
import StickyActionBar from '@jetlinks-web-core/components/StickyActionBar/index.vue';
import DeviceDirectory from './DeviceDirectory.vue';
import { usePropertyFilter } from './search';
import CatalogField from './CatalogField.vue';
import CatalogSelect from './CatalogSelect.vue';
import Preview from './Preview.vue';
import CreateProperties from './CreateProperties.vue';
import { pointPages, pointPlanner } from './pointConnections';
import { bindingsFor, disconnectSelected, errorText, catalogLabels, pageQuery, tablePage, type RunMappingWrite, type MappingWrite, type TableQuery, sheet, sheetFields, type Adapter, type Binding, type Choice, type Entry } from './model';
import { readPointImport } from '../../utils/pointBatchImport';
const props = defineProps<{
    gatewayId: string;
    device?: Entry;
    api: Adapter;
}>();
const { t } = useI18n(), selectedDevice = ref<Entry>(), lastCollector = ref<Entry>();
const writing = shallowRef<PointDetail & {
    property: string;
    device: string;
}>(), opening = ref(''), templateSource = ref<Entry>();
const reading = ref(new Set<string>());
const target = computed(() => props.device || selectedDevice.value);
const activeDevice = computed(() => target.value?.id || '');
const deviceInactive = computed(() => { const state = target.value?.state; return (typeof state === 'string' ? state : state?.value) === 'notActive'; });
const directoryLoading = ref(!props.device), creating = ref(false), modelReady = ref(false);
const editing = ref(false), editCollector = shallowRef<Entry>(), matching = ref(false), matchHint = ref(''), editError = ref('');
const drafts = shallowReactive(new Map<string, { point: Entry; collector: Entry }>());
let editVersion = 0;
const picking = shallowRef<{
    property: Entry;
    collector?: Entry;
    source?: {
        collectorId: string;
        pointId: string;
        collectorName?: string;
        pointName?: string;
    };
}>();
const canCreate = computed(() => !!props.api.addProperties && (!props.api.createWhenInactiveOnly || deviceInactive.value));
const properties = shallowRef<Entry[]>([]), bindings = shallowRef<Binding[]>(), collectors = shallowRef(new Map<string, Entry>()), points = shallowRef(new Map<string, Entry>());
const bound = computed(() => Object.fromEntries((bindings.value || []).map(b => [b.metadataId, b])));
const collectorLabels = computed(() => catalogLabels([...collectors.value.values()]));
function isGatewaySource(binding?: Binding): binding is Binding {
    return binding?.gatewayId === props.gatewayId;
}
function pointFor(binding?: Binding) {
    if (!isGatewaySource(binding)) {
        return;
    }
    const entry = points.value.get(binding.pointId);
    return entry?.collectorId === binding.collectorId ? entry : undefined;
}
function sourceTitle(property: string, kind: 'point' | 'collector') {
    const binding = bound.value[property];
    if (!binding) {
        return;
    }
    const item = kind === 'point' ? pointFor(binding) : isGatewaySource(binding) ? collectors.value.get(binding.collectorId) : undefined;
    return item?.name ? item.name + ' · ' + item.id : kind === 'point' ? binding.pointId : binding.collectorId;
}
const propertyNames = computed(() => new Map(properties.value.map(p => [p.id, p.name])));
const tableHost = ref<HTMLElement>();
const { width: tableWidth, top: tableTop, update: measureTable } = useElementBounding(tableHost, { windowScroll: false });
// 上方连接配置可展开，映射表只使用首屏剩余空间，不改变外层页面高度。
useResizeObserver(() => tableHost.value?.closest('.route-content-surface')?.querySelector<HTMLElement>(':scope > .route-content-surface__chrome'), measureTable);
const compact = computed(() => tableWidth.value > 0 && tableWidth.value < 840);
const tableRef = ref<{
    reload: () => void;
}>(), tableParams = shallowRef({});
const size = ref(12), page = ref(1);
const columns = computed(() => [
    ...(!editing.value ? [{ key: 'selected', width: 38, align: 'center', scopedSlots: true }] : []),
    { key: 'attribute', title: t('GatewayBatch.attribute'), scopedSlots: true },
    ...(!compact.value ? [{ key: 'identifier', dataIndex: ['row', 'id'], title: t('GatewayBatch.column.propertyId'), ellipsis: true, className: 'property-id' }] : []),
    { key: 'collector', title: t('GatewayBatch.edgeCollector'), width: compact.value ? '20%' : '17%', scopedSlots: true },
    { key: 'point', title: t('GatewayBatch.sourcePoint'), scopedSlots: true },
    ...(!editing.value ? [
        { key: 'sample', title: t('GatewayBatch.value.' + props.api.valueSource), width: compact.value ? 86 : '13%', scopedSlots: true },
        { key: 'time', title: t('GatewayBatch.sampleTime'), width: compact.value ? 88 : 102, scopedSlots: true },
    ] : []),
    { key: 'actions', title: t('GatewayBatch.actions'), width: editing.value || compact.value ? 136 : 184, scopedSlots: true },
]);
const { fields: propertyFields, draft: propertyDraft, match: matchProperty, apply: filterProperties, clear: clearPropertyFilter } = usePropertyFilter();
const filtered = computed(() => matchProperty.value ? properties.value.filter(matchProperty.value) : properties.value);
const pageProperties = computed(() => filtered.value.slice((page.value - 1) * size.value, page.value * size.value));
const modelLoading = ref(false), rowsLoading = ref(false), loading = computed(() => modelLoading.value || rowsLoading.value);
const error = ref(''), dialogError = ref(''), preparing = ref(false), fileOpen = ref(false);
const fileMulti = ref(false), fileDevice = computed(() => fileMulti.value ? '' : activeDevice.value);
const emptyDevice = computed(() => modelReady.value && !properties.value.length && !error.value);
const preview = shallowRef<{
    title: string;
    rows: Choice[];
}>();
const selected = ref(new Map<string, Binding>()), counting = ref(false), unbinding = ref(false);
const savingLinks = ref(false), mappingRevision = ref(0);
const completed = ref(0), requested = ref(0), stopping = ref(false), selectionError = ref('');
const onPageSelected = computed(() => bindings.value?.filter(b => selected.value.has(b.metadataId)).length || 0);
const visible = ref(true), streamError = ref('');
const latest = shallowReactive(new Map<string, Pick<PointValueData, 'timestamp' | 'ownerEpoch'> & {
    text: string;
    time: string;
    fullTime: string;
}>());
onActivated(() => { visible.value = true; });
onDeactivated(() => { visible.value = false; });
watch([target, bindings, editing, visible], ([device, rows, configuring, active], _, cleanup) => {
    latest.clear();
    streamError.value = '';
    if (!device || !rows?.length || configuring || !active) {
        return;
    }
    const observed = props.api.valueSource === 'collected' ? rows.filter(isGatewaySource) : rows;
    const subscription = props.api.observeValues(device, observed, (property, sample) => {
        const previous = latest.get(property);
        if (!newerPointSample(sample, previous)) {
            return;
        }
        const text = formatPointValue(sample.parsedData ?? sample.parseData, '—');
        if (previous && previous.timestamp === sample.timestamp && previous.ownerEpoch === sample.ownerEpoch && previous.text === text) {
            return;
        }
        const date = sample.timestamp == null ? undefined : dayjs(sample.timestamp);
        latest.set(property, { text, timestamp: sample.timestamp, ownerEpoch: sample.ownerEpoch,
            time: date?.format(date.isSame(dayjs(), 'day') ? 'HH:mm:ss' : 'MM-DD HH:mm') || '',
            fullTime: date?.format('YYYY-MM-DD HH:mm:ss') || '',
        });
    }, cause => { streamError.value = t('GatewayBatch.streamFailed') + ' ' + errorText(cause, t('GatewayBatch.networkError')); });
    cleanup(() => subscription.unsubscribe());
}, { flush: 'post' });
let generation = 0, pageVersion = 0, selectionVersion = 0, scope = '', mounted = true;
function clearSelection() {
    selectionVersion++;
    selected.value.clear();
    counting.value = false;
    selectionError.value = '';
}
async function selectMatching() {
    if (counting.value) {
        return;
    }
    const current = ++selectionVersion, device = activeDevice.value, candidates = filtered.value;
    const matches = new Map<string, Binding>();
    counting.value = true;
    selectionError.value = '';
    try {
        for (let i = 0; i < candidates.length; i += 200) {
            const rows = await bindingsFor(props.api, device, candidates.slice(i, i + 200).map(p => p.id));
            if (selectionVersion !== current) {
                return;
            }
            rows.forEach(b => matches.set(b.metadataId, b));
        }
        selected.value = matches;
        if (!matches.size) {
            message.info(t('GatewayBatch.noMatchingLinks'));
        }
    }
    catch (e) {
        if (selectionVersion === current) {
            selectionError.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (selectionVersion === current) {
            counting.value = false;
        }
    }
}
function toggle(row: Binding, checked: boolean) {
    if (checked) {
        selected.value.set(row.metadataId, row);
    }
    else {
        selected.value.delete(row.metadataId);
    }
}
function togglePage(checked: boolean) { bindings.value?.forEach(row => toggle(row, checked)); }
async function unbindMappings(chosen: Binding[]) {
    clearSelection();
    const current = selectionVersion, device = activeDevice.value;
    const isCurrent = () => current === selectionVersion;
    let removed = 0;
    requested.value = chosen.length;
    completed.value = 0;
    stopping.value = false;
    unbinding.value = true;
    selectionError.value = '';
    try {
        await disconnectSelected(props.api, device, chosen, () => isCurrent() && !stopping.value, () => {
            if (!isCurrent()) {
                return;
            }
            completed.value++;
            removed++;
        });
        if (!isCurrent()) {
            return;
        }
        if (stopping.value) {
            message.info(t('GatewayBatch.stopped', { n: removed }));
        }
        else {
            message.success(t('GatewayBatch.unboundCount', { n: removed }));
        }
    }
    catch (e) {
        if (isCurrent()) {
            selectionError.value = t('GatewayBatch.unbindInterrupted') + ' ' + errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (isCurrent()) {
            await loadPage();
            if (isCurrent()) {
                unbinding.value = false;
            }
        }
    }
}
async function queryProperties(query: TableQuery) {
    size.value = query.pageSize;
    page.value = Math.min(query.pageIndex + 1, Math.ceil(filtered.value.length / size.value) || 1);
    const result = tablePage(pageProperties.value, filtered.value.length, { ...query, pageIndex: page.value - 1 });
    await loadPage();
    return result;
}
async function loadDevice() {
    const current = ++generation, id = activeDevice.value;
    if (!id) {
        modelLoading.value = false;
        return;
    }
    modelLoading.value = true;
    error.value = '';
    try {
        const model = await props.api.model(id);
        if (current !== generation) {
            return;
        }
        properties.value = model;
        modelReady.value = true;
        if (!model.length) {
            await loadPage();
        }
        else {
            tableRef.value?.reload();
        }
    }
    catch (e) {
        if (current === generation) {
            error.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (current === generation) {
            modelLoading.value = false;
        }
    }
}
async function sourceEntries(rows: Binding[], sources: string[]) {
    const ids = [...new Set(rows.map(b => b.pointId))];
    const { data } = await props.api.page('point', pageQuery('point', '', 0, ids.length, {
        ids, terms: [{ column: 'collectorId', termType: 'in', value: sources }], pointConfig: true,
    }));
    return new Map(data.map(p => [p.id, p]));
}
async function loadPage() {
    const current = ++pageVersion, ids = pageProperties.value.map(p => p.id), key = JSON.stringify([activeDevice.value, ids]);
    if (key !== scope) {
        bindings.value = undefined;
        scope = key;
    }
    if (!ids.length) {
        bindings.value = [];
        rowsLoading.value = false;
        return;
    }
    rowsLoading.value = true;
    error.value = '';
    try {
        const rows = await bindingsFor(props.api, activeDevice.value, ids);
        if (current !== pageVersion) {
            return;
        }
        const gatewayRows = rows.filter(isGatewaySource);
        const sources = [...new Set(gatewayRows.map(b => b.collectorId))];
        if (sources.length) {
            const [labels, catalog] = await Promise.all([sourceEntries(gatewayRows, sources), props.api.page('collector', pageQuery('collector', props.gatewayId, 0, sources.length, { ids: sources, pointConfig: true }))]);
            if (current !== pageVersion) {
                return;
            }
            collectors.value = new Map(catalog.data.map(c => [c.id, c]));
            points.value = labels;
        }
        else {
            collectors.value = new Map();
            points.value = new Map();
        }
        bindings.value = rows;
    }
    catch (e) {
        if (current === pageVersion) {
            bindings.value = undefined;
            error.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (current === pageVersion) {
            rowsLoading.value = false;
        }
    }
}
watch(() => props.gatewayId, () => { selectedDevice.value = undefined; });
watch([activeDevice, () => props.gatewayId], () => {
    modelReady.value = false;
    rowsLoading.value = false;
    creating.value = false;
    cancelEditing();
    picking.value = undefined;
    error.value = '';
    clearSelection();
    unbinding.value = false;
    writing.value = undefined;
    opening.value = '';
    reading.value = new Set();
    pageVersion++;
    page.value = 1;
    clearPropertyFilter();
    lastCollector.value = undefined;
    preview.value = undefined;
    fileOpen.value = false;
    bindings.value = undefined;
    properties.value = [];
    collectors.value = new Map();
    points.value = new Map();
    loadDevice();
}, { immediate: true });
watch(matchProperty, () => { clearSelection(); tableParams.value = {}; }, { flush: 'sync' });
onBeforeUnmount(() => { mounted = false; editVersion++; selectionVersion++; generation++; pageVersion++; });
async function readValue(id: string) {
    const b = bound.value[id], current = pageVersion, pending = reading.value;
    if (!b || pending.has(id)) {
        return;
    }
    pending.add(id);
    try {
        const sample = await props.api.points.read(b.collectorId, b.pointId);
        if (current !== pageVersion || editing.value) {
            return;
        }
        if (!sample) {
            throw Error(t('GatewayBatch.noReply'));
        }
        message.success(t('GatewayBatch.readResult', { name: propertyNames.value.get(id) || id,
            value: formatPointValue(sample.parsedData ?? sample.parseData, '—'), time: sample.timestamp == null ? '—' : dayjs(sample.timestamp).format('HH:mm:ss') }));
    }
    catch (e) {
        if (current === pageVersion && !editing.value) {
            message.error(errorText(e, t('GatewayBatch.networkError')));
        }
    }
    finally {
        pending.delete(id);
    }
}
async function openWrite(id: string) {
    const b = bound.value[id], device = activeDevice.value;
    opening.value = id;
    try {
        const [p] = await props.api.points.details(b.collectorId, [b.pointId]);
        if (activeDevice.value !== device || opening.value !== id) {
            return;
        }
        if (!p || !can(p, 'write')) {
            throw Error(t('GatewayBatch.notWritable'));
        }
        const codec = p.managedConfiguration?.codec || collectors.value.get(b.collectorId)?.managedConfiguration?.codec;
        writing.value = { ...p, property: id, device, managedConfiguration: { codec }, provider: ({ modbus_tcp: 'MODBUS_TCP', opc_ua: 'OPC_UA', bacnetip: 'BACNetIp', snap7: 'snap7' } as Record<string, string>)[p.provider?.toLowerCase() || ''] || p.provider };
    }
    catch (e) {
        message.error(errorText(e, t('GatewayBatch.networkError')));
    }
    finally {
        if (opening.value === id) {
            opening.value = '';
        }
    }
}
async function writeMapped(collector: string, values: Parameters<Adapter['points']['write']>[1]) {
    const target = writing.value!;
    // 用户输入期间另一端可能换点。不能按打开窗口时的旧地址写入，也不能自动改写新点。
    const [current] = await bindingsFor(props.api, target.device, [target.property]);
    if (activeDevice.value !== target.device || !isGatewaySource(current) || current.collectorId !== collector || current.pointId !== target.id) {
        await loadPage();
        throw Error(t('GatewayBatch.writeBindingChanged'));
    }
    const response = await props.api.points.write(collector, values);
    if (response.success && !response.result?.some(p => p.pointId === target.id)) {
        throw Error(t('GatewayBatch.noWriteReply'));
    }
    return response;
}
function pickProperty(property: Entry) {
    const draft = drafts.get(property.id);
    if (draft) {
        picking.value = { property, collector: draft.collector, source: {
            collectorId: draft.collector.id, collectorName: draft.collector.name,
            pointId: draft.point.id, pointName: draft.point.name,
        } };
        return;
    }
    const binding = bound.value[property.id];
    const old = isGatewaySource(binding) ? binding : undefined;
    const collector = old ? collectors.value.get(old.collectorId) : undefined;
    const initialSource = editing.value ? editCollector.value || collector || lastCollector.value : old ? collector : lastCollector.value;
    picking.value = { property, collector: initialSource || (old ? { id: old.collectorId, name: old.collectorId } : undefined),
        source: old && { ...old, collectorName: collector?.name, pointName: pointFor(old)?.name } };
}
const preferredSource = computed(() => {
    if (lastCollector.value) {
        return lastCollector.value;
    }
    const ids = new Set(bindings.value?.filter(isGatewaySource).map(b => b.collectorId));
    return ids.size === 1 ? collectors.value.get([...ids][0]) : undefined;
});
async function savePoint(point: Entry, source: Entry) {
    const device = activeDevice.value, { property } = picking.value!;
    if (editing.value) {
        drafts.set(property.id, { point, collector: source });
        lastCollector.value = source;
        return;
    }
    await runMappingWrite(device, async (job) => {
        const [result] = await props.api.batch([{ deviceId: device, propertyId: property.id, collectorId: source.id, pointId: point.id }], true);
        if (result?.status !== 'applied') {
            throw Error(t(result?.reason ? 'GatewayBatch.reason.' + result.reason : 'GatewayBatch.incomplete'));
        }
        if (job.active() && device === activeDevice.value) {
            lastCollector.value = source;
        }
    });
}
// 切换目录不取消已明确提交的连接。写入固定目标设备；离开网关后不再发起后续写请求。
const runMappingWrite: RunMappingWrite = async (device, operation) => {
    if (savingLinks.value) {
        return;
    }
    const gateway = props.gatewayId;
    const job: MappingWrite = { active: () => mounted && props.gatewayId === gateway, modelChanged: false };
    savingLinks.value = true;
    try {
        await operation(job);
    }
    finally {
        try {
            if (job.active() && device === activeDevice.value) {
                if (job.modelChanged) {
                    await loadDevice();
                }
                else {
                    await loadPage();
                }
                if (job.active() && device === activeDevice.value && creating.value) {
                    mappingRevision.value++;
                }
            }
        }
        finally {
            savingLinks.value = false;
        }
    }
};
function startEditing() {
    clearSelection();
    editCollector.value = preferredSource.value;
    editing.value = true;
}
function cancelEditing() {
    editVersion++;
    editing.value = false;
    matching.value = false;
    matchHint.value = '';
    editError.value = '';
    drafts.clear();
}
async function matchPoints() {
    const collector = editCollector.value!;
    const current = ++editVersion;
    const planner = pointPlanner(props.api, activeDevice.value, collector.id, filtered.value, props.gatewayId);
    const candidates = new Map<string, Entry | null>();
    matching.value = true;
    matchHint.value = '';
    editError.value = '';
    try {
        for await (const part of pointPages(props.api, collector.id, [])) {
            if (current !== editVersion) {
                return;
            }
            for (const row of planner.match(part.data)) {
                if (row.target) {
                    candidates.set(row.target.id, !candidates.has(row.target.id) && !row.hint ? row : null);
                }
            }
        }
        let added = 0;
        for (const [property, point] of candidates) {
            if (point && !drafts.has(property)) {
                drafts.set(property, { point, collector });
                added++;
            }
        }
        matchHint.value = t(added ? 'GatewayBatch.matchedDrafts' : 'GatewayBatch.noNewMatches', {n:added});
    }
    catch (e) {
        if (current === editVersion) {
            editError.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (current === editVersion) {
            matching.value = false;
        }
    }
}
async function saveDrafts() {
    const device = activeDevice.value, current = editVersion, choices = [...drafts];
    editError.value = '';
    try {
        await runMappingWrite(device, async (job) => {
            let failure = '';
            for (let i = 0; job.active() && current === editVersion && i < choices.length; i += 200) {
                const part = choices.slice(i, i + 200);
                const results = await props.api.batch(part.map(([propertyId, { point, collector }]) => ({
                    deviceId: device, propertyId, collectorId: collector.id, pointId: point.id,
                })), true);
                if (!job.active() || current !== editVersion) {
                    return;
                }
                for (let j = 0; j < part.length; j++) {
                    const result = results[j];
                    if (result?.status === 'applied') {
                        drafts.delete(part[j][0]);
                    }
                    else if (!failure) {
                        failure = t(result?.reason ? 'GatewayBatch.reason.' + result.reason : 'GatewayBatch.incomplete');
                    }
                }
            }
            if (failure) {
                throw Error(failure);
            }
            if (job.active() && current === editVersion) {
                message.success(t('GatewayBatch.bindingsSaved', {n:choices.length}));
                cancelEditing();
            }
        });
    }
    catch (e) {
        if (current === editVersion) {
            editError.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
}
function openFile() { fileMulti.value = false; templateSource.value = preferredSource.value; fileOpen.value = true; dialogError.value = ''; }
function closePreview(finished = false) { preview.value = undefined; if (finished) {
    fileOpen.value = false;
} }
const headers = () => sheetFields.map(k => t('GatewayBatch.column.' + k));
async function downloadTemplate(collector: Entry) {
    preparing.value = true;
    dialogError.value = '';
    try {
        const rows: string[][] = [], byName = new Map<string, string>();
        if (fileDevice.value) {
            properties.value.forEach(p => byName.set(p.name, byName.has(p.name) ? '' : p.id));
        }
        for (let i = 0;; i++) {
            const result = await props.api.page('point', pageQuery('point', collector.id, i, 200));
            for (const p of result.data)
                rows.push([collector.id, p.id, p.pointKey || '', p.name, fileDevice.value, byName.get(p.name) || (fileDevice.value && p.pointKey && propertyNames.value.has(p.pointKey) ? p.pointKey : '')]);
            if (!result.data.length || (i + 1) * 200 >= result.total) {
                break;
            }
        }
        await sheet(t('GatewayBatch.pointSheet'), headers().map((name, i) => `${name} (${sheetFields[i]})`), rows);
    }
    catch (e) {
        dialogError.value = errorText(e, t('GatewayBatch.networkError'));
    }
    finally {
        preparing.value = false;
    }
}
async function importFile(file: File) {
    const current = generation;
    preparing.value = true;
    dialogError.value = '';
    try {
        const [first] = await readPointImport(file), [head, ...lines] = first?.rows || [];
        if (current !== generation) {
            return false;
        }
        const names = headers(), columns = sheetFields.map((k, i) => head?.findIndex(v => v.trim() === k || v.trim() === names[i] || v.trim().endsWith(`(${k})`)) ?? -1);
        if (!head || columns[0] < 0 || columns[5] < 0 || (!fileDevice.value && columns[4] < 0) || columns.slice(1, 4).every(i => i < 0)) {
            throw Error(t('GatewayBatch.badFile'));
        }
        const rows: Choice[] = [];
        lines.forEach((cells, i) => {
            if (!cells.some(c => c.trim())) {
                return;
            }
            const [collectorId, pointId, pointKey, pointName, d, propertyId] = columns.map(n => (cells[n] || '').trim()), deviceId = d || fileDevice.value;
            rows.push({ line: i + 2, collectorId, pointId, pointKey, pointName, deviceId, propertyId, propertyName: deviceId === activeDevice.value ? propertyNames.value.get(propertyId) : undefined });
        });
        if (!rows.length) {
            throw Error(t('GatewayBatch.emptyFile'));
        }
        preview.value = { title: file.name, rows };
    }
    catch (e) {
        dialogError.value = e instanceof Error && !['clipboardQuotes', 'importFormat'].includes(e.message) ? e.message : t('GatewayBatch.badFile');
    }
    finally {
        preparing.value = false;
    }
    return false;
}
</script>
<style scoped>
.mapping-workspace { container:mapping / inline-size; --mapping-gap:12px; --mapping-head-height:36px; --mapping-pane-height:clamp(15rem,calc(100dvh - var(--mapping-table-top,23rem) - 2rem),100dvh); min-width:0; padding-block:4px 12px; }
.mapping-layout { display:grid; align-items:start; min-width:0; }
.mapping-layout.with-directory { grid-template-columns:clamp(13.5rem,19%,17rem) minmax(0,1fr); column-gap:16px; row-gap:var(--mapping-gap); }
.connections { display:grid; align-content:start; gap:var(--mapping-gap); min-width:0; }
.with-directory > .device-directory,.with-directory > .connections { grid-row:1 / span 3; grid-template-rows:subgrid; align-self:stretch; }
.with-directory > .device-directory { grid-column:1; }
.with-directory > .connections { grid-column:2; }
.mapping-results { min-width:0; }
.with-directory .mapping-results { grid-row:3; }
.mapping-results > .ant-alert { margin-bottom:var(--mapping-gap); }
.heading,.tools,.buttons,.identity,.template { display:flex; align-items:center; gap:8px; min-width:0; }
.heading { min-height:32px; }
.tools,.template { justify-content:space-between; flex-wrap:wrap; }
.identity { flex:1 1 14rem; white-space:nowrap; }
.identity h3,.device-id,.cell-text { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.identity h3 { margin:0; min-width:0; font-size:16px; font-weight:600; }
.identity > span { color:var(--ink-3,#667085); font-size:12px; }
.identity > span:first-child { flex:none; }
.device-id { max-width:45%; min-width:3rem; padding-inline-start:8px; border-inline-start:1px solid var(--line,#e8ebef); }
.buttons,.template { flex-wrap:wrap; }
.tools > .buttons { margin-inline-start:auto; }
.tools > .edit-actions { width:auto; margin-inline-start:auto; }
.binding-tools { display:flex; align-items:center; flex-wrap:wrap; gap:8px; width:100%; }
.binding-tools > .catalog-field { width:clamp(12rem,26%,20rem); }
.binding-tools > .secondary { font-size:12px; }
.draft-point,.row-edit-actions { display:flex; align-items:center; gap:4px; min-width:0; }
.draft-point .ant-tag { flex:none; margin:0; }
.row-edit-actions .ant-btn { padding-inline:4px; }
.search { flex:1 1 16rem; max-width:34rem; min-width:0; }
.secondary,.template > span,.property-table :deep(td.property-id) { color:var(--ink-3,#667085); }
.cell-text { display:block; }
.sample { white-space:nowrap; font-variant-numeric:tabular-nums; }
.property-table :deep(.ant-table.ant-table-small .ant-table-thead > tr > th) { height:var(--mapping-head-height); padding:4px 8px; white-space:nowrap; }
.property-table :deep(.ant-table.ant-table-small .ant-table-tbody > tr > td) { height:44px; padding:4px 8px; vertical-align:middle; }
.property-table :deep(.table-actions) { flex-wrap:nowrap; gap:4px; }
.property-table { height:var(--mapping-pane-height); }
.model-loading { display:block; margin:32px auto; }
.mapping-empty { margin:24px auto; }
.mapping-empty p { color:var(--ink-3,#667085); }
.template .catalog-field { flex:1 1 10rem; }
.file-panel { display:grid; gap:12px; padding-top:8px; }
.file-panel :deep(.ant-upload-drag) { padding:14px 8px; }
@container mapping (max-width:58rem) {
  .mapping-layout.with-directory { grid-template-columns:minmax(0,1fr); }
  .with-directory > .device-directory,.with-directory > .connections { grid-column:1; grid-row:auto; grid-template-rows:none; }
  .with-directory .mapping-results { grid-row:auto; }
}
@container mapping (max-width:36rem) {
  .tools { align-items:flex-start; }
  .tools .search { flex-basis:100%; max-width:none; }
  .tools > .buttons { margin-inline-start:0; gap:4px; }
}
</style>
