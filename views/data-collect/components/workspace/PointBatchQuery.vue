<template>
  <div class="cw-batch-query" role="toolbar" :aria-label="$t('collectorBatch.title')">
    <div class="cw-batch-search">
      <WorkspaceSearch
        points
        :value="state.filters.value.search"
        :label="$t('collectorBatchEfficiency.search')"
        :disabled="state.saving.value"
        @update:value="value => state.updateFilters({ search: value })"
      />
    </div>
    <a-segmented
      :value="state.filters.value.review"
      size="small"
      :options="reviews"
      :disabled="state.saving.value"
      @change="review => state.updateFilters({ review: review as PointBatchFilters['review'] })"
    />
    <div class="cw-batch-query-actions">
      <slot />
      <a-popover trigger="click" placement="bottomRight" overlay-class-name="cw-workspace-popover">
        <a-button size="small" type="text" :disabled="state.saving.value" :aria-label="$t('collectorBatchEfficiency.columns')"><AIcon type="TableOutlined" />{{ $t('collectorBatchEfficiency.columns') }}</a-button>
        <template #content><div class="cw-batch-columns"><small>{{ $t('collectorBatchEfficiency.columnsHint') }}</small><a-checkbox v-for="column in state.columns.value" :key="column.key" :checked="!state.hiddenColumns.value.includes(column.key)" :disabled="['name','pointKey'].includes(column.key)" @change="state.toggleColumn(column.key)">{{ column.title }}</a-checkbox></div></template>
      </a-popover>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import WorkspaceSearch from './WorkspaceSearch.vue'
import type { PointBatchEditorState } from '../../hook/usePointBatchEditor'
import type { PointBatchFilters } from '../../../../types/pointBatch'
const props = defineProps<{ state: PointBatchEditorState }>()
const { t } = useI18n()
const reviews = computed(() => {
  const { added, modified, deleted, errors } = props.state.counts.value
  return [
    { value: 'all', label: `${t('collectorBatchEfficiency.all')} ${props.state.rows.value.length}` },
    { value: 'changed', label: `${t('collectorBatchEfficiency.changed')} ${added + modified + deleted}` },
    { value: 'issues', label: `${t('collectorBatchEfficiency.issues')} ${errors}` }
  ]
})
</script>
<style scoped>
.cw-batch-query {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  width: 100%;
  gap: 8px 12px;
}
.cw-batch-search { display: flex; flex: 1 1 240px; min-width: 0; max-width: 560px; }
.cw-batch-query > .ant-segmented { min-height: 28px; display: inline-flex; align-items: center; font-size: 12px; font-variant-numeric: tabular-nums; }
.cw-batch-query .cw-batch-query-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; margin-left: auto; }
@container cw-content (max-width: 880px) {
  .cw-batch-query .cw-batch-query-actions { flex-basis: 100%; margin-left: 0; }
  .cw-batch-query-actions > .ant-btn { margin-left: auto; }
}
.cw-batch-columns{display:flex;flex-direction:column;gap:8px;max-height:50vh;overflow:auto;width:228px}.cw-batch-columns>small{font-size:12px;color:var(--ant-color-text-tertiary,#8c8c8c)}.cw-batch-columns :deep(.ant-checkbox-wrapper){margin:0;font-size:12px}
</style>
