<template>
  <div
    class="cw-processing-line"
    :data-rule="rule.key"
  >
    <a-tag
      class="rule-kind"
      :color="rule.color"
    >
      <slot name="label">
        <AIcon :type="rule.icon" />
        {{ rule.title }}
      </slot>
    </a-tag>
    <div class="rule-sentence"><slot /></div>
    <a-button
      type="text"
      size="small"
      :aria-label="$t('collectorProcessing.remove', { name: rule.title })"
      @click="$emit('remove')"
    >
      <AIcon type="DeleteOutlined" />
    </a-button>
    <div
      v-if="$slots.details || error"
      class="rule-details"
    >
      <slot name="details" />
      <small
        v-if="error"
        class="cw-error"
        role="alert"
      >
        {{ error }}
      </small>
    </div>
  </div>
</template>
<script setup lang="ts">
import type { ProcessingRulePresentation } from '../../hook/useProcessingRules'
defineProps<{ rule: ProcessingRulePresentation; error?:string }>()
defineEmits<{ remove: [] }>()
</script>
<style scoped lang="less">
.cw-processing-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
}
.rule-kind {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  max-width: calc(100% - 36px);
  min-width: 0;
}
.rule-sentence {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  flex: 1;
  min-width: 0;
}
.rule-details {
  order: 2;
  flex-basis: 100%;
  min-width: 0;
}
.cw-processing-line :deep(.cw-inline-mode) { width:max-content; max-width:100%; font:inherit; }
.cw-processing-line :deep(.rule-kind .ant-select-single) { --rule-control-height:20px; color:inherit; }
.cw-processing-line :deep(.rule-kind .ant-select-selection-item), .cw-processing-line :deep(.rule-kind .ant-btn) { color:inherit; }
.cw-processing-line :deep(.rule-kind .ant-btn) { height:20px; padding:0; line-height:20px; }
.cw-processing-line :deep(.rule-kind .collector-config-selection .anticon) { color:inherit; }
.cw-processing-line :deep(.cw-processing-clause) { display:contents; }
.cw-processing-line :deep(.cw-processing-phrase) { display:inline-flex; align-items:center; gap:4px; max-width:100%; white-space:nowrap; }
.cw-processing-line > .ant-btn { margin-left:auto; }
.cw-processing-line:has(.cw-processing-formula) .rule-sentence {
  order: 1;
  flex: 1 0 100%;
}
@container rule-fields (max-width: 380px) {
  .cw-processing-line:is([data-rule="outlier"],[data-rule="processor"],[data-rule="deadband"]) .rule-sentence {
    order: 1;
    flex: 1 0 100%;
  }
}
</style>
