<template>
  <div class="cw-processing-formula">
    <MathExpressionEditor v-if="editor.editing.value" :model-value="editor.pending.value" :context="editor.context.value" :functions-error="editor.functionsError.value" autofocus @update:model-value="editor.update" @invalid="editor.invalid.value=$event" @retry-functions="editor.refreshFunctions">
      <template #view-tools="{finish}">
        <a-button type="text" size="small" :aria-label="$t('collectorProcessing.cancelFormula')" :title="$t('collectorProcessing.cancelFormula')" @click="editor.cancel"><AIcon type="CloseOutlined" /></a-button>
        <a-button
          class="cw-finish-formula"
          type="primary"
          size="small"
          :disabled="editor.invalid.value"
          @click="editor.done(finish)"
        >
          {{ $t(saveOnFinish ? 'collectorPointDraft.saveFormula' : 'collectorProcessing.doneFormula') }}
        </a-button>
      </template>
    </MathExpressionEditor>
    <div v-else-if="editor.value.value" class="cw-processing-formula-preview">
      <ArithmeticSteps v-if="!formulaOnly && editor.simple.value && editor.steps.value" :steps="editor.steps.value" :labels="editor.labels.value" @change="editor.updateSteps" />
      <slot v-else>
        <a-popover :open="previewOpen" :trigger="['hover', 'focus']" placement="topRight" :destroy-tooltip-on-hide="true" overlay-class-name="cw-workspace-popover" @open-change="previewOpen=$event">
          <template #content><div class="cw-formula-preview"><MathExpressionView :node="editor.value.value.root" :context="editor.context.value" compact /></div></template>
          <button type="button" class="cw-formula-button" :aria-label="$t('collectorProcessing.editFormula')" @click="previewOpen=false; editor.start()" @keydown.esc.stop="previewOpen=false"><MathExpressionView :node="editor.value.value.root" :context="editor.context.value" compact /><AIcon type="EditOutlined" /></button>
        </a-popover>
      </slot>
    </div>
    <span v-else class="cw-muted">{{ $t('collectorProcessing.extendedCondition') }}</span>
    <small v-if="editor.typeError.value" class="cw-error" role="alert">{{ $t('collectorProcessing.formulaTypeMismatch') }}</small>
  </div>
</template>
<script setup lang="ts">
import { ArithmeticSteps,MathExpressionEditor,MathExpressionView } from '@jetlinks-web-core/components/Expression'
import { ref } from 'vue'
import type { useProcessingFormula } from '../../hook/useProcessingFormula'
defineProps<{editor:ReturnType<typeof useProcessingFormula>;formulaOnly?:boolean;saveOnFinish?:boolean}>()
const previewOpen=ref(false)
</script>
<style scoped>
.cw-processing-formula { min-width:0; width:100% }
.cw-processing-formula :deep(.formula-editor__toolbar) { flex:none; height:auto; }
.cw-processing-formula :deep(.formula-editor__view-tools) .cw-finish-formula.ant-btn {
  height:24px;
  padding-inline:8px;
  margin-inline-start:4px;
  font-size:12px;
}
.cw-processing-formula :deep(.formula-editor__view-tools) .cw-finish-formula.ant-btn:not(:disabled) {
  background:var(--cw-blue);
  color:var(--jet-theme-text-inverse, #fff);
}
.cw-processing-formula-preview { display:flex; align-items:center; gap:4px; min-width:0; flex-wrap:wrap }
.cw-processing-formula-preview :deep(.expression-arithmetic .expression-arithmetic__operator.ant-select-single) {
  width:42px;
  min-width:42px;
}
.cw-processing-formula-preview :deep(.expression-arithmetic__operator .ant-select-selection-item) {
  text-align:center;
}
.cw-processing-formula-preview :deep(.expression-arithmetic__operator .ant-select-arrow) {
  inset-inline-end:4px;
}
.cw-formula-button { display:flex; align-items:center; justify-content:space-between; gap:6px; min-width:0; width:100%; min-height:30px; padding:3px 6px; border:0; border-radius:3px; background:var(--bg-sunken,var(--cw-bg)); color:inherit; font:inherit; cursor:pointer }
.cw-formula-button:hover,.cw-formula-button:focus-visible { background:var(--jet-theme-primary-soft); outline:1px solid var(--jet-theme-primary,var(--cw-blue)) }
.cw-formula-button :deep(.expression-math-shell) { flex:1; min-width:0 }
.cw-formula-button :deep(.expression-math) { white-space:nowrap; overscroll-behavior-x:contain }
.cw-formula-button > .anticon { flex:none; color:var(--jet-theme-text-secondary,var(--cw-muted)) }
.cw-formula-preview { width:max-content; max-width:min(720px,calc(100vw - 48px)) }
.cw-formula-preview :deep(.expression-math) { white-space:nowrap; overscroll-behavior-x:contain }
@container rule-fields (max-width: 420px) {
  .cw-processing-formula :deep(.formula-editor__toolbar) { grid-template-columns:minmax(0,1fr); }
  .cw-processing-formula :deep(.formula-editor__actions),
  .cw-processing-formula :deep(.formula-editor__operators) { grid-column:1; flex-wrap:wrap; }
  .cw-processing-formula :deep(.formula-editor__symbol) { display:none; }
  .cw-processing-formula :deep(.formula-editor__view-tools) { grid-column:1; grid-row:3; justify-content:flex-end; }
}
</style>
