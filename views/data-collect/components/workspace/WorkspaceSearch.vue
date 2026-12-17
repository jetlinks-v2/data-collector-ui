<template>
  <ConditionFilter
    class="cw-workspace-search"
    :fields="fields"
    :model-value="value"
    :placeholder="label"
    :disabled="disabled"
    @update:model-value="$emit('update:value', $event)"
    @change="$emit('search')"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ConditionFilter, { type ConditionFilterField, type ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'

const props = defineProps<{ value: ConditionFilterTerm[]; label: string; points?: boolean; disabled?: boolean }>()
defineEmits<{ 'update:value': [value: ConditionFilterTerm[]]; search: [] }>()
const { t } = useI18n()
const fields = computed<ConditionFilterField[]>(() => {
  const titles: Record<string, string> = props.points
    ? { name: 'collectorWorkspace.name', pointKey: 'collectorWorkspace.identifier', address: 'collectorBatch.field.address' }
    : { name: 'collectorWorkspace.name', id: 'collectorWorkspace.identifier' }
  return Object.entries(titles).map(([dataIndex, title]) => ({
    dataIndex,
    title: t(title),
    search: { type: 'string', defaultTermType: 'like', termTypeOptions: ['like', 'eq'] }
  }))
})
</script>

<style scoped>
.cw-workspace-search {
  --shell-input-bg: color-mix(in srgb, var(--cw-blue) 5%, var(--cw-panel));
  --shell-input-hover-bg: color-mix(in srgb, var(--cw-blue) 8%, var(--cw-panel));
}
</style>
