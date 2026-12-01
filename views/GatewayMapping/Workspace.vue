<template>
  <section class="mapping-workspace">
    <a-tabs v-model:activeKey="tab" @change="error = ''">
      <a-tab-pane key="device" :tab="t('GatewayBatch.configure')">
        <div class="mapping-panel">
          <CatalogSelect v-if="!activeDevice" inline kind="device" :api="api" :gateway-id="gatewayId" :title="t('GatewayBatch.gatewayDevices')" :select-text="t('GatewayBatch.openDevice')" @update:value="selectDevice" />
          <template v-else>
            <div v-if="selectedDevice && !deviceId" class="scope-field"><span>{{ t('GatewayBatch.targetDevice') }}</span><strong>{{ selectedDevice.name }}</strong>
              <a-button v-if="!autoSource" type="link" size="small" @click="selectDevice()">{{ t('GatewayBatch.switchDevice') }}</a-button></div>
            <Preview v-if="autoSource" :key="JSON.stringify([activeDevice, autoSource.id, matchBy])" :api="api" :gateway-id="gatewayId" :rows="autoRows" :locked="activeDevice" :source="autoSource" :match-by="matchBy" :property-names="propertyNames" :chosen="drafts"
              @corrected="setDraft" @busy="autoBusy = $event" @close="autoSource = undefined" @saved="refreshSaved">
              <template #context="{ busy }"><div class="match-controls">
                <div class="scope-field"><span>{{ t('GatewayBatch.collector') }}</span><CatalogSelect :value="autoSource" kind="collector" :api="api" :gateway-id="gatewayId" :title="t('GatewayBatch.switchCollector')" :disabled="busy" @update:value="autoSource = $event" /></div>
                <a-radio-group v-model:value="matchBy" :disabled="busy" :aria-label="t('GatewayBatch.matchBy')"><a-radio-button value="name">{{ t('GatewayBatch.matchName') }}</a-radio-button><a-radio-button value="id">{{ t('GatewayBatch.matchId') }}</a-radio-button></a-radio-group>
              </div></template>
            </Preview>
            <template v-else>
              <ResponsiveToolbar>
                <template #search><WorkspaceSearch v-model:value="keyword" class="attribute-search" :label="t('GatewayBatch.searchProperty')" /></template>
                <template #actions><a-space wrap>
                  <CatalogSelect kind="collector" :api="api" :gateway-id="gatewayId" :title="t('GatewayBatch.autoTitle')" :button-text="t('GatewayBatch.auto')" :button-type="draftCount ? 'default' : 'primary'"
                    :select-text="t('GatewayBatch.startMatch')" icon="ApartmentOutlined" :disabled="loading || !bindings || !properties.length" @update:value="autoSource = $event" />
                  <a-button v-if="draftCount" type="primary" :disabled="loading || !bindings" @click="manual">{{ t('GatewayBatch.previewSelected') }} ({{ draftCount }})</a-button>
                  <a-tooltip :title="t('GatewayBatch.refresh')"><a-button :aria-label="t('GatewayBatch.refresh')" :loading="loading" @click="loadDevice"><template #icon><AIcon type="ReloadOutlined" /></template></a-button></a-tooltip>
                </a-space></template>
              </ResponsiveToolbar>
              <a-table size="small" row-key="id" :data-source="pageProperties" :loading="loading" :pagination="false" :scroll="{x: 560}">
                <a-table-column :title="t('GatewayBatch.attribute')"><template #default="{record:r}">{{ r.name }}<small>{{ r.id }}</small></template></a-table-column>
                <a-table-column :title="t('GatewayBatch.boundPoint')"><template #default="{record:r}">
                  <template v-if="bound[r.id]"><span :title="bound[r.id].pointId">{{ points.get(bound[r.id].pointId)?.name || bound[r.id].pointId }}</span><small :title="bound[r.id].collectorId">{{ collectors[bound[r.id].collectorId]?.name || bound[r.id].collectorId }}</small></template>
                  <span v-else class="muted">{{ !bindings ? '—' : t('GatewayBatch.unmapped') }}</span>
                  <small v-if="drafts[r.id]" class="draft-note">{{ t('GatewayBatch.draftPoint', {name: `${drafts[r.id].source.name} / ${drafts[r.id].name}`}) }}</small>
                </template></a-table-column>
                <a-table-column :title="t('GatewayBatch.actions')" :width="180"><template #default="{record:r}"><a-space :size="8" wrap>
                  <CatalogSelect kind="point" button-type="link" :api="api" :gateway-id="gatewayId" :collector="sourceFor(r.id)" :disabled="loading || !bindings"
                    :title="t('GatewayBatch.pickPointFor', {name:r.name})" :button-text="t(bound[r.id] ? 'GatewayBatch.changePoint' : 'GatewayBatch.pickPoint')"
                    @update:value="(point, source) => setDraft(r.id, point, source!)" />
                  <a-button v-if="drafts[r.id]" type="link" size="small" @click="delete drafts[r.id]">{{ t('GatewayBatch.undo') }}</a-button>
                  <a-popconfirm v-else-if="bound[r.id]" :title="t('GatewayBatch.confirmUnbind', {name:r.name})" @confirm="unbind(r.id)"><a-button type="link" size="small" :disabled="loading">{{ t('GatewayBatch.unbind') }}</a-button></a-popconfirm>
                </a-space></template></a-table-column>
                <template #emptyText><CloudEmpty :search="keyword" :description="t('GatewayBatch.noProperties')" /></template>
              </a-table>
              <a-pagination v-if="filtered.length > size" v-model:current="page" :page-size="size" :total="filtered.length" :show-size-changer="false" class="pager" />
            </template>
          </template>
        </div>
      </a-tab-pane>
      <a-tab-pane v-if="!deviceId" key="repeat" :disabled="autoBusy" :tab="t('GatewayBatch.repeat')">
        <div class="mapping-panel">
          <CatalogSelect v-if="!selectedDevice" inline kind="device" :api="api" :gateway-id="gatewayId" :title="t('GatewayBatch.pickExample')" :select-text="t('GatewayBatch.useExample')" @update:value="selectDevice" />
          <template v-else><div class="scope-field"><span>{{ t('GatewayBatch.example') }}</span><CatalogSelect :value="selectedDevice" kind="device" @update:value="selectDevice" :api="api" :gateway-id="gatewayId" :title="t('GatewayBatch.pickExample')" /></div>
            <RepeatPairs :key="selectedDevice.id" :api="api" :gateway-id="gatewayId" :product-id="selectedDevice.productId" :busy="preparing || modelLoading" @preview="repeat" /></template>
        </div>
      </a-tab-pane>
      <a-tab-pane key="file" :disabled="autoBusy" :tab="t('GatewayBatch.excel')">
        <div class="mapping-panel file-panel">
          <div class="template-row"><div><strong>{{ t('GatewayBatch.templateTitle') }}</strong><p>{{ t(deviceId ? 'GatewayBatch.fileChild' : 'GatewayBatch.fileGateway') }}</p></div>
            <CatalogSelect kind="collector" :api="api" :gateway-id="gatewayId" :title="t('GatewayBatch.exportTitle')" :button-text="t('GatewayBatch.download')"
              :select-text="t('GatewayBatch.doDownload')" icon="DownloadOutlined" :loading="preparing" @update:value="downloadTemplate" /></div>
          <a-upload-dragger accept=".xlsx,.csv" :show-upload-list="false" :before-upload="importFile" :disabled="preparing">
            <p class="ant-upload-drag-icon"><AIcon type="InboxOutlined" /></p><p class="ant-upload-text">{{ t('GatewayBatch.import') }}</p>
            <p class="ant-upload-hint">{{ t('GatewayBatch.fileHint') }}</p>
          </a-upload-dragger>
        </div>
      </a-tab-pane>
    </a-tabs>
    <a-alert v-if="mappingReadFailed || error" type="error" show-icon :message="mappingReadFailed ? t('GatewayBatch.bindingsUnavailable') : error" />
    <Preview v-if="preview" :rows="preview" :api="api" :gateway-id="gatewayId" :locked="deviceId" @close="preview = undefined" @saved="refreshSaved" />
  </section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { refDebounced } from '@vueuse/core'
import { Modal } from 'ant-design-vue'
import ResponsiveToolbar from '@jetlinks-web-core/components/ResponsiveToolbar'
import CloudEmpty from '@jetlinks-web-core/components/CloudEmpty/index.vue'
import WorkspaceSearch from '../data-collect/components/workspace/WorkspaceSearch.vue'
import CatalogSelect from './CatalogSelect.vue'
import RepeatPairs from './RepeatPairs.vue'
import Preview from './Preview.vue'
import { pageQuery, sheet, sheetFields, type Adapter, type Binding, type Draft, type Entry } from './model'
import { readPointImport } from '../../utils/pointBatchImport'

const props = defineProps<{gatewayId: string; deviceId?: string; api: Adapter}>()
const { t } = useI18n()
const selectedDevice = ref<Entry>(), lastCollector = ref<Entry>(), tab = ref('device'), matchBy = ref<'name' | 'id'>('name')
const autoSource = ref<Entry>(), autoBusy = ref(false)
const activeDevice = computed(() => props.deviceId || selectedDevice.value?.id || '')
const properties = shallowRef<Entry[]>([]), bindings = shallowRef<Binding[]>()
const collectors = shallowRef<Record<string, Entry>>({}), points = shallowRef(new Map<string, Entry>())
const drafts = ref<Record<string, Entry & {source: Entry}>>({}), draftCount = computed(() => Object.keys(drafts.value).length)
const bound = computed(() => Object.fromEntries((bindings.value || []).map(b => [b.metadataId, b])))
const preview = shallowRef<Draft[]>(), error = ref(''), preparing = ref(false), modelLoading = ref(false), rowsLoading = ref(false)
const loading = computed(() => modelLoading.value || rowsLoading.value)
const size = 12, page = ref(1), keyword = ref('')
const search = refDebounced(keyword, 250)
const filtered = computed(() => {
  const text = search.value.trim().toLowerCase()
  return text ? properties.value.filter(p => p.id.toLowerCase().includes(text) || p.name.toLowerCase().includes(text)) : properties.value
})
const pageProperties = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const mappingReadFailed = computed(() => tab.value === 'device' && pageProperties.value.length > 0 && !loading.value && !bindings.value)
let generation = 0, pageVersion = 0
async function loadDevice() {
  const current = ++generation, device = activeDevice.value
  if (!device) { modelLoading.value = false; return }
  modelLoading.value = true; error.value = ''
  try {
    const model = await props.api.model(device)
    if (current === generation) { properties.value = model; page.value = Math.min(page.value, Math.ceil(filtered.value.length / size) || 1) }
  } catch (cause) { if (current === generation) error.value = String(cause) }
  finally { if (current === generation) modelLoading.value = false }
}
async function sourceEntries(rows: Binding[]) {
  const result = new Map<string, Entry>(), groups = new Map<string, Set<string>>()
  for (const row of rows) {
    if (!groups.has(row.collectorId)) groups.set(row.collectorId, new Set())
    groups.get(row.collectorId)!.add(row.pointId)
  }
  for (const [collector, ids] of groups) {
    const keys = [...ids]
    for (let i = 0; i < keys.length; i += 200) {
      const {data} = await props.api.page('point', pageQuery('point', collector, 0, 200, {ids: keys.slice(i, i + 200)}))
      data.forEach(point => result.set(point.id, point))
    }
  }
  return result
}
async function loadPage() {
  const current = ++pageVersion, ids = pageProperties.value.map(p => p.id)
  bindings.value = undefined
  if (!ids.length) { rowsLoading.value = false; return }
  rowsLoading.value = true; error.value = ''
  try {
    const rows = await loadBindings(activeDevice.value, ids)
    if (current !== pageVersion) return
    bindings.value = rows
    if (!rows.length) return
    const sources = [...new Set(rows.map(row => row.collectorId))]
    const [catalog, labels] = await Promise.all([props.api.page('collector', pageQuery('collector', props.gatewayId, 0, sources.length, {ids:sources})), sourceEntries(rows)])
    if (current === pageVersion) { collectors.value = Object.fromEntries(catalog.data.map(c => [c.id, c])); points.value = labels }
  } catch (cause) { if (current === pageVersion) error.value = String(cause) }
  finally { if (current === pageVersion) rowsLoading.value = false }
}
watch(activeDevice, () => {
  pageVersion++; page.value = 1; autoSource.value = undefined; autoBusy.value = false; keyword.value = ''; lastCollector.value = undefined; drafts.value = {}
  bindings.value = undefined; collectors.value = {}; points.value = new Map(); properties.value = []; loadDevice()
}, {immediate: true})
watch(search, () => { page.value = 1 })
watch([properties, () => JSON.stringify(pageProperties.value.map(p => p.id))], loadPage)
function sourceFor(property: string): Entry | undefined {
  const id = bound.value[property]?.collectorId
  return drafts.value[property]?.source || (id ? collectors.value[id] || {id, name:id} : lastCollector.value)
}
function setDraft(property: string, point: Entry, source: Entry) {
  lastCollector.value = source
  const current = bound.value[property]
  if (current?.pointId === point.id && current.collectorId === source.id) delete drafts.value[property]
  else drafts.value[property] = {...point, source}
}
function show(rows: Draft[]) { error.value = ''; if (rows.length) preview.value = rows; else error.value = t('GatewayBatch.empty') }
const propertyNames = computed(() => Object.fromEntries(properties.value.map(p => [p.id, p.name])))
const autoRows = computed<Draft[]>(() => autoSource.value ? properties.value.map(p => {
  const picked = drafts.value[p.id]
  return {deviceId: activeDevice.value, propertyId: p.id, collectorId: picked?.source.id || autoSource.value!.id,
    ...(picked ? {pointId: picked.id, pointName: picked.name} : matchBy.value === 'id' ? {pointKey: p.id} : {pointName: p.name})}
}) : [])
function selectDevice(next?: Entry) {
  if (next?.id === selectedDevice.value?.id) return
  const switchTo = () => { selectedDevice.value = next }
  if (draftCount.value) Modal.confirm({title: t('GatewayBatch.discardDeviceDraft'), onOk: switchTo})
  else switchTo()
}
function manual() {
  show(Object.entries(drafts.value).map(([propertyId, p]) => ({deviceId: activeDevice.value, propertyId, collectorId: p.source.id, pointId: p.id, pointName: p.name})))
}
function refreshSaved(rows: Draft[]) {
  for (const r of rows) {
    const draft = drafts.value[r.propertyId]
    if (r.deviceId === activeDevice.value && draft?.id === r.pointId && draft?.source.id === r.collectorId) delete drafts.value[r.propertyId]
  }
  loadPage()
}
async function unbind(property: string) {
  try { await props.api.unbind(activeDevice.value, property); await loadPage() } catch (cause) { error.value = String(cause) }
}
async function repeat(pairs: {deviceId:string; collectorId:string}[]) {
  const device = activeDevice.value, current = generation, productId = selectedDevice.value?.productId
  preparing.value = true; error.value = ''
  try {
    const rows: Binding[] = []
    for (let i = 0; i < properties.value.length; i += 200) {
      rows.push(...await loadBindings(device, properties.value.slice(i, i + 200).map(p => p.id)))
      if (current !== generation) return
    }
    if (!rows.length) { error.value = t('GatewayBatch.emptyExample'); return }
    if (new Set(rows.map(b => b.collectorId)).size !== 1 || rows.some(b => b.codec)) { error.value = t('GatewayBatch.complex'); return }
    const source = await sourceEntries(rows)
    if (current !== generation) return
    show(pairs.flatMap(({collectorId, deviceId}) => rows.map(b => {
      const p = source.get(b.pointId)
      return {collectorId, deviceId, propertyId: b.metadataId, productId, ...(p?.pointKey ? {pointKey:p.pointKey} : {pointName:p?.name})}
    })))
  } catch (cause) { if (current === generation) error.value = String(cause) } finally { preparing.value = false }
}
async function downloadTemplate(collector: Entry) {
  const device = props.deviceId || ''
  preparing.value = true; error.value = ''
  try {
    const rows: string[][] = []
    for (let i = 0;; i++) {
      const result = await props.api.page('point', pageQuery('point', collector.id, i, 200))
      rows.push(...result.data.map(p => [collector.id, p.id, p.pointKey || '', p.name, device, '']))
      if (!result.data.length || (i + 1) * 200 >= result.total) break
    }
    await sheet(t('GatewayBatch.pointSheet'), [...sheetFields], rows)
  } catch (cause) { error.value = String(cause) } finally { preparing.value = false }
}
async function importFile(file: File) {
  preparing.value = true; error.value = ''
  try {
    const [first] = await readPointImport(file), [head, ...lines] = first?.rows || []
    const required = props.deviceId ? ['collectorId','propertyId'] : ['collectorId','deviceId','propertyId']
    if (!head || !required.every(k => head.includes(k)) || !['pointId','pointKey','pointName'].some(k => head.includes(k))) throw Error(t('GatewayBatch.badFile'))
    const index = Object.fromEntries(sheetFields.map(k => [k, head.indexOf(k)]))
    show(lines.flatMap((cells, i) => {
      if (!cells.some(v => v.trim())) return []
      const value = (field: typeof sheetFields[number]) => (cells[index[field]] || '').trim()
      return [{line: i + 2, collectorId: value('collectorId'), deviceId: value('deviceId') || props.deviceId || '', propertyId: value('propertyId'),
        pointId: value('pointId'), pointKey: value('pointKey'), pointName: value('pointName')}]
    }))
  } catch (cause) { error.value = String(cause) } finally { preparing.value = false }
  return false
}
function loadBindings(device: string, ids: string[]) {
  return ids.length ? props.api.bindings(device, { paging: false, terms: [{ column: 'metadataId', termType: 'in', value: ids }] }) : Promise.resolve([])
}
</script>
<style scoped>
.mapping-workspace, .mapping-panel { min-width: 0; }
.mapping-panel { display: grid; gap: 16px; }
.scope-field, .template-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.match-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; }
.attribute-search { width: min(100%, 22rem); }
.mapping-workspace small { display: block; font-size: 12px; overflow-wrap: anywhere; }
.mapping-workspace small, .muted, .file-panel p { color: var(--ant-color-text-secondary, #595959); }
.mapping-workspace .draft-note { color: var(--ant-color-primary, #1677ff); }
.pager { justify-self: end; }
.file-panel { max-width: 52rem; }
.template-row { justify-content: space-between; }
.template-row p { margin: 4px 0 0; }
.file-panel :deep(.ant-upload-drag) { padding: 16px; }
</style>
