<template>
  <section class="mapping-workspace" :class="{'has-pending':reviewing}" :style="tableHost ? {'--mapping-table-top': `${Math.max(0, tableTop)}px`} : undefined">
    <div class="mapping-layout">
      <header class="mapping-context">
        <div class="context-selectors" :class="{'single-source':device}">
          <div v-if="!device" class="context-field target-field">
            <span class="context-label">{{ t('GatewayBatch.device') }}</span>
            <DeviceDirectory :key="gatewayId" :api="api" :gateway-id="gatewayId" :value="selectedDevice" :disabled="unbinding"
              @select="d => selectedDevice = d" @loading="v => directoryLoading = v" />
          </div>
          <AIcon v-if="!device" class="context-link" type="LinkOutlined" />
          <div class="context-field source-field">
            <span class="context-label">{{ t('GatewayBatch.collector') }}</span>
            <CatalogField :key="gatewayId" :value="currentCollector" :bordered="false" kind="collector" :api="api" :gateway-id="gatewayId" :placeholder="t('GatewayBatch.pickCollector')" :disabled="!activeDevice" @update:value="chooseCollector" />
          </div>
        </div>
        <a-tooltip :title="t('GatewayBatch.editBindingsHint')">
          <a-button class="match-action" :type="reviewing ? 'default' : 'primary'" :disabled="!currentCollector || !modelReady || loading || savingLinks || unbinding" :loading="matching" @click="matchPoints"><template #icon><AIcon type="ThunderboltOutlined" /></template>{{ t('GatewayBatch.matchPoints') }}</a-button>
        </a-tooltip>
      </header>
      <section v-if="activeDevice" class="connections">
        <div class="tools">
          <a-segmented v-if="reviewing" v-model:value="reviewFilter" class="match-filter" :options="reviewOptions" :disabled="savingLinks || matching" />
          <ConditionFilter v-if="!emptyDevice" :key="activeDevice" v-model="propertyDraft" class="search" :fields="propertyFields" :disabled="unbinding || matching || savingLinks"
            :placeholder="t('GatewayBatch.searchProperty')" @change="filterProperties" />
          <div v-if="unbinding" class="buttons" role="status">
            <span>{{ t('GatewayBatch.disconnecting', {n:completed,total:requested}) }}</span>
            <a-button :disabled="stopping" @click="stopping=true">{{ t(stopping ? 'GatewayBatch.stopping' : 'GatewayBatch.stopAfter') }}</a-button>
          </div>
          <div v-else-if="selected.size || counting" class="buttons">
            <a-button v-if="filtered.length > size" type="link" :loading="counting" @click="selectMatching">{{ t(matchProperty ? 'GatewayBatch.selectFilteredLinks' : 'GatewayBatch.scopeDevice') }}</a-button>
            <a-button :disabled="counting || !selected.size" danger type="primary" @click="unbindMappings([...selected.values()])">{{ t('GatewayBatch.disconnectCount',{n:selected.size}) }}</a-button>
            <a-button @click="clearSelection">{{ t('GatewayBatch.cancelSelection') }}</a-button>
          </div>
          <div v-else class="buttons">
            <a-button type="text" :disabled="savingLinks || loading || matching" @click="openFile"><template #icon><AIcon type="ImportOutlined" /></template>{{ t('GatewayBatch.excel') }}</a-button>
            <a-tooltip v-if="!emptyDevice" :title="t('GatewayBatch.refresh')"><a-button :aria-label="t('GatewayBatch.refresh')" :loading="loading" @click="loadDevice"><template #icon><AIcon type="ReloadOutlined" /></template></a-button></a-tooltip>
          </div>
        </div>
        <div ref="tableHost" class="mapping-results">
          <a-alert v-if="streamError" type="warning" show-icon :message="streamError" />
          <a-alert v-if="error || selectionError || editError" type="error" :message="error || selectionError || editError" show-icon />
          <a-empty v-if="emptyDevice" class="mapping-empty" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t('GatewayBatch.noAttributesYet')">
            <p>{{ t('GatewayBatch.emptyMappingHint') }}</p>
          </a-empty>
          <a-spin v-else-if="!modelReady && modelLoading" class="model-loading" />
          <j-pro-table v-else-if="modelReady" ref="tableRef" mode="TABLE" row-key="key" class="property-table" size="small" table-layout="fixed"
            :columns="columns" :request="queryProperties" :params="tableParams" :pagination="{disabled:unbinding || savingLinks}" :scroll="{x:compact ? 650 : 840}"
            :body-style="{padding:0}" :alert-show="false">
            <template #headerCell="{column}">
              <template v-if="column.key==='selected'">
                <a-checkbox v-if="reviewing" :aria-label="t('GatewayBatch.selectPageFields')" :title="t('GatewayBatch.selectPageFields')" :checked="!!pageNewRows.length && pageNewSelected === pageNewRows.length" :indeterminate="pageNewSelected > 0 && pageNewSelected < pageNewRows.length" :disabled="!pageNewRows.length || savingLinks || matching || !canCreate" @change="selectNewRows(pageNewRows, $event.target.checked)" />
                <a-checkbox v-else :aria-label="t('GatewayBatch.selectPageLinks')" :title="t('GatewayBatch.selectPageLinks')" :checked="!!bindings?.length && onPageSelected === bindings.length" :indeterminate="onPageSelected > 0 && onPageSelected < (bindings?.length || 0)" :disabled="!bindings?.length || loading || counting || unbinding || savingLinks" @change="togglePage($event.target.checked)" />
              </template>
              <span v-else-if="column.key==='sample'" :title="t('GatewayBatch.valueHint.' + api.valueSource)">{{ t('GatewayBatch.value.' + api.valueSource) }}</span>
              <template v-else>{{ column.title }}</template>
            </template>
            <template #selected="{row:r}">
              <a-checkbox v-if="r.addition" :aria-label="t('GatewayBatch.chooseNewProperty',{name:r.name})" :checked="!!rowDraft(r)" :disabled="!r.addition.point.field || !canCreate || savingLinks || matching" @change="selectNewRow(r, $event.target.checked)" />
              <a-checkbox v-else-if="bound[r.id] && !reviewing" :aria-label="t('GatewayBatch.chooseUnbind', {name:r.name})" :checked="selected.has(r.id)" :disabled="loading || counting || unbinding || savingLinks" @change="toggle(bound[r.id], $event.target.checked)" />
            </template>
            <template #attribute="{row:r}">
              <span class="cell-text" :title="r.name + ' · ' + propertyId(r)">{{ r.name }}</span>
              <div v-if="r.addition" class="new-property-meta"><a-tag :color="rowDraft(r) ? 'processing' : undefined">{{ t(rowDraft(r) ? 'GatewayBatch.newPropertyPending' : r.addition.point.field ? 'GatewayBatch.newProperty' : 'GatewayBatch.unmatchedPoint') }}</a-tag><small>{{ r.addition.point.field?.valueType.type }}</small></div>
            </template>
            <template #identifier="{row:r}"><span class="cell-text secondary" :title="propertyId(r)">{{ propertyId(r) }}</span></template>
            <template #collector="{row:r}">
              <span v-if="r.addition" class="cell-text" :title="r.addition.collector.id">{{ r.addition.collector.name }}</span>
              <template v-else>
                <span class="cell-text" :class="{'previous-source':drafts.has(r.id)}" :title="sourceTitle(r.id, 'collector')">{{ (isGatewaySource(bound[r.id]) && collectorLabels.get(bound[r.id].collectorId)) || bound[r.id]?.collectorId || '—' }}</span>
                <span v-if="drafts.has(r.id)" class="cell-text proposed-source" :title="drafts.get(r.id)?.collector.id">{{ drafts.get(r.id)?.collector.name }}</span>
              </template>
            </template>
            <template #point="{row:r}">
              <span v-if="r.addition" class="cell-text" :title="r.addition.point.id">{{ r.addition.point.name }}</span>
              <template v-else>
                <span v-if="bound[r.id]" class="cell-text" :class="{'previous-source':drafts.has(r.id)}" :title="sourceTitle(r.id, 'point')">{{ pointFor(bound[r.id])?.name || bound[r.id].pointId }}</span>
                <span v-else class="cell-text secondary">{{ bindings ? t('GatewayBatch.noSource') : '—' }}</span>
                <div v-if="drafts.has(r.id)" class="draft-point"><span class="cell-text proposed-source" :title="drafts.get(r.id)?.point.id">{{ drafts.get(r.id)?.point.name }}</span><a-tag color="processing">{{ t('GatewayBatch.pendingSave') }}</a-tag></div>
              </template>
            </template>
            <template #sample="{row:r}">
                <span v-if="latest.has(r.id)" class="cell-text sample" :title="latest.get(r.id)?.text">{{ latest.get(r.id)?.text }}</span>
                <span v-else class="cell-text secondary" :title="bound[r.id] ? t('GatewayBatch.valueHint.' + api.valueSource) : undefined">{{ bound[r.id] ? t('GatewayBatch.noValue.' + api.valueSource) : '—' }}</span></template>
            <template #time="{row:r}">
              <time class="sample secondary" :title="latest.get(r.id)?.fullTime">{{ latest.get(r.id)?.time || '—' }}</time></template>
            <template #actions="{row:r}">
              <template v-if="r.addition">
                <a-button v-if="rowDraft(r)" type="link" size="small" :disabled="savingLinks" @click="cancelDraft(r)">{{ t('GatewayBatch.cancelAdjustment') }}</a-button>
                <span v-else-if="newPropertyHint(r)" class="new-property-hint" :title="newPropertyHint(r)">{{ newPropertyHint(r) }}</span>
              </template>
              <TableActions v-else>
                <TableActionsItem v-if="can(pointFor(bound[r.id]),'read')" :common="!drafts.has(r.id)">
                  <a-button size="small" type="text" :aria-label="t('GatewayBatch.readPoint')" :title="t('GatewayBatch.readPoint')" :loading="reading.has(r.id)" @click="readValue(r.id)"><template v-if="!compact" #icon><AIcon type="SyncOutlined" /></template><span>{{ t('GatewayBatch.readPoint') }}</span></a-button>
                </TableActionsItem>
                <TableActionsItem v-if="can(pointFor(bound[r.id]),'write')" :common="!drafts.has(r.id)">
                  <a-button size="small" type="text" :disabled="unbinding" :aria-label="t('GatewayBatch.writePoint')" :title="t('GatewayBatch.writePoint')" :loading="opening===r.id" @click="openWrite(r.id)"><template v-if="!compact" #icon><AIcon type="FormOutlined" /></template><span>{{ t('GatewayBatch.writePoint') }}</span></a-button>
                </TableActionsItem>
                <TableActionsItem :common="drafts.has(r.id) || !bound[r.id] || !can(pointFor(bound[r.id]),'read') && !can(pointFor(bound[r.id]),'write')">
                  <a-button type="text" size="small" :title="drafts.has(r.id) ? t('GatewayBatch.pickPointFor',{name:r.name}) : undefined" :disabled="loading || savingLinks || unbinding || !bindings" @click="pickProperty(r)"><template v-if="!drafts.has(r.id)" #icon><AIcon :type="bound[r.id] ? 'SwapOutlined' : 'LinkOutlined'" /></template>{{ t(drafts.has(r.id) ? 'GatewayBatch.adjustPoint' : bound[r.id] ? 'GatewayBatch.changePoint' : 'GatewayBatch.pickPoint') }}</a-button>
                </TableActionsItem>
                <TableActionsItem v-if="drafts.has(r.id)" common>
                  <a-button type="link" size="small" :disabled="savingLinks" @click="cancelDraft(r)">{{ t('GatewayBatch.cancelAdjustment') }}</a-button>
                </TableActionsItem>
              </TableActions></template>
            <template #emptyText><a-empty :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(loading ? 'GatewayBatch.loading' : 'GatewayBatch.noResults')" /></template>
          </j-pro-table>
        </div>
        <StickyActionBar v-if="reviewing" position="bottom" class="pending-actions">
          <template #hint>
            <div class="pending-summary">
              <span>{{ drafts.size ? t('GatewayBatch.pendingChanges', {bindings:drafts.size - newCount, added:newCount}) : t('GatewayBatch.selectNewHint') }}</span>
              <a-button v-if="newRows.length && reviewFilter !== 'new'" type="link" size="small" :disabled="savingLinks || matching" @click="reviewFilter='new'"><template #icon><AIcon type="PlusOutlined" /></template>{{ t('GatewayBatch.newCount', {n:newRows.length}) }}</a-button>
              <a-button v-else-if="newRows.length" type="link" size="small" :disabled="savingLinks || matching || !canCreate" @click="selectNewRows(newRows, true)">{{ t('GatewayBatch.selectNewProperties') }}</a-button>
            </div>
          </template>
          <a-button :disabled="savingLinks" @click="clearDrafts">{{ t('GatewayBatch.clearCandidates') }}</a-button>
          <a-button type="primary" :disabled="!drafts.size || matching || unbinding || !!newCount && !canCreate" :loading="savingLinks" @click="saveDrafts">{{ newCount ? t('GatewayBatch.createAndBind') : t('GatewayBatch.saveBindings', {n:drafts.size}) }}</a-button>
        </StickyActionBar>
      </section>
      <a-empty v-else-if="!directoryLoading" class="mapping-empty" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t('GatewayBatch.pickDevice')" />
    </div>
    <CatalogSelect v-if="picking" :key="picking.property.id" :api="api" :device-id="activeDevice" :device-name="target?.name" :property="picking.property" :collector="picking.collector" :current="picking.source" :draft="picking.pending"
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
import { pointPages, pointPlanner, propertyPlanner, type PropertyRow } from './pointConnections';
import { bindingsFor, disconnectSelected, errorText, catalogLabels, pageQuery, tablePage, type RunMappingWrite, type MappingWrite, type TableQuery, sheet, sheetFields, type Adapter, type Binding, type Choice, type DeviceProperty, type Entry } from './model';
import { readPointImport } from '../../utils/pointBatchImport';
const props = defineProps<{
    gatewayId: string;
    device?: Entry;
    api: Adapter;
}>();
const { t } = useI18n(), selectedDevice = ref<Entry>();
const writing = shallowRef<PointDetail & {
    property: string;
    device: string;
}>(), opening = ref(''), templateSource = ref<Entry>();
const reading = ref(new Set<string>());
const target = computed(() => props.device || selectedDevice.value);
const activeDevice = computed(() => target.value?.id || '');
const deviceInactive = computed(() => { const state = target.value?.state; return (typeof state === 'string' ? state : state?.value) === 'notActive'; });
const directoryLoading = ref(!props.device), modelReady = ref(false);
const selectedCollector = shallowRef<Entry>(), matching = ref(false), editError = ref('');
type BindingDraft = { point: Entry; collector: Entry; manual?: boolean; field?: DeviceProperty };
type Addition = { point: PropertyRow; collector: Entry };
type MappingRow = Entry & { addition?: Addition };
const drafts = shallowRef(shallowReactive(new Map<string, BindingDraft>()));
const draftsByDevice = new Map<string, Map<string, BindingDraft>>(), sourcesByDevice = new Map<string, Entry>();
const additions = shallowRef<Addition[]>([]), additionsByDevice = new Map<string, Addition[]>();
const reviewFilter = ref<'all' | 'pending' | 'new'>('all');
let matchVersion = 0;
const picking = shallowRef<{
    property: Entry;
    pending?: boolean;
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
    { key: 'selected', width: 38, align: 'center', scopedSlots: true },
    { key: 'attribute', title: t('GatewayBatch.attribute'), scopedSlots: true },
    ...(!compact.value ? [{ key: 'identifier', title: t('GatewayBatch.column.propertyId'), scopedSlots: true }] : []),
    { key: 'collector', title: t('GatewayBatch.edgeCollector'), width: compact.value ? '20%' : '17%', scopedSlots: true },
    { key: 'point', title: t('GatewayBatch.sourcePoint'), scopedSlots: true },
    { key: 'sample', title: t('GatewayBatch.value.' + props.api.valueSource), width: compact.value ? 86 : '13%', scopedSlots: true },
    { key: 'time', title: t('GatewayBatch.sampleTime'), width: compact.value ? 88 : 102, scopedSlots: true },
    { key: 'actions', title: t('GatewayBatch.actions'), width: compact.value ? 160 : 190, scopedSlots: true },
]);
const { fields: propertyFields, draft: propertyDraft, match: matchProperty, apply: filterProperties, clear: clearPropertyFilter } = usePropertyFilter();
const filtered = computed(() => matchProperty.value ? properties.value.filter(matchProperty.value) : properties.value);
const additionRows = computed<MappingRow[]>(() => additions.value
    .filter(({ point }) => !point.field || !propertyNames.value.has(point.field.id))
    .map(addition => ({ id: `new:${addition.collector.id}:${addition.point.id}`, name: addition.point.field?.name || addition.point.name, addition })));
const newRows = computed(() => additionRows.value.filter(row => !matchProperty.value || matchProperty.value({ ...row, id: propertyId(row) })));
const reviewing = computed(() => !!drafts.value.size || !!additionRows.value.length);
const newCount = computed(() => [...drafts.value.values()].filter(draft => draft.field).length);
const displayRows = computed<MappingRow[]>(() => {
    const rows = reviewFilter.value === 'new' ? newRows.value : [...filtered.value, ...newRows.value];
    return reviewFilter.value === 'pending' ? rows.filter(row => rowDraft(row)) : rows;
});
const pageRows = computed(() => displayRows.value.slice((page.value - 1) * size.value, page.value * size.value));
const newFieldCounts = computed(() => {
    const counts = new Map<string, number>();
    for (const row of newRows.value) {
        if (row.addition?.point.field) {
            const id = row.addition.point.field.id;
            counts.set(id, (counts.get(id) || 0) + 1);
        }
    }
    return counts;
});
const pageNewRows = computed(() => pageRows.value.filter(row => row.addition?.point.field && (newFieldCounts.value.get(propertyId(row)) === 1 || rowDraft(row))));
const pageNewSelected = computed(() => pageNewRows.value.filter(row => rowDraft(row)).length);
const reviewOptions = computed(() => [
    { value: 'all', label: t('GatewayBatch.allProperties') },
    { value: 'pending', label: t('GatewayBatch.pendingCount', {n:drafts.value.size}) },
    { value: 'new', label: t('GatewayBatch.newCount', {n:newRows.value.length}) },
]);
const modelLoading = ref(false), rowsLoading = ref(false), loading = computed(() => modelLoading.value || rowsLoading.value);
const error = ref(''), dialogError = ref(''), preparing = ref(false), fileOpen = ref(false);
const fileMulti = ref(false), fileDevice = computed(() => fileMulti.value ? '' : activeDevice.value);
const emptyDevice = computed(() => modelReady.value && !properties.value.length && !additionRows.value.length && !error.value);
const preview = shallowRef<{
    title: string;
    rows: Choice[];
}>();
const selected = ref(new Map<string, Binding>()), counting = ref(false), unbinding = ref(false);
const savingLinks = ref(false);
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
watch([target, bindings, visible], ([device, rows, active], _, cleanup) => {
    latest.clear();
    streamError.value = '';
    if (!device || !rows?.length || !active) {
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
    const current = selectionVersion, device = activeDevice.value, pending = drafts.value;
    const isCurrent = () => current === selectionVersion;
    let removed = 0;
    requested.value = chosen.length;
    completed.value = 0;
    stopping.value = false;
    unbinding.value = true;
    selectionError.value = '';
    try {
        await disconnectSelected(props.api, device, chosen, () => isCurrent() && !stopping.value, row => {
            if (!isCurrent()) {
                return;
            }
            completed.value++;
            removed++;
            pending.delete(row.metadataId);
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
    page.value = Math.min(query.pageIndex + 1, Math.ceil(displayRows.value.length / size.value) || 1);
    const result = tablePage(pageRows.value, displayRows.value.length, { ...query, pageIndex: page.value - 1 });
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
    const current = ++pageVersion, ids = pageRows.value.filter(row => !row.addition).map(p => p.id), key = JSON.stringify([activeDevice.value, ids]);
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
watch(() => props.gatewayId, () => {
    selectedDevice.value = undefined;
    draftsByDevice.clear();
    sourcesByDevice.clear();
    additionsByDevice.clear();
});
watch([activeDevice, () => props.gatewayId], ([id]) => {
    modelReady.value = false;
    rowsLoading.value = false;
    resetMatching();
    drafts.value = draftsByDevice.get(id) || shallowReactive(new Map<string, BindingDraft>());
    if (id) {
        draftsByDevice.set(id, drafts.value);
    }
    additions.value = additionsByDevice.get(id) || [];
    reviewFilter.value = 'all';
    selectedCollector.value = sourcesByDevice.get(id);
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
    preview.value = undefined;
    fileOpen.value = false;
    bindings.value = undefined;
    properties.value = [];
    collectors.value = new Map();
    points.value = new Map();
    loadDevice();
}, { immediate: true });
watch(matchProperty, () => { clearSelection(); tableParams.value = {}; }, { flush: 'sync' });
watch(reviewFilter, () => { tableParams.value = {}; });
watch(reviewing, active => {
    if (!active) {
        reviewFilter.value = 'all';
    }
});
onBeforeUnmount(() => { mounted = false; matchVersion++; selectionVersion++; generation++; pageVersion++; });
async function readValue(id: string) {
    const b = bound.value[id], current = pageVersion, pending = reading.value;
    if (!b || pending.has(id)) {
        return;
    }
    pending.add(id);
    try {
        const sample = await props.api.points.read(b.collectorId, b.pointId);
        if (current !== pageVersion) {
            return;
        }
        if (!sample) {
            throw Error(t('GatewayBatch.noReply'));
        }
        message.success(t('GatewayBatch.readResult', { name: propertyNames.value.get(id) || id,
            value: formatPointValue(sample.parsedData ?? sample.parseData, '—'), time: sample.timestamp == null ? '—' : dayjs(sample.timestamp).format('HH:mm:ss') }));
    }
    catch (e) {
        if (current === pageVersion) {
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
    const draft = drafts.value.get(property.id);
    if (draft) {
        picking.value = { property, pending: true, collector: draft.collector, source: {
            collectorId: draft.collector.id, collectorName: draft.collector.name,
            pointId: draft.point.id, pointName: draft.point.name,
        } };
        return;
    }
    const binding = bound.value[property.id];
    const old = isGatewaySource(binding) ? binding : undefined;
    const collector = old ? collectors.value.get(old.collectorId) : undefined;
    const initialSource = currentCollector.value || collector;
    picking.value = { property, collector: initialSource || (old ? { id: old.collectorId, name: old.collectorId } : undefined),
        source: old && { ...old, collectorName: collector?.name, pointName: pointFor(old)?.name } };
}
const preferredSource = computed(() => {
    const ids = new Set(bindings.value?.filter(isGatewaySource).map(b => b.collectorId));
    return ids.size === 1 ? collectors.value.get([...ids][0]) : undefined;
});
const currentCollector = computed(() => selectedCollector.value || preferredSource.value);
async function savePoint(point: Entry, source: Entry) {
    const device = activeDevice.value, { property, pending } = picking.value!;
    if (pending) {
        drafts.value.set(property.id, { point, collector: source, manual: true });
        chooseCollector(source);
        return;
    }
    await runMappingWrite(device, async (job) => {
        const [result] = await props.api.batch([{ deviceId: device, propertyId: property.id, collectorId: source.id, pointId: point.id }], true);
        if (result?.status !== 'applied') {
            throw Error(t(result?.reason ? 'GatewayBatch.reason.' + result.reason : 'GatewayBatch.incomplete'));
        }
        if (job.active() && device === activeDevice.value) {
            chooseCollector(source);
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
            }
        }
        finally {
            savingLinks.value = false;
        }
    }
};
function resetMatching() {
    matchVersion++;
    matching.value = false;
    editError.value = '';
}
function chooseCollector(collector?: Entry) {
    resetMatching();
    selectedCollector.value = collector;
    if (collector) {
        sourcesByDevice.set(activeDevice.value, collector);
    }
    else {
        sourcesByDevice.delete(activeDevice.value);
    }
}
function clearDrafts() {
    resetMatching();
    drafts.value.clear();
    additions.value = [];
    additionsByDevice.delete(activeDevice.value);
    reviewFilter.value = 'all';
    tableParams.value = {};
}
function propertyId(row: MappingRow) {
    return row.addition ? row.addition.point.field?.id || row.addition.point.pointKey || '—' : row.id;
}
function rowDraft(row: MappingRow) {
    const draft = drafts.value.get(propertyId(row));
    if (!row.addition || draft?.point.id === row.addition.point.id && draft.collector.id === row.addition.collector.id) {
        return draft;
    }
}
function newPropertyHint(row: MappingRow) {
    if (!canCreate.value) {
        return t(props.api.createWhenInactiveOnly ? 'GatewayBatch.createInactiveHint' : 'GatewayBatch.noModelSave');
    }
    const point = row.addition!.point;
    if (point.field && drafts.value.has(point.field.id)) {
        return t('GatewayBatch.fieldIdSelected');
    }
    if (point.field && newFieldCounts.value.get(point.field.id)! > 1) {
        return t('GatewayBatch.chooseOneField');
    }
    return point.hint ? t('GatewayBatch.' + point.hint) : '';
}
function selectNewRow(row: MappingRow, checked: boolean) {
    const { point, collector } = row.addition!;
    if (checked) {
        drafts.value.set(point.field!.id, { point, collector, field: point.field });
    }
    else if (rowDraft(row)) {
        drafts.value.delete(point.field!.id);
    }
    if (reviewFilter.value === 'pending') {
        tableParams.value = {};
    }
}
function selectNewRows(rows: MappingRow[], checked: boolean) {
    const choices = new Map<string, MappingRow | null>();
    for (const row of rows) {
        const field = row.addition?.point.field;
        if (field) {
            choices.set(field.id, choices.has(field.id) ? null : row);
        }
    }
    for (const row of rows) {
        const field = row.addition?.point.field;
        if (field && (!checked || choices.get(field.id) === row && !drafts.value.has(field.id))) {
            selectNewRow(row, checked);
        }
    }
}
function cancelDraft(row: MappingRow) {
    drafts.value.delete(propertyId(row));
    if (reviewFilter.value === 'pending') {
        tableParams.value = {};
    }
}
async function matchPoints() {
    const collector = currentCollector.value!;
    const current = ++matchVersion;
    const targets = filtered.value;
    const plan = canCreate.value
        ? propertyPlanner(props.api, activeDevice.value, collector.id, properties.value, t, props.gatewayId)
        : pointPlanner(props.api, activeDevice.value, collector.id, properties.value, props.gatewayId).page;
    const candidates = new Map<string, PropertyRow | null>();
    const missing: Addition[] = [];
    clearSelection();
    matching.value = true;
    editError.value = '';
    try {
        for await (const part of pointPages(props.api, collector.id, [], canCreate.value)) {
            if (current !== matchVersion) {
                return;
            }
            const rows: PropertyRow[] = await plan(part.data);
            if (current !== matchVersion) {
                return;
            }
            for (const row of rows) {
                if (row.target) {
                    candidates.set(row.target.id, !candidates.has(row.target.id) && !row.hint ? row : null);
                }
                else if (!row.linked.length) {
                    missing.push({ point: row, collector });
                }
            }
        }
        let added = 0;
        for (const property of targets) {
            if (drafts.value.get(property.id)?.manual) {
                continue;
            }
            const point = candidates.get(property.id);
            if (point && point.source?.pointId !== point.id) {
                drafts.value.set(property.id, { point, collector });
                added++;
            }
            else {
                drafts.value.delete(property.id);
            }
        }
        const retained = additions.value.filter(addition => addition.collector.id !== collector.id && drafts.value.get(addition.point.field?.id || '')?.point.id === addition.point.id);
        additions.value = [...retained, ...missing];
        additionsByDevice.set(activeDevice.value, additions.value);
        tableParams.value = {};
        if (!added && !missing.length) {
            message.info(t('GatewayBatch.noNewMatches'));
        }
    }
    catch (e) {
        if (current === matchVersion) {
            editError.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (current === matchVersion) {
            matching.value = false;
        }
    }
}
async function saveDrafts() {
    const device = activeDevice.value, gateway = props.gatewayId, deviceName = target.value!.name, pending = drafts.value, choices = [...pending];
    editError.value = '';
    try {
        await runMappingWrite(device, async (job) => {
            const fields = choices.flatMap(([, draft]) => draft.field ? [draft.field] : []);
            if (fields.length) {
                job.modelChanged = true;
                await props.api.addProperties!(device, fields);
                for (const [property, draft] of choices) {
                    if (draft.field) {
                        pending.set(property, { ...draft, field: undefined });
                    }
                }
            }
            let failure = '';
            for (let i = 0; job.active() && i < choices.length; i += 200) {
                const part = choices.slice(i, i + 200);
                const results = await props.api.batch(part.map(([propertyId, { point, collector }]) => ({
                    deviceId: device, propertyId, collectorId: collector.id, pointId: point.id,
                })), true);
                if (!job.active()) {
                    return;
                }
                for (let j = 0; j < part.length; j++) {
                    const result = results[j];
                    if (result?.status === 'applied') {
                        pending.delete(part[j][0]);
                    }
                    else if (!failure) {
                        failure = t(result?.reason ? 'GatewayBatch.reason.' + result.reason : 'GatewayBatch.incomplete');
                    }
                }
            }
            if (failure) {
                throw Error(failure);
            }
            if (job.active()) {
                message.success(t('GatewayBatch.deviceBindingsSaved', {name:deviceName, n:choices.length}));
            }
        });
    }
    catch (e) {
        if (mounted && props.gatewayId === gateway) {
            if (device === activeDevice.value) {
                editError.value = errorText(e, t('GatewayBatch.networkError'));
            }
            else {
                message.error(deviceName + ': ' + errorText(e, t('GatewayBatch.networkError')));
            }
        }
    }
}
function openFile() { fileMulti.value = false; templateSource.value = currentCollector.value; fileOpen.value = true; dialogError.value = ''; }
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
.mapping-workspace { container:mapping / inline-size; --mapping-gap:12px; --mapping-head-height:36px; --mapping-pane-height:clamp(15rem,calc(100dvh - var(--mapping-table-top,23rem) - 2rem - var(--mapping-footer-height,0px)),100dvh); min-width:0; padding-block:4px 12px; }
.mapping-workspace.has-pending { --mapping-footer-height:56px; }
.mapping-layout { display:grid; align-items:start; gap:12px; min-width:0; }
.mapping-context { display:flex; align-items:center; gap:16px; padding-block:0 4px; }
.context-selectors { display:flex; align-items:center; flex:0 1 52rem; min-width:0; gap:4px; padding:4px; border:1px solid var(--ant-color-border-secondary,#e8ebef); border-radius:8px; background:var(--ant-color-bg-container,#fff); }
.context-selectors.single-source { flex-basis:26rem; }
.context-field { display:flex; align-items:center; gap:4px; min-width:0; flex:1 1 0; border-radius:4px; }
.context-field:hover { background:var(--ant-color-fill-quaternary,#fafbfc); }
.context-field:focus-within { background:var(--ant-color-primary-bg,#e6f4ff); }
.context-field > :last-child { flex:1; min-width:0; }
.context-label { flex:none; padding-inline-start:8px; font-size:12px; white-space:nowrap; color:var(--ant-color-text-secondary,#667085); }
.context-field :deep(.ant-select-selector) { font-size:14px; font-weight:500; }
.context-link { flex:none; margin-inline:4px; color:var(--ant-color-text-tertiary,#8793a1); font-size:14px; }
.match-action { margin-inline-start:auto; flex:none; }
.match-filter { flex:none; padding:3px; background:var(--ant-color-fill-quaternary,#f5f7f9); }
.connections { display:grid; align-content:start; gap:var(--mapping-gap); min-width:0; }
.mapping-results { min-width:0; }
.mapping-results > .ant-alert { margin-bottom:var(--mapping-gap); }
.tools,.buttons,.template { display:flex; align-items:center; gap:8px; min-width:0; }
.tools,.template { justify-content:space-between; flex-wrap:wrap; }
.cell-text { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.buttons,.template { flex-wrap:wrap; }
.tools > .buttons { margin-inline-start:auto; }
.draft-point { display:flex; align-items:center; gap:4px; min-width:0; margin-top:3px; }
.draft-point .ant-tag { flex:none; margin:0; }
.proposed-source { color:var(--ant-color-primary,#1677ff); font-size:12px; line-height:22px; }
.previous-source { color:var(--ant-color-text-tertiary,#8793a1); font-size:12px; text-decoration:line-through; }
.new-property-meta { display:flex; align-items:center; gap:6px; color:var(--ant-color-text-tertiary,#8793a1); }
.new-property-meta .ant-tag { margin:0; font-size:11px; line-height:16px; }
.new-property-hint { display:block; color:var(--ant-color-text-tertiary,#8793a1); font-size:12px; line-height:18px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pending-actions { min-height:44px; padding:8px 0; box-shadow:none; }
.pending-summary { display:flex; align-items:center; gap:4px 12px; flex-wrap:wrap; }
.pending-summary .ant-btn { padding-inline:0; }
.search { flex:1 1 16rem; max-width:34rem; min-width:0; }
.has-pending .search { flex-basis:12rem; }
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
@container mapping (max-width:48rem) {
  .mapping-context { flex-wrap:wrap; }
  .context-selectors { flex:1 1 28rem; }
}
@container mapping (max-width:36rem) {
  .context-selectors { flex-wrap:wrap; }
  .context-field { flex-basis:100%; }
  .context-link { display:none; }
  .target-field + .context-link + .source-field { border-top:1px solid var(--ant-color-border-secondary,#e8ebef); }
  .tools { align-items:flex-start; }
  .tools .search { flex-basis:100%; max-width:none; }
  .tools > .buttons { margin-inline-start:0; gap:4px; }
}
</style>
