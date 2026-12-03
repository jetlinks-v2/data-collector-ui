<template>
  <a-popover v-model:open="expanded" trigger="click" placement="bottomLeft">
    <a-button type="text" class="device-trigger" :disabled="disabled" :loading="loading && !value" :aria-label="t('GatewayBatch.switchDevice')" :title="value?.id" :aria-expanded="expanded">
      <span class="device-trigger-name">{{ value?.name || t('GatewayBatch.pickDevice') }}</span>
      <j-badge-status v-if="value?.state" :status="stateKey(value)" :text="stateText(value)" :status-names="{ online:'success', offline:'error', notActive:'warning' }" />
      <AIcon type="DownOutlined" />
    </a-button>
    <template #content>
      <nav class="device-directory" :aria-label="t('GatewayBatch.gatewayDevices')" @keydown.esc.stop="expanded = false">
        <div class="directory-heading">
          <h3>{{ t('GatewayBatch.gatewayDevices') }}</h3>
          <span v-if="total" class="directory-count">{{ total }}</span>
        </div>
        <ConditionFilter class="directory-filter" :fields="fields" :disabled="disabled" :placeholder="t('GatewayBatch.search.device')" @change="search" />
        <div class="directory-results">
          <div class="directory-columns"><span>{{ t('GatewayBatch.column.deviceName') }}</span><span>{{ t('GatewayBatch.deviceState') }}</span></div>
          <a-spin :spinning="loading" :delay="150">
            <div v-if="items.length" v-bind="containerProps" class="directory-scroll" tabindex="0" :aria-label="t('GatewayBatch.gatewayDevices')" @scroll.passive="more">
              <div v-bind="wrapperProps">
                <a-menu mode="vertical" class="device-list" :selected-keys="value ? [value.id] : []" @click="choose">
                  <a-menu-item v-for="{data:d} in list" :key="d.id" :aria-current="value?.id === d.id ? 'true' : undefined" :disabled="disabled" :title="d.name + ' · ' + d.id">
                    <div class="device-line"><span class="device-label">{{ d.name || d.id }}</span>
                      <j-badge-status v-if="d.state" :status="stateKey(d)" :text="stateText(d)" :status-names="{ online:'success', offline:'error', notActive:'warning' }" />
                    </div><small>{{ d.id }}</small>
                  </a-menu-item>
                </a-menu>
              </div>
            </div>
            <a-empty v-else-if="!loading && !error" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(terms.length ? 'GatewayBatch.noResults' : 'GatewayBatch.noReceivers')" />
          </a-spin>
          <a-spin v-if="appending" size="small" :aria-label="t('GatewayBatch.loading')" />
          <a-alert v-if="error" show-icon type="error" :message="error"><template #action><a-button size="small" type="link" @click="load(items.length ? nextPage : 0)">{{ t('GatewayBatch.retry') }}</a-button></template></a-alert>
        </div>
      </nav>
    </template>
  </a-popover>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { Empty } from 'ant-design-vue';
import { useVirtualList } from '@vueuse/core';
import { useI18n } from 'vue-i18n';
import ConditionFilter, { type ConditionFilterChangePayload, type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter';
import { errorText, pageQuery, type Adapter, type Entry } from './model';
import { useMappingFields } from './search';
const props = defineProps<{
    api: Adapter;
    gatewayId: string;
    value?: Entry;
    disabled: boolean;
}>();
const emit = defineEmits<{
    select: [
        device: Entry | undefined
    ];
    loading: [
        value: boolean
    ];
}>();
const { t } = useI18n(), fields = useMappingFields({ name: 'deviceName', id: 'deviceId' });
const stateLabels = computed<Record<string, string>>(() => ({
    online: t('Device.index.911422-9'), offline: t('Device.index.911422-8'), notActive: t('Device.index.911422-7'),
}));
const stateKey = (d: Entry) => typeof d.state === 'string' ? d.state : d.state?.value || '';
const stateText = (d: Entry) => (typeof d.state === 'object' && d.state.text) || stateLabels.value[stateKey(d)] || stateKey(d);
const items = shallowRef<Entry[]>([]), terms = shallowRef<ConditionFilterTerm[]>([]), total = ref(0);
const error = ref(''), loading = ref(true), appending = ref(false), expanded = ref(false);
const size = 30, rowHeight = 44;
const { list, containerProps, wrapperProps, scrollTo } = useVirtualList(items, { itemHeight: rowHeight, overscan: 4 });
let version = 0, nextPage = 0;
function choose({ key }: {
    key: string | number;
}) {
    const device = list.value.find(row => row.data.id === key)?.data;
    if (device) {
        emit('select', device);
        expanded.value = false;
    }
}
function search(filter: ConditionFilterChangePayload) { terms.value = filter.terms; load(0); }
function more(e: Event) {
    const el = e.currentTarget as HTMLElement;
    if (nextPage && !loading.value && !appending.value && !error.value && el.scrollHeight - el.scrollTop - el.clientHeight < rowHeight * 2) {
        load(nextPage);
    }
}
async function load(index: number) {
    const current = ++version;
    error.value = '';
    if (!index) {
        loading.value = true;
        appending.value = false;
        nextPage = 0;
        emit('loading', true);
        if (containerProps.ref.value) {
            scrollTo(0);
        }
        items.value = [];
        total.value = 0;
    }
    else {
        appending.value = true;
    }
    try {
        const result = await props.api.page('device', pageQuery('device', props.gatewayId, index, size, { terms: terms.value }));
        if (current !== version) {
            return;
        }
        items.value = index ? [...items.value, ...result.data] : result.data;
        total.value = result.total;
        nextPage = result.data.length && (index + 1) * size < result.total ? index + 1 : 0;
        if (!index && !props.value && !terms.value.length) {
            emit('select', result.data[0]);
        }
    }
    catch (e) {
        if (current === version) {
            error.value = errorText(e, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (current === version) {
            if (!index) {
                loading.value = false;
                emit('loading', false);
            }
            else {
                appending.value = false;
            }
        }
    }
}
onMounted(() => load(0));
onBeforeUnmount(() => { version++; });
</script>
<style scoped>
.device-trigger { display:flex; align-items:center; gap:8px; width:100%; height:32px; padding-inline:10px; text-align:start; font-size:14px; font-weight:500; }
.device-trigger-name { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.device-trigger :deep(.ant-badge-status-text) { font-size:12px; font-weight:400; }
.device-trigger > .anticon { flex:none; color:var(--ant-color-text-quaternary,#bfbfbf); font-size:12px; }
.device-directory { display:grid; align-content:start; gap:10px; width:min(24rem,calc(100vw - 48px)); min-width:0; }
.directory-heading,.device-line,.directory-columns { display:flex; align-items:center; gap:8px; min-width:0; }
.directory-heading { min-height:24px; }
.directory-heading h3 { margin:0; font-size:14px; font-weight:600; }
.directory-count,.device-list small { font-size:12px; color:var(--ink-3,#667085); }
.directory-filter,.directory-results { min-width:0; }
.directory-columns { justify-content:space-between; height:30px; padding-inline:10px; color:var(--ant-color-text-secondary,#667085); border-bottom:1px solid var(--line,#e8ebef); font-size:12px; }
.directory-scroll { max-height:min(36dvh,18rem); overscroll-behavior:contain; }
.device-list.ant-menu { border:0; }
.device-list :deep(.ant-menu-item) { height:v-bind("rowHeight + 'px'"); line-height:18px; margin:0; padding:4px 10px; width:100%; }
.device-list :deep(.ant-menu-title-content) { min-width:0; }
.device-line { justify-content:space-between; }
.device-label,small { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.device-label { font-weight:500; }
.device-line :deep(.ant-badge) { flex:none; }
.device-list small { display:block; line-height:16px; }
</style>
