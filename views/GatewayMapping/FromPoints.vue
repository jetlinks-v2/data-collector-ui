<template>
  <section class="point-plan">
    <div class="tools">
      <ConditionFilter class="point-search" :fields="fields" :placeholder="t('GatewayBatch.search.point')" @change="filter => terms = filter.terms" />
      <div class="batch-actions">
        <span v-if="bulkWorking || pageNote" class="secondary" role="status">{{ bulkWorking ? progress || t('GatewayBatch.connecting') : pageNote }}</span>
        <a-button v-if="pageCount" type="primary" :disabled="saving || loading" @click="connectBulk(false)">{{ t('GatewayBatch.linkPage',{n:pageCount}) }}</a-button>
        <a-button v-if="total > size" :type="pageCount ? 'default' : 'primary'" :disabled="saving || loading" @click="connectBulk(true)">{{ allMatchesLabel }}</a-button>
      </div>
    </div>
    <a-alert v-if="readError || writeError" show-icon type="error" :message="writeError || readError">
      <template v-if="readError" #action><a-button type="link" size="small" @click="tableRef?.reload()">{{ t('GatewayBatch.retry') }}</a-button></template>
    </a-alert>
    <j-pro-table ref="tableRef" class="plan-table" mode="TABLE" row-key="key" size="small" table-layout="fixed" :columns="columns" :request="queryPoints" :params="params"
      :body-style="{padding:0}" :alert-show="false" :scroll="{x:false,y:'min(51dvh,32rem)'}">
      <template #point="{row}"><strong :title="row.name">{{ row.name || row.id }}</strong><small :title="row.pointKey || row.id">{{ row.pointKey || row.id }}</small></template>
      <template #property="{row}">
        <strong v-if="row.target" :title="label(row.target)">{{ row.target.name || row.target.id }}</strong>
        <small v-if="row.source" class="detail">{{ sourceLabel(row.source) }}</small>
        <small v-else-if="row.hint" class="detail">{{ t('GatewayBatch.'+row.hint) }}</small>
        <small v-else-if="row.target" class="detail">{{ t('GatewayBatch.unusedMatch') }}</small>
        <span v-else-if="!row.linked.length" class="secondary">{{ t('GatewayBatch.noExistingMatch') }}</span>
        <small v-if="row.linked.length" class="connected" :title="row.linked.map(label).join('\n')">{{ t('GatewayBatch.boundProperties',{names:row.linked.map((p:Entry)=>p.name || p.id).join('、')}) }}</small>
      </template>
      <template #actions="{row}">
        <PropertyTarget :properties="properties" :row="row" :disabled="saving || loading" :saving="writingPoint === row.id"
          @pick="property => connectOne(row.id,property)" />
      </template>
      <template #emptyText><a-empty v-if="!loading && !readError" :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="t(terms.length ? 'GatewayBatch.noPoints' : 'GatewayBatch.emptyCollectorPoints')" /></template>
    </j-pro-table>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Empty, message } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import ConditionFilter, { type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter';
import PropertyTarget from './PropertyTarget.vue';
import { pointSearchColumns, useMappingFields } from './search';
import { applyConnections, collectSuggestions, pointPages, pointPlanner, type BindingApi, type Connection, type PointRow } from './pointConnections';
import { errorText, pageQuery, tablePage, type Binding, type Entry, type MappingWrite, type RunMappingWrite, type TableQuery } from './model';
const props = defineProps<{
    api: BindingApi;
    gatewayId: string;
    device: string;
    deviceName: string;
    collector: Entry;
    properties: Entry[];
    saving: boolean;
    revision: number;
    runWrite: RunMappingWrite;
}>();
const { t } = useI18n(), fields = useMappingFields(pointSearchColumns);
const { api, device, collector, deviceName } = props;
const planner = computed(() => pointPlanner(api, device, collector.id, props.properties, props.gatewayId));
const tableRef = ref<{
    reload: () => void;
}>(), rows = shallowRef<PointRow[]>([]), terms = shallowRef<ConditionFilterTerm[]>([]);
const params = computed(() => ({ terms: terms.value })), total = ref(0), size = ref(12), loading = ref(false);
const readError = ref(''), writeError = ref(''), progress = ref(''), writingPoint = ref(''), bulkWorking = ref(false);
const columns = computed(() => [
    { key: 'point', title: t('GatewayBatch.edgePoint'), width: '30%', scopedSlots: true },
    { key: 'property', title: t('GatewayBatch.cloudAttribute'), width: '40%', scopedSlots: true },
    { key: 'actions', title: t('GatewayBatch.actions'), scopedSlots: true },
]);
const label = (p: Entry) => `${p.name || p.id} (${p.id})`;
const pagePointNames = computed(() => new Map(rows.value.map(p => [p.id, p.name || p.pointKey || p.id])));
function sourceLabel(source: Binding) {
    const local = source.collectorId === collector.id;
    const name = [local ? collector.name || collector.id : source.collectorId, local ? pagePointNames.value.get(source.pointId) || source.pointId : source.pointId].join(' / ');
    return t('GatewayBatch.receivingElsewhereNamed', { name });
}
const available = (c: Connection | null): c is Connection => c !== null;
const pageSuggestions = computed(() => { const items = new Map<string, Connection | null>(); collectSuggestions(items, rows.value); return [...items.values()].filter(available); });
const pageCount = computed(() => pageSuggestions.value.length);
const allMatchesLabel = computed(() => t(terms.value.length ? 'GatewayBatch.linkFiltered' : 'GatewayBatch.linkCollector'));
const pageNote = computed(() => {
    if (loading.value || !rows.value.length || pageCount.value) {
        return '';
    }
    const remaining = rows.value.filter(r => r.target || !r.linked.length);
    if (!remaining.length) {
        return t('GatewayBatch.pageConnected');
    }
    return t('GatewayBatch.pageManual');
});
let mounted = true;
onBeforeUnmount(() => { mounted = false; });
watch(() => props.revision, () => tableRef.value?.reload());
async function queryPoints(query: TableQuery, { signal }: {
    signal: AbortSignal;
}) {
    loading.value = true;
    readError.value = '';
    size.value = query.pageSize;
    try {
        const part = await api.page('point', pageQuery('point', collector.id, query.pageIndex, query.pageSize, { terms: terms.value }));
        const data = signal.aborted ? [] : await planner.value.page(part.data);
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
async function write(pointId: string, operation: (job: MappingWrite) => Promise<void>) {
    if (props.saving || loading.value || writingPoint.value || bulkWorking.value) {
        return;
    }
    writeError.value = '';
    writingPoint.value = pointId;
    bulkWorking.value = !pointId;
    try {
        await props.runWrite(device, async (job) => {
            try {
                await operation(job);
            }
            catch (e) {
                const detail = errorText(e, t('GatewayBatch.networkError'));
                if (mounted) {
                    writeError.value = detail;
                }
                else if (job.active()) {
                    message.error(deviceName + ' · ' + collector.name + ': ' + detail);
                }
            }
        });
    }
    finally {
        progress.value = '';
        writingPoint.value = '';
        bulkWorking.value = false;
    }
}
function connectOne(pointId: string, property: Entry) {
    return write(pointId, async (job) => {
        const [result] = await api.batch([{ deviceId: device, collectorId: collector.id, pointId, propertyId: property.id }], true);
        if (!result) {
            throw Error(t('GatewayBatch.incomplete'));
        }
        if (result.status !== 'applied') {
            throw Error(t(result.reason ? 'GatewayBatch.reason.' + result.reason : 'GatewayBatch.incomplete'));
        }
        if (mounted && job.active()) {
            message.success(t('GatewayBatch.linksSaved', { n: 1 }));
        }
    });
}
function connectBulk(across: boolean) {
    const filter = terms.value, { match } = planner.value;
    return write('', async (job) => {
        let checked = rows.value.length, choices = pageSuggestions.value;
        if (across) {
            checked = 0;
            const targets = new Map<string, Connection | null>();
            for await (const part of pointPages(api, collector.id, filter)) {
                if (!job.active()) {
                    return;
                }
                collectSuggestions(targets, match(part.data));
                checked += part.data.length;
                progress.value = t('GatewayBatch.checking', { n: checked, total: part.total });
            }
            choices = [...targets.values()].filter(available);
        }
        if (!choices.length) {
            if (mounted) {
                message.info(t('GatewayBatch.noRecommendations', { n: checked }));
            }
            return;
        }
        let added = 0, reason = '';
        try {
            await applyConnections(api, device, collector.id, choices, job.active, t, (results, processed) => {
                for (const r of results) {
                    if (r.status === 'applied') {
                        added++;
                    }
                    else if (r.status === 'invalid' && !reason) {
                        reason = t(r.reason ? 'GatewayBatch.reason.' + r.reason : 'GatewayBatch.incomplete');
                    }
                }
                if (choices.length > 200) {
                    progress.value = t('GatewayBatch.connectProgress', { n: processed, total: choices.length });
                }
            });
        }
        catch (e) {
            if (added) {
                throw Error(t('GatewayBatch.linksSaved', { n: added }) + ' · ' + errorText(e, t('GatewayBatch.networkError')));
            }
            throw e;
        }
        if (mounted && job.active()) {
            const summary = t('GatewayBatch.fastBindResult', { n: added, skipped: checked - added });
            if (reason) {
                message.warning(summary + ' · ' + reason);
            }
            else if (added) {
                message.success(summary);
            }
            else {
                message.info(summary);
            }
        }
    });
}
</script>
<style scoped>
.point-plan { display:grid; gap:10px; min-width:0; }
.secondary,.point-plan small { color:var(--ant-color-text-secondary,#58677a); }
.tools,.batch-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px 10px; min-width:0; }
.tools { justify-content:space-between; min-height:32px; }
.point-search { flex:1 1 16rem; max-width:34rem; min-width:0; }
.plan-table { min-width:0; height:auto; }
.point-plan strong,.point-plan small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.point-plan strong { font-weight:500; }
.point-plan small { font-size:12px; }
.point-plan .connected { color:var(--ant-color-success-text-active,#276748); }
.point-plan .detail { white-space:normal; overflow-wrap:anywhere; }
</style>
