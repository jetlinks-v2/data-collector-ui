<template>
  <nav class="sources" :aria-label="t('GatewayBatch.edgeSources')">
    <a-segmented block :value="view" :options="views" @change="changeView" />
    <div v-if="folder" class="folder"><a-button type="text" size="small" :aria-label="t('GatewayBatch.backChannels')" :title="t('GatewayBatch.backChannels')" @click="browse()"><AIcon type="ArrowLeftOutlined" /></a-button><strong :title="folder.name + ' · ' + folder.id">{{ folder.name || folder.id }}</strong></div>
    <ConditionFilter :key="filterKey" :fields="kind === 'channel' ? channelFields : collectorFields" :placeholder="t('GatewayBatch.search.' + kind)" @change="filter => terms = filter.terms" />
    <a-button v-if="allowAll && kind === 'collector'" type="text" class="all-points" :class="{active: !scope.collector && scope.channel?.id === folder?.id}" @click="emit('select', {channel:folder})"><WorkspaceIcon name="grid" :size="15" />{{ t(folder ? 'GatewayBatch.channelPoints' : 'GatewayBatch.allPoints') }}</a-button>
    <a-alert v-if="error" type="error" show-icon :message="error"><template #action><a-button type="link" size="small" @click="load(page)">{{ t('GatewayBatch.retry') }}</a-button></template></a-alert>
    <a-spin :spinning="loading && !items.length" :delay="150">
      <div v-if="items.length" v-bind="containerProps" class="source-list" :style="{height:items.length * rowHeight + 'px'}" @scroll.passive="more">
        <div v-bind="wrapperProps">
          <a-button v-for="{data:item} in list" :key="item.id" type="text" class="source-row" :class="{active:item.id === currentId}"
            :aria-current="item.id === currentId ? 'true' : undefined" :title="[item.name, detail(item), item.id].filter(Boolean).join(' · ')" @click="pick(item)">
            <WorkspaceIcon :name="kind === 'channel' ? 'tcp' : 'cpu'" :size="16" />
            <span class="row-copy"><strong>{{ kind === 'collector' ? itemLabels.get(item.id) : item.name || item.id }}</strong><small>{{ detail(item) }}</small></span>
            <AIcon v-if="kind==='channel'" type="RightOutlined" />
          </a-button>
        </div>
      </div>
      <a-empty v-else-if="!loading && !error" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(folder && !terms.length ? 'GatewayBatch.emptyChannel' : 'GatewayBatch.noResults')" />
    </a-spin>
  </nav>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Empty } from 'ant-design-vue';
import { useVirtualList } from '@vueuse/core';
import { useI18n } from 'vue-i18n';
import ConditionFilter, { type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter';
import WorkspaceIcon from '../data-collect/components/workspace/WorkspaceIcon.vue';
import { catalogLabels, directoryEntries, errorText, pageQuery, type Adapter, type Entry, type SourceScope } from './model';
import { useMappingFields } from './search';
const props = defineProps<{
    api: Adapter;
    scope: SourceScope;
    allowAll?: boolean;
}>();
const emit = defineEmits<{
    select: [
        scope: SourceScope
    ];
}>();
const { t } = useI18n(), view = ref<'collector' | 'channel'>('collector'), folder = shallowRef<Entry>();
const views = computed(() => (['collector', 'channel'] as const).map(value => ({ value, label: t('GatewayBatch.' + value) })));
const kind = computed(() => folder.value ? 'collector' : view.value);
const filterKey = computed(() => `${view.value}:${folder.value?.id || ''}`);
const channelFields = useMappingFields({ name: 'channelName', id: 'channelId' }), collectorFields = useMappingFields({ name: 'collectorName', id: 'collectorId' });
const terms = shallowRef<ConditionFilterTerm[]>([]), items = shallowRef<Entry[]>([]), channels = shallowRef(new Map<string, Entry>());
const channelLabels = computed(() => catalogLabels([...channels.value.values()]));
const itemLabels = computed(() => catalogLabels(items.value));
const currentId = computed(() => kind.value === 'channel' ? props.scope.channel?.id || props.scope.collector?.channelId : props.scope.collector?.id);
const loading = ref(false), error = ref(''), rowHeight = 48, size = 30;
const { list, containerProps, wrapperProps } = useVirtualList(items, { itemHeight: rowHeight, overscan: 3 });
let version = 0, page = 0, total = 0, initial = true;
function changeView(next: 'channel' | 'collector') { view.value = next; browse(); }
function browse(channel?: Entry) { folder.value = channel; terms.value = []; }
function detail(item: Entry) { return kind.value === 'collector' && !folder.value && item.channelId ? channelLabels.value.get(item.channelId) || item.channelId : item.id; }
function pick(item: Entry) {
    if (kind.value === 'channel') {
        const keep = !props.allowAll && props.scope.collector?.channelId === item.id;
        emit('select', { channel: item, collector: keep ? props.scope.collector : undefined });
    }
    else {
        emit('select', { collector: item, channel: folder.value || channels.value.get(item.channelId!) });
    }
}
async function load(index: number) {
    const run = ++version, type = kind.value;
    loading.value = true;
    error.value = '';
    page = index;
    if (!index) {
        items.value = [];
        channels.value = new Map();
    }
    try {
        const result = await props.api.page(type, pageQuery(type, '', index, size, { channelId: folder.value?.id, terms: terms.value }));
        if (run !== version) {
            return;
        }
        if (type === 'collector') {
            const ids = result.data.map(c => c.channelId);
            if (initial) {
                ids.push(props.scope.collector?.channelId);
            }
            const extra = folder.value ? [folder.value] : await directoryEntries(props.api, 'channel', ids.filter(id => !channels.value.has(id!)));
            if (run !== version) {
                return;
            }
            channels.value = new Map([...channels.value, ...extra.map(c => [c.id, c] as const)]);
        }
        items.value = index ? [...items.value, ...result.data] : result.data;
        total = result.total;
        if (initial && type === 'collector' && !folder.value && !terms.value.length) {
            const source = props.scope.collector || (!props.allowAll && result.data[0]);
            if (source) {
                emit('select', { collector: source, channel: channels.value.get(source.channelId!) });
            }
        }
        if (!props.allowAll && folder.value && !terms.value.length && !index && result.total === 1 && !props.scope.collector && props.scope.channel?.id === folder.value.id) {
            emit('select', { channel: folder.value, collector: result.data[0] });
        }
        initial = false;
    }
    catch (cause) {
        if (run === version) {
            error.value = errorText(cause, t('GatewayBatch.networkError'));
        }
    }
    finally {
        if (run === version) {
            loading.value = false;
        }
    }
}
function more(e: Event) {
    const el = e.currentTarget as HTMLElement;
    if (!loading.value && !error.value && items.value.length < total && el.scrollHeight - el.scrollTop - el.clientHeight < rowHeight * 2) {
        load(page + 1);
    }
}
watch(() => props.scope, next => {
    if (view.value === 'channel' && !folder.value && next.channel) {
        browse(next.channel);
    }
});
watch([filterKey, terms], () => load(0), { immediate: true });
onBeforeUnmount(() => { version++; });
</script>
<style scoped>
.sources { display:grid; gap:8px; align-content:start; min-width:0; }
.source-list { min-height:0; max-height:min(45dvh,27rem); overflow-y:auto; overscroll-behavior:contain; }
.source-row.ant-btn,.all-points.ant-btn { width:100%; display:flex; align-items:center; justify-content:flex-start; gap:9px; text-align:start; }
.source-row.ant-btn { height:48px; padding:4px 10px; }
.source-row > svg,.all-points > svg { flex:none; color:var(--ant-color-text-secondary,#64748b); }
.row-copy { flex:1; display:grid; min-width:0; }
.row-copy strong,.row-copy small,.folder strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.row-copy strong,.folder strong { font-weight:500; }
.row-copy small { font-size:12px; color:var(--ant-color-text-secondary,#64748b); }
.active.ant-btn,.active.ant-btn:hover { background:var(--ant-color-primary-bg,#eaf3ff); color:var(--ant-color-primary,#1677ff); }
.active > svg { color:inherit; }
.folder { display:flex; align-items:center; gap:4px; min-width:0; }
.all-points.ant-btn { padding-inline:10px; }
</style>
