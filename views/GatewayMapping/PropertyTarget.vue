<template>
  <a-select v-if="hasAlternatives" class="target-select" size="small" :value="null" :bordered="false" :dropdown-match-select-width="320" :dropdown-style="{maxWidth:'calc(100vw - 24px)'}"
    show-search option-filter-prop="searchText" :options="options" :disabled="disabled" :loading="saving" :aria-label="t('GatewayBatch.targetFor',{name:row.name || row.id})"
    @dropdown-visible-change="v => open = v" @select="(_, option) => emit('pick',option.property)">
    <template #placeholder><span class="picker-label">{{ t(row.linked.length ? 'GatewayBatch.linkAnother' : 'GatewayBatch.chooseAndConnect') }}</span></template>
    <template #notFoundContent>{{ t('GatewayBatch.noResults') }}</template>
  </a-select>
  <a-button v-else-if="preferred" class="single-action" size="small" type="link" :disabled="disabled" :loading="saving" :title="preferred.label" @click="emit('pick',preferred.property)">{{ preferred.label }}</a-button>
  <span v-else class="no-action">—</span>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Entry } from './model';
import type { PointRow } from './pointConnections';
const props = defineProps<{
    properties: Entry[];
    row: PointRow;
    disabled: boolean;
    saving: boolean;
}>();
const emit = defineEmits<{
    pick: [
        property: Entry
    ];
}>();
const { t } = useI18n(), open = ref(false);
function option(property: Entry, recommended = false) {
    const name = property.name || property.id, searchText = name + ' (' + property.id + ')';
    const source = recommended ? props.row.source : undefined;
    const label = recommended ? t(source ? 'GatewayBatch.replaceLinkNamed' : 'GatewayBatch.linkNamed', { name }) : searchText;
    return { value: property.id, label, searchText, property };
}
const preferred = computed(() => props.row.target && option(props.row.target, true));
const linkedIds = computed(() => new Set(props.row.linked.map(p => p.id)));
const isAlternative = (p: Entry) => !linkedIds.value.has(p.id) && p.id !== props.row.target?.id;
const hasAlternatives = computed(() => props.properties.some(isAlternative));
const options = computed(() => {
    if (!open.value) {
        return [];
    }
    const others = props.properties.filter(isAlternative).map(p => option(p));
    return preferred.value ? [preferred.value, ...others] : others;
});
</script>
<style scoped>
.target-select { width:11em; max-width:100%; }
.target-select:not(.ant-select-disabled) .picker-label { color:var(--ant-color-link,#1677ff); }
.single-action.ant-btn { max-width:100%; height:auto; padding:0; text-align:start; white-space:normal; }
.no-action { color:var(--ant-color-text-tertiary,#8793a1); }
</style>
