<template>
  <div class="pairs">
    <div class="pairs-heading"><div><strong>{{ t('GatewayBatch.targets') }}</strong><p>{{ t('GatewayBatch.repeatHint') }}</p></div>
      <a-button @click="pasteOpen = true"><template #icon><AIcon type="SnippetsOutlined" /></template>{{ t('GatewayBatch.paste') }}</a-button>
    </div>
    <div class="pair-fields">
      <div><span>{{ t('GatewayBatch.collector') }}</span><CatalogSelect v-model:value="collector" kind="collector" :api="api" :gateway-id="gatewayId" :title="t('GatewayBatch.pickCollector')" /></div>
      <div><span>{{ t('GatewayBatch.targetDevice') }}</span><CatalogSelect v-model:value="device" kind="device" :api="api" :gateway-id="gatewayId" :product-id="productId" :title="t('GatewayBatch.pickDevice')" /></div>
      <a-button :disabled="!collector || !device || !!alreadyAdded" @click="add"><template #icon><AIcon type="PlusOutlined" /></template>{{ t('GatewayBatch.addPair') }}</a-button>
      <small v-if="alreadyAdded" class="pair-note" role="status">{{ t('GatewayBatch.alreadyPaired', {collector: alreadyAdded.collectorName || alreadyAdded.collectorId}) }}</small>
    </div>
    <a-table size="small" row-key="deviceId" :data-source="shown" :pagination="false" :scroll="{x: 400}">
      <a-table-column :title="t('GatewayBatch.collector')"><template #default="{record}"><span :title="record.collectorId">{{ record.collectorName || record.collectorId }}</span></template></a-table-column>
      <a-table-column :title="t('GatewayBatch.targetDevice')"><template #default="{record}"><span :title="record.deviceId">{{ record.deviceName || record.deviceId }}</span></template></a-table-column>
      <a-table-column :title="t('GatewayBatch.actions')" :width="85"><template #default="{record}"><a-button type="link" size="small" @click="remove(record.deviceId)">{{ t('GatewayBatch.remove') }}</a-button></template></a-table-column>
      <template #emptyText><a-empty :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t('GatewayBatch.noPairs')" /></template>
    </a-table>
    <div class="pairs-footer"><a-pagination v-if="pairs.length > size" v-model:current="page" :page-size="size" :total="pairs.length" :show-size-changer="false" />
      <a-button type="primary" :disabled="!pairs.length || busy" :loading="busy" @click="emit('preview', pairs)">{{ t('GatewayBatch.preview') }}<template v-if="pairs.length"> ({{ pairs.length }})</template></a-button>
    </div>
    <a-modal v-if="pasteOpen" open :title="t('GatewayBatch.paste')" :ok-text="t('GatewayBatch.addPair')" :ok-button-props="{disabled: !pasteText.trim()}" @ok="paste" @cancel="cancelPaste">
      <p>{{ t('GatewayBatch.pastePairs') }}</p>
      <a-textarea v-model:value="pasteText" :aria-label="t('GatewayBatch.paste')" :placeholder="t('GatewayBatch.pasteExample')" :rows="5" @change="pasteError = ''" />
      <a-alert v-if="pasteError" class="paste-error" type="error" show-icon :message="pasteError" />
    </a-modal>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { Empty } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import CatalogSelect from './CatalogSelect.vue'
import type { Adapter, Entry } from './model'

defineProps<{api: Adapter; gatewayId: string; productId?: string; busy: boolean}>()
interface Pair {collectorId: string; deviceId: string; collectorName?: string; deviceName?: string}
const emit = defineEmits<{ preview: [pairs: Pair[]] }>()
const { t } = useI18n()
const collector = ref<Entry>(), device = ref<Entry>(), pairs = shallowRef<Pair[]>([])
const page = ref(1), size = 10, shown = computed(() => pairs.value.slice((page.value - 1) * size, page.value * size))
const pasteOpen = ref(false), pasteText = ref(''), pasteError = ref('')
const alreadyAdded = computed(() => device.value && pairs.value.find(p => p.deviceId === device.value?.id))
function add() {
  const c = collector.value!, d = device.value!
  pairs.value = [...pairs.value, {collectorId: c.id, collectorName: c.name, deviceId: d.id, deviceName: d.name}]
  page.value = Math.ceil(pairs.value.length / size); device.value = undefined; collector.value = undefined
}
function remove(deviceId: string) {
  pairs.value = pairs.value.filter(p => p.deviceId !== deviceId); page.value = Math.min(page.value, Math.ceil(pairs.value.length / size) || 1)
}
function cancelPaste() { pasteOpen.value = false; pasteText.value = ''; pasteError.value = '' }
function paste() {
  const all = new Map(pairs.value.map(p => [p.deviceId, p]))
  const lines = pasteText.value.split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue
    const cells = line.trim().split(/[\t,， ]+/)
    if (cells.length !== 2) { pasteError.value = t('GatewayBatch.badPairs', {line: index + 1}); return }
    const [collectorId, deviceId] = cells, existing = all.get(deviceId)
    if (existing && existing.collectorId !== collectorId) {
      pasteError.value = t('GatewayBatch.conflictingPair', {line: index + 1, device: deviceId, collector: existing.collectorId}); return
    }
    if (!existing) all.set(deviceId, {collectorId, deviceId})
  }
  pairs.value = [...all.values()]; page.value = Math.ceil(pairs.value.length / size) || 1; cancelPaste()
}
</script>
<style scoped>
.pairs { display: grid; gap: 16px; min-width: 0; }
.pairs-heading, .pairs-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
.pairs-heading p { margin: 4px 0 0; color: var(--ant-color-text-secondary, #595959); }
.pair-fields { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: flex-end; }
.pair-fields > div { display: grid; gap: 6px; min-width: 10rem; }
.pairs-footer { justify-content: flex-end; }
.pair-note { align-self: center; color: var(--ant-color-text-secondary, #595959); overflow-wrap: anywhere; }
.paste-error { margin-top: 12px; }
</style>
