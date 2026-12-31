<template>
  <a-drawer :open="state.open.value && !state.preview.value" :width="tableView && !state.signal.value ? 'min(640px, 100vw)' : 'min(960px, 100vw)'" :body-style="{ display: 'flex', padding: '16px 20px', overflow: 'hidden' }" destroy-on-close @close="state.close" @after-open-change="state.afterOpenChange">
    <template #title><span>{{ state.point.value?.name }} · {{ $t('collectorHistory.title') }}</span></template>
    <section class="collection-workspace cw-history-panel">
      <div class="cw-history-identity">
        <small>{{ state.summary.value }}</small>
        <span class="cw-history-storage" :class="{ 'is-stored': state.stored.value }">
          {{ $t(state.stored.value === undefined ? 'collectorHistory.storageUnknown' : state.stored.value ? 'collectorHistory.storageOn' : 'collectorHistory.notStored') }}
        </span>
        <j-permission-button type="text" size="small" hasPermission="data-collect:update" :disabled="state.detailsLoading.value" @click="state.configure">
          <AIcon type="SettingOutlined" />{{ $t('collectorProcessing.storage') }}
        </j-permission-button>
      </div>
      <a-alert v-if="state.detailsError.value" type="warning" show-icon :message="state.detailsError.value" />
      <div class="cw-history-toolbar">
        <a-segmented v-model:value="state.source.value" :options="state.sourceOptions.value"
          :disabled="state.detailsLoading.value" :aria-label="$t('collectorHistory.source')" />
        <div v-if="state.source.value === 'stored'" class="cw-history-controls">
          <a-select v-model:value="state.period.value" :options="state.periodOptions.value" :aria-label="$t('collectorHistory.timeRange')" />
          <a-range-picker v-if="state.period.value === 'custom'" v-model:value="state.range.value" show-time :allow-clear="false" :placeholder="[$t('collectorHistory.from'), $t('collectorHistory.to')]" />
          <a-select v-if="state.kind.value === 'number'" v-model:value="state.aggregation.value" :options="state.aggregateOptions.value" :aria-label="$t('collectorHistory.aggregation')" />
          <a-select v-if="state.effectiveAggregation.value !== 'raw'" v-model:value="state.interval.value" :options="state.intervalOptions.value" :aria-label="$t('collectorHistory.granularity')" />
          <a-button type="text" class="cw-history-refresh" :loading="state.loading.value" :aria-label="$t('collectorWorkspace.refresh')"
            :title="$t('collectorWorkspace.refresh')" @click="state.refresh"><AIcon v-if="!state.loading.value" type="ReloadOutlined" /></a-button>
        </div>
        <div v-else class="cw-history-controls"><a-button size="small" @click="state.paused.value = !state.paused.value"><AIcon :type="state.paused.value ? 'PlayCircleOutlined' : 'PauseOutlined'" />{{ $t(state.paused.value ? 'collectorHistory.resume' : 'collectorHistory.pause') }}</a-button><small>{{ $t(state.recording.value ? 'collectorHistory.recording' : 'collectorHistory.paused') }} · {{ $t('collectorHistory.samples', { count: state.samples.value.length }) }}</small></div>
        <a-segmented class="cw-history-view" :value="tableView ? 'table' : 'chart'"
          :aria-label="$t('collectorHistory.view')" :options="[
            { value: 'chart', label: $t('collectorHistory.chart'), disabled: state.kind.value === 'table' },
            { value: 'table', label: $t('collectorHistory.table') },
          ]" @change="state.view.value = $event === 'chart' ? 'chart' : 'table'" />
      </div>
      <div v-if="state.selectedRange.value" class="cw-history-controls cw-history-window"><small>{{ state.formatTime(state.selectedRange.value[0]) }} — {{ state.formatTime(state.selectedRange.value[1]) }}</small><a-button type="link" size="small" @click="state.resetZoom">{{ $t('collectorHistory.resetRange') }}</a-button></div>
      <div v-if="state.signalFields.value.length && (state.groupOptions.value.length > 1 || state.signalFields.value.length > 1)" class="cw-history-controls">
        <span>{{ $t('collectorWaveEdit.features') }}</span>
        <a-segmented v-if="state.groupOptions.value.length > 1" v-model:value="state.groupIndex.value" size="small"
          :options="state.groupOptions.value" :aria-label="$t('collectorWaveView.fields')" />
        <a-select v-if="state.signalFields.value.length > 1" v-model:value="state.selectedFields.value"
          class="cw-history-fields" mode="multiple" size="small" :max-tag-count="2" :show-search="false"
          :options="state.signalFields.value" :field-names="{ label: 'name', value: 'id' }" :aria-label="$t('collectorWaveEdit.features')" />
      </div>
      <div v-else-if="!tableView && state.kind.value === 'object-number' && state.groupOptions.value.length > 1" class="cw-history-controls">
        <span>{{ $t('collectorWaveView.fields') }}</span>
        <a-select v-model:value="state.groupIndex.value" class="cw-history-fields" size="small" :options="state.groupOptions.value" :aria-label="$t('collectorWaveView.fields')" />
      </div>
      <div v-if="state.isArray.value && state.view.value === 'chart'" class="cw-history-controls"><span>{{ $t('collectorHistory.index') }}</span><a-input-number size="small" v-model:value="state.indexInput.value" :min="0" :max="state.maxIndex.value" :precision="0" :controls="false" :aria-label="$t('collectorHistory.index')" /><a-button size="small" :disabled="!state.canAddIndex.value" @click="state.addIndex"><AIcon type="PlusOutlined" />{{ $t('collectorWorkspace.add') }}</a-button><a-tag v-for="index in state.indices.value" :key="index" closable @close.prevent="state.removeIndex(index)">[{{ index }}]</a-tag></div>
      <a-alert v-if="state.source.value === 'live' && (state.streamError.value || state.pagePaused.value || state.buffer.value?.skipped)" type="warning" show-icon :message="state.streamError.value || (state.pagePaused.value ? $t('collectorWorkspace.paused') : $t('collectorHistory.skipped', { count: state.buffer.value?.skipped }))" />
      <div v-if="state.loading.value || state.detailsLoading.value" class="cw-history-placeholder"><a-spin /></div>
      <PointHistoryTable v-else-if="state.samples.value.length && tableView" :state="state" />
      <div v-else-if="state.samples.value.length" class="cw-history-chart">
        <JEcharts :key="state.signal.value ? state.selectedFields.value.join(',') : state.groupIndex.value"
          :option="state.chartOption.value" :data-option="state.chartData.value" :events="state.chartEvents" />
      </div>
      <div v-else class="cw-history-placeholder"><a-empty :image-style="{ height: '64px' }"><template #description><span class="cw-history-empty">{{ state.error.value || $t('collectorHistory.empty') }}</span></template></a-empty></div>
      <footer class="cw-history-footer" aria-live="polite">
        <template v-if="state.source.value === 'stored'">
          <small class="cw-history-count">{{ $t('collectorHistory.loaded', { count: state.samples.value.length, total: state.total.value }) }}</small>
          <small v-if="state.chartLimited.value && !tableView">{{ $t('collectorHistory.chartLimit', { count: state.chartLimit }) }}</small>
          <small v-if="state.effectiveAggregation.value !== 'raw'">{{ $t('collectorHistory.aggregateHint') }}<template v-if="state.samples.value.length >= 500"> {{ $t('collectorHistory.aggregateLimit') }}</template></small>
          <small v-if="state.stored.value === false">{{ $t('collectorHistory.storageHint') }}</small>
          <span v-if="state.error.value" class="cw-history-error" role="alert">{{ state.error.value }}</span>
          <a-button v-if="state.error.value || state.hasMore.value && tableView" type="link" size="small" :loading="state.loadingMore.value" @click="state.samples.value.length ? state.loadMore() : state.refresh()">{{ $t(state.error.value ? 'collectorWorkspace.retry' : 'collectorHistory.loadMore') }}</a-button>
          <a-spin v-else-if="state.loadingMore.value" size="small" />
        </template>
        <template v-else><small>{{ $t('collectorHistory.localHint') }}</small><small v-if="state.buffer.value?.evicted">{{ $t('collectorHistory.evicted', { count: state.buffer.value.evicted }) }}</small></template>
        <small v-if="!tableView && state.signal.value">{{ $t('collectorWaveView.gaps') }}</small>
        <small v-if="state.source.value === 'stored' && state.signal.value">{{ $t('collectorWaveView.units') }}</small>
        <small v-if="state.kind.value === 'state' || state.kind.value === 'array-state'">{{ $t('collectorHistory.stateHint') }}</small>
      </footer>
    </section>
  </a-drawer>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { usePointHistory } from '../../hook/usePointHistory'
import PointHistoryTable from './PointHistoryTable.vue'
const props = defineProps<{ state: ReturnType<typeof usePointHistory> }>()
const tableView = computed(() => props.state.view.value === 'table' || props.state.kind.value === 'table')
</script>
<style scoped>
.cw-history-panel { display:flex; flex:1; flex-direction:column; min-height:0; min-width:0; gap:12px; font-size:13px; font-variant-numeric:tabular-nums; overflow:auto; }
.cw-history-identity,.cw-history-controls,.cw-history-toolbar { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.cw-history-identity { gap:8px; }.cw-history-identity>small { flex:1; min-width:0; overflow-wrap:anywhere; }
.cw-history-storage { display:inline-flex; align-items:center; gap:6px; }
.cw-history-storage::before { content:''; width:6px; height:6px; background:currentColor; border-radius:50%; }
.cw-history-storage.is-stored::before { background:var(--jet-theme-success); }
.cw-history-identity .ant-btn { font-size:13px; color:var(--primary-color); }
.cw-history-identity>small,.cw-history-storage,.cw-history-footer small,.cw-history-controls>small { color:var(--text-color-secondary); font-size:12px; }
.cw-history-toolbar { padding-bottom:12px; border-bottom:1px solid var(--line); gap:8px 12px; }
.cw-history-toolbar .ant-segmented { flex:none; font-size:13px; }
.cw-history-toolbar :deep(.ant-segmented-item-selected) { color:var(--primary-color); font-weight:500; }
.cw-history-controls { min-width:0; }
.cw-history-fields { width:min(360px,100%); }
.cw-history-controls .ant-select,.cw-history-controls .ant-picker { font-size:13px; }
.cw-history-controls .cw-history-refresh { width:32px; height:32px; padding:0; color:var(--text-color-secondary); }
.cw-history-view { margin-left:auto; }.cw-history-controls>.ant-select { min-width:116px; }.cw-history-controls>.ant-input-number { width:72px; }.cw-history-controls>.ant-tag { margin:0; }
.cw-history-window { justify-content:space-between; }.cw-history-window>small { font-variant-numeric:tabular-nums; }
.cw-history-chart { flex:1; min-height:160px; min-width:0; }
.cw-history-placeholder { flex:1; min-height:120px; display:flex; align-items:center; justify-content:center; }
.cw-history-footer { display:flex; flex:none; align-items:center; flex-wrap:wrap; gap:4px 12px; padding-top:12px; border-top:1px solid var(--line); }
.cw-history-footer .cw-history-count { color:var(--text-color); font-weight:500; }
.cw-history-footer>small { line-height:20px; }.cw-history-footer>.ant-btn { margin-left:auto; }
.cw-history-error { color:var(--ant-color-error); }.cw-history-empty { color:var(--text-color-secondary); font-size:12px; font-weight:400; line-height:20px; }
</style>
