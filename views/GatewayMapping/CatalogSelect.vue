<template>
  <a-button v-if="!inline" :type="buttonType" :size="buttonType === 'link' ? 'small' : 'middle'" :disabled="disabled" :loading="loading"
    class="catalog-trigger" :title="value?.id" @click="openPicker">
    <template v-if="icon" #icon><AIcon :type="icon" /></template>
    <span>{{ buttonText || value?.name || title }}</span>
    <AIcon v-if="!buttonText" type="DownOutlined" />
  </a-button>
  <component :is="inline ? 'section' : Modal" v-if="inline || open" v-bind="inline ? {} : {open: true, centered: true, title, width: 'min(44rem, calc(100vw - 2rem))', footer: null}" @cancel="open = false">
    <div class="catalog-body">
      <strong v-if="inline">{{ title }}</strong>
      <div v-if="kind === 'point'" class="catalog-context">
        <template v-if="source"><span>{{ t('GatewayBatch.collector') }}：<strong>{{ source.name }}</strong></span>
          <a-button type="link" size="small" @click="changeSource()">{{ t('GatewayBatch.switchCollector') }}</a-button></template>
        <span v-else>{{ t('GatewayBatch.selectCollectorFirst') }}</span>
      </div>
      <ConditionFilter :key="stage" v-model="terms" :fields="fields" :common-fields="fields.map(f => f.dataIndex)"
        :placeholder="t('GatewayBatch.catalogSearch')" @change="filter" />
      <a-alert v-if="error" type="error" show-icon :message="error"><template #action><a-button type="link" @click="load">{{ t('GatewayBatch.refresh') }}</a-button></template></a-alert>
      <a-table row-key="id" size="small" :loading="pending" :data-source="items" :pagination="false" :scroll="{x: 440}">
        <a-table-column :title="t('GatewayBatch.' + stage)" data-index="name" :ellipsis="true" />
        <a-table-column v-if="stage === 'point'" :title="t('GatewayBatch.pointKey')" data-index="pointKey" :ellipsis="true" />
        <a-table-column title="ID" data-index="id" :ellipsis="true" />
        <a-table-column :title="t('GatewayBatch.actions')" :width="85"><template #default="{record}">
          <a-button type="link" size="small" @click="choose(record)">{{ stage === kind && selectText || t('GatewayBatch.select') }}</a-button>
        </template></a-table-column>
        <template v-if="inline" #emptyText><CloudEmpty :search="submitted.length > 0" :description="submitted.length ? undefined : t('GatewayBatch.noChildren')" /></template>
      </a-table>
      <a-pagination v-if="total > size" class="pager" :current="page" :page-size="size" :total="total" :show-size-changer="false" @change="n => {page = n; load()}" />
    </div>
  </component>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { Modal } from 'ant-design-vue'
import CloudEmpty from '@jetlinks-web-core/components/CloudEmpty/index.vue'
import { useI18n } from 'vue-i18n'
import ConditionFilter, { type ConditionFilterChangePayload, type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import { pageQuery, type Adapter, type Entry, type Kind } from './model'

const props = defineProps<{
  inline?: boolean; api: Adapter; kind: Kind; gatewayId: string; title: string; value?: Entry; collector?: Entry; productId?: string
  buttonType?: 'default' | 'link' | 'primary'; buttonText?: string; selectText?: string; icon?: string; disabled?: boolean; loading?: boolean
}>()
const emit = defineEmits<{ 'update:value': [entry: Entry, collector?: Entry] }>()
const { t } = useI18n()
const open = ref(false), pending = ref(false), error = ref(''), source = ref<Entry>()
const stage = computed<Kind>(() => props.kind === 'point' && !source.value ? 'collector' : props.kind)
const fields = computed(() => [
  {title: t('GatewayBatch.name'), dataIndex: 'name', search: {type: 'string'}},
  {title: 'ID', dataIndex: 'id', search: {type: 'string'}},
  ...(stage.value === 'point' ? [{title: t('GatewayBatch.pointKey'), dataIndex: 'pointKey', search: {type: 'string'}}] : []),
])
const terms = ref<ConditionFilterTerm[]>([]), items = shallowRef<Entry[]>([]), page = ref(1), total = ref(0)
const size = 10
let submitted: ConditionFilterTerm[] = [], version = 0
async function load() {
  const current = ++version
  pending.value = true; error.value = ''; items.value = []; total.value = 0
  try {
    const query = pageQuery(stage.value, stage.value === 'point' ? source.value!.id : props.gatewayId, page.value - 1, size,
      { terms: submitted, productId: props.productId })
    const result = await props.api.page(stage.value, query)
    if (current === version) { items.value = result.data; total.value = result.total }
  } catch (cause) { if (current === version) error.value = String(cause) }
  finally { if (current === version) pending.value = false }
}
function filter(value: ConditionFilterChangePayload) { submitted = value.filter.terms; page.value = 1; load() }
function changeSource(entry?: Entry) {
  source.value = entry; terms.value = []; submitted = []; page.value = 1; load()
}
function openPicker() { open.value = true; changeSource(props.collector) }
function choose(entry: Entry) {
  if (props.kind === 'point' && stage.value === 'collector') { changeSource(entry); return }
  emit('update:value', entry, source.value); open.value = false
}
onMounted(() => { if (props.inline) load() })
onBeforeUnmount(() => { version++ })
</script>
<style scoped>
.catalog-trigger { max-width: 100%; }
.catalog-trigger > span:not(.anticon) { display: inline-block; max-width: min(18rem, 52vw); overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
.catalog-body { display: grid; gap: 14px; min-width: 0; }
.catalog-context { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.pager { justify-self: end; }
</style>
