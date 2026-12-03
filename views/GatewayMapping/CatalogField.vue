<template>
  <a-select class="catalog-field" :value="value?.id" :options="options" :placeholder="placeholder" :aria-label="placeholder"
    :open="expanded" @keydown.esc.capture="closeDropdown" :disabled="disabled" show-search :filter-option="false" :loading="loading" option-label-prop="label"
    @search="search" @dropdown-visible-change="onOpen" @popup-scroll="more" @change="select">
    <template #option="entry"><span class="option-name">{{ entry.name }}</span><small>{{ entry.hint }}</small></template>
    <template #notFoundContent><a-spin v-if="loading" size="small" /><span v-else>{{ t('GatewayBatch.noResults') }}</span></template>
  </a-select>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { message } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import { catalogLabels, errorText, pageQuery, searchTerms, type Adapter, type Entry } from './model';
const props = defineProps<{
    api: Adapter;
    gatewayId: string;
    kind: 'collector' | 'device';
    value?: Entry;
    placeholder: string;
    disabled?: boolean;
}>();
const emit = defineEmits<{
    'update:value': [
        entry: Entry | undefined
    ];
}>();
const { t } = useI18n(), items = shallowRef<Entry[]>([]), loading = ref(false);
const options = computed(() => {
    const entries = [...items.value];
    if (!keyword && props.value && !entries.some(e => e.id === props.value!.id)) {
        entries.push(props.value);
    }
    const labels = catalogLabels(entries);
    return entries.map(e => ({ value: e.id, name: e.name || e.id, hint: e.id, label: labels.get(e.id), disabled: loading.value && !initialized }));
});
const expanded = ref(false), size = 30;
let version = 0, keyword = '', page = 0, total = 0, initialized = false, timer: ReturnType<typeof setTimeout>;
async function load(next = 0) {
    const current = ++version;
    loading.value = true;
    try {
        const result = await props.api.page(props.kind, pageQuery(props.kind, props.gatewayId, next, size, {
            terms: searchTerms(keyword, ['name', 'id']),
        }));
        if (current !== version) {
            return;
        }
        items.value = next ? [...items.value, ...result.data] : result.data;
        total = result.total;
        page = next;
        initialized = true;
    }
    catch (err) {
        if (current === version) {
            initialized = false;
            message.error(errorText(err, t('GatewayBatch.networkError')));
        }
    }
    finally {
        if (current === version) {
            loading.value = false;
        }
    }
}
function search(text: string) {
    clearTimeout(timer);
    keyword = text;
    version++;
    initialized = false;
    loading.value = true;
    timer = setTimeout(() => load(), 200);
}
function closeDropdown(event: KeyboardEvent) {
    if (expanded.value) {
        event.stopPropagation();
        expanded.value = false;
    }
}
function onOpen(open: boolean) {
    expanded.value = open;
    if (open && (!initialized || keyword)) {
        clearTimeout(timer);
        keyword = '';
        load();
    }
}
function more(e: Event) {
    const el = e.target as HTMLElement;
    if (initialized && !loading.value && items.value.length < total && el.scrollTop + el.clientHeight >= el.scrollHeight - 12) {
        load(page + 1);
    }
}
function select(id: unknown) { emit('update:value', items.value.find(e => e.id === id) || (id ? props.value : undefined)); }
onBeforeUnmount(() => { version++; clearTimeout(timer); });
</script>
<style scoped>
.catalog-field { min-width: 0; width: 100%; }
.option-name, small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
small { font-size: 12px; color: var(--ant-color-text-secondary, #667085); }
</style>
