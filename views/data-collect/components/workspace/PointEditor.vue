<template>
  <section
    class="cw-editor"
    :aria-label="$t('collectorWorkspace.pointEditor')"
    @pointerdown.capture="beginEdit"
    @click.capture="beginEdit"
    @keydown.capture="beginEdit"
    @input.capture="trackInput"
    @focusout.capture="finishInput"
  >
    <a-form ref="form" layout="vertical" :model="model">
      <div class="cw-editor-heading">
        <div class="cw-point-select cw-point-identity" :class="{ 'cw-content-fields': isNew }">
          <PointIdentity :point="resolved || model">
            <template #icon><EditorIconPicker v-model:value="model.icon"><button type="button" class="cw-icon-button cw-point-icon-edit" :aria-label="$t('collectorWorkspace.icon')"><span class="cw-point-icon-preview"><WorkspaceIcon :object="model" kind="point" :size="16" /></span><AIcon type="EditOutlined" class="cw-icon-edit-mark" aria-hidden="true" /></button></EditorIconPicker></template>
            <template #title>
              <a-form-item
                name="name"
                :class="{ 'cw-name-field': !isNew }"
                :label="isNew ? $t('collectorWorkspace.pointName') : undefined"
                :rules="[{ required: true, message: $t('collectorWorkspace.nameRequired') }]"
              >
                <a-input v-model:value="model.name" :bordered="isNew" :aria-label="$t('collectorWorkspace.pointName')" />
              </a-form-item>
            </template>
            <template #identifier>
              <span class="cw-key-input">
                <a-form-item
                  name="pointKey"
                  :class="{ 'cw-identifier': !isNew }"
                  :label="isNew ? $t('collectorWorkspace.identifier') : undefined"
                  :rules="[{ validator: validateKey, trigger: isNew ? 'blur' : 'submit' }]"
                >
                  <a-input v-model:value="model.pointKey" :bordered="isNew" :aria-label="$t('collectorWorkspace.identifier')" :placeholder="isNew ? undefined : model.id" />
                </a-form-item>
              </span>
            </template>
          </PointIdentity>
          <button type="button" class="cw-icon-button cw-editor-collapse" :disabled="isNew && saving" :aria-label="$t('collectorWorkspace.collapse')" :title="$t('collectorWorkspace.collapse')" :aria-expanded="true" @click="$emit('close')"><AIcon type="DownOutlined" /></button>
        </div>
        <span v-if="!isNew" class="cw-point-status">
          <RuntimeCardMetrics
            v-if="resolved"
            :object="resolved"
            kind="point"
            variant="status"
            @diagnostic-visibility="$emit('diagnosticVisibility', $event)"
          >
            <template #diagnostic><slot name="diagnostic" /></template>
          </RuntimeCardMetrics>
        </span>
      </div>
      <div class="cw-editor-reading cw-point-reading">
        <template v-if="!isNew">
          <small v-if="!isSignalPoint(resolved)">{{ $t('collectorTrial.latest') }}</small>
          <PointValueDisplay
            :point="resolved || model"
            :empty-text="$t('collectorWorkspace.noData')"
            :unit="resolved?.unit || pointUnit(resolved?.metadata?.dataType?.unit) || ''"
          />
          <RuntimeCardMetrics
            v-if="resolved"
            :object="resolved"
            kind="point"
            variant="values"
          />
        </template>
        <small
          v-else
          class="cw-draft-pending"
        >
          {{ $t('collectorPointDraft.hint') }}
        </small>
        <a-tooltip :title="model.description || $t('collectorNotes.label')">
          <button
            type="button"
            class="cw-icon-button"
            :class="{ 'cw-has-note': !!model.description }"
            :aria-label="$t('collectorNotes.label')"
            :aria-expanded="noteExpanded"
            @click="toggleNote"
          >
            <AIcon type="FileTextOutlined" />
          </button>
        </a-tooltip>
      </div>
      <SignalObservation v-if="!isNew && resolved && isSignalPoint(resolved)" :point="resolved" :paused="observationPaused" />
      <a-form-item v-show="noteExpanded" name="description" class="cw-point-remark"><div class="cw-row"><AIcon type="FileTextOutlined" /><a-textarea ref="noteInput" v-model:value="model.description" :bordered="false" :auto-size="{ minRows: 1, maxRows: 3 }" :maxlength="255" :aria-label="$t('collectorNotes.label')" :placeholder="$t('collectorNotes.placeholder')" /></div></a-form-item>
      <section
        class="cw-point-source"
        :aria-label="$t('collectorEditing.source')"
      >
        <div class="cw-between cw-settings-title">
          <h2>
            <AIcon type="NumberOutlined" />
            {{ $t('collectorEditing.source') }}
          </h2>
        </div>
      <a-spin :spinning="plugin.loading.value">
        <a-alert v-if="plugin.error.value" type="error" :message="plugin.error.value" show-icon><template #action><a-button size="small" @click="plugin.retry">{{ $t('collectorWorkspace.retry') }}</a-button></template></a-alert>
        <div class="cw-content-fields cw-source-fields"><RenderComponents v-if="plugin.source.value" :value="plugin.source.value" @ready="ready" @error="onPluginError" /><a-skeleton v-else-if="plugin.loading.value" active :paragraph="{rows:2}" /></div>
      </a-spin>
      <a-alert v-if="sourceChange" type="warning" show-icon :message="changeHint">
        <template #description>
          <div class="cw-row">
            <a-button v-if="sourceChange.canCancel" size="small" @click="plugin.cancelChange">{{ $t('collectorWaveEdit.cancel') }}</a-button>
            <a-button type="primary" size="small" @click="plugin.confirmChange">{{ $t('collectorWaveEdit.confirm') }}</a-button>
          </div>
        </template>
      </a-alert>
      <small v-else-if="plugin.inputState?.incomplete" class="cw-muted" role="status">{{ $t('collectorWaveEdit.incomplete') }}</small>
      </section>
      <section v-if="!sourceBlocked" class="cw-point-settings" :aria-label="$t('collectorWorkspace.acquisitionSettings')">
        <h2 class="cw-settings-title"><AIcon type="ClockCircleOutlined" />{{ $t('collectorWorkspace.acquisitionSettings') }}</h2>
        <AcquisitionSettings :model="model" :capabilities="plugin.capabilities.value" decoding />
      </section>
      <ProcessingRules v-if="!sourceBlocked" ref="rules" :model="model" :capabilities="plugin.capabilities.value" />
      <div v-if="error || pluginError" class="cw-error" role="alert">{{ error || pluginError }}</div>
      <div class="cw-editor-footer">
        <div v-if="!isNew" class="cw-row">
          <slot name="actions" />
        </div>
        <small v-if="formulaPending" class="cw-draft-pending">
          {{ $t('collectorProcessing.finishFormula') }}
        </small>
        <small v-else-if="!isNew && saving" class="cw-muted" role="status">
          <AIcon type="LoadingOutlined" /> {{ $t('PointWorkspace.saving') }}
        </small>
        <small v-else-if="isNew || dirty" class="cw-draft-pending">
          {{ $t('collectorPointDraft.unsaved') }}
        </small>
        <a-button
          v-if="isNew"
          size="small"
          :disabled="saving"
          @click="$emit('cancelNew')"
        >
          {{ $t('collectorPointDraft.cancel') }}
        </a-button>
        <a-button
          v-else-if="showRecovery"
          size="small"
          @click="$emit('restore')"
        >
          {{ $t('collectorWorkspace.restore') }}
        </a-button>
        <j-permission-button
          v-if="isNew || (showRecovery && (error || recovered))"
          size="small"
          type="primary"
          :hasPermission="isNew ? 'data-collect:add' : 'data-collect:update'"
          :loading="saving"
          :disabled="!dirty || !!rules?.error || sourceBlocked"
          @click="apply"
        >
          <AIcon :type="isNew ? 'CheckOutlined' : 'ReloadOutlined'" />
          {{ $t(isNew ? 'collectorWorkspace.apply' : 'collectorWorkspace.retry') }}
        </j-permission-button>
      </div>
    </a-form>
  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useAuthStore } from '@jetlinks-web-core/store'
import { processingPending } from '../../../../utils/processingDraft'
import type { FormInstance } from 'ant-design-vue'
import EditorIconPicker from './EditorIconPicker.vue'
import type { CollectorObject, PointRow } from '../../../../types/workspace'
import { usePointPlugin } from '../../hook/usePointPlugin'
import RenderComponents from '../../../../components/RenderComponents'
import AcquisitionSettings from './AcquisitionSettings.vue'
import ProcessingRules from './ProcessingRules.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import PointValueDisplay from './PointValueDisplay.vue'
import SignalObservation from './SignalObservation.vue'
import { pointUnit } from '../../../../utils/pointValueView'
import { isSignalPoint } from '../../../../utils/signalObservation'
import PointIdentity from './PointIdentity.vue'
import RuntimeCardMetrics from './RuntimeCardMetrics.vue'
import { useI18n } from 'vue-i18n'
import { _validateField } from '../../../../api/data-collect/collector'
const { t } = useI18n()
const props = defineProps<{
  model: CollectorObject
  collector: CollectorObject
  resolved?: PointRow
  observationPaused?: boolean
  dirty: boolean
  saving: boolean
  error?: string
}>()
const isNew = computed(() => props.model.id.startsWith('_new:'))
const emit = defineEmits<{
  apply: [validate: () => Promise<unknown>]
  restore: []
  cancelNew: []
  close: []
  ready: [model: CollectorObject]
  diagnosticVisibility: [visible: boolean]
}>()
const form = ref<FormInstance>(), rules = ref<InstanceType<typeof ProcessingRules>>(), pluginError = ref('')
const noteExpanded = ref(!!props.model.description), noteInput = ref<{ focus: () => void }>()
function toggleNote() { noteExpanded.value = !noteExpanded.value; if (noteExpanded.value) void nextTick(() => noteInput.value?.focus()) }
const plugin = usePointPlugin(props.model, props.collector, props.resolved, true)
const sourceChange = computed(() => plugin.inputState?.change)
const changeHint = computed(() => {
  if (!sourceChange.value?.toSignal) return t('collectorWaveEdit.leaveSignal')
  return t(sourceChange.value.removeRules ? 'collectorWaveEdit.removeRules' : 'collectorWaveEdit.changeAccess')
})
const sourceBlocked = computed(() => !!(plugin.loading.value || plugin.awaitingForm?.value || plugin.metadataLoading.value || pluginError.value ||
  plugin.error.value || plugin.inputState?.incomplete || sourceChange.value))
function ready() {
  if (!pluginError.value && !plugin.error.value) plugin.formReady?.()
  emit('ready', props.model)
}
function onPluginError(cause: Error) { pluginError.value = cause.message; ready() }
watch(plugin.error, error => { if (error) ready() })
async function validateKey() {
  if (!props.model.pointKey || !isNew.value && props.model.pointKey === props.resolved?.pointKey) return
  const response = await _validateField(props.collector.id, { pointKey: props.model.pointKey, id: props.model.id.startsWith('_new:') ? undefined : props.model.id })
  if (!response.success || response.result?.passed === false) throw new Error(response.result?.reason || response.message || t('collectorWorkspace.identifierDuplicate'))
}
const auth = useAuthStore()
const formulaPending = computed(() => processingPending(props.model))
// 切换点位时，等待插件信息的修改会随草稿保留，重新打开后由用户决定是否重试。
const recovered = ref(props.dirty && !props.saving && !formulaPending.value)
watch(() => props.dirty, dirty => { if (!dirty) recovered.value = false })
const showRecovery = computed(() => props.dirty && !props.saving && !formulaPending.value &&
  (recovered.value || props.error || pluginError.value || plugin.error.value || rules.value?.error || !auth.hasPermission('data-collect:update')))
let interacted = false
let typing: EventTarget | null = null
let pendingEdit = false

function beginEdit() { interacted = true }
function trackInput(event: Event) {
  beginEdit()
  const field = event.target
  if (field instanceof Element && field.matches('textarea,input:not([type=checkbox],[type=radio],[role=combobox])') &&
    !field.closest('.formula-editor')) {
    typing = field
  }
}
function finishInput(event: FocusEvent) {
  if (typing !== event.target) return
  typing = null
  void nextTick(saveEdit)
}

// 插件初始化和实时数据回显不触发保存。文本等失焦，选择器和规则在本轮联动结束后提交。
watch(() => props.model, () => {
  if (isNew.value || !interacted) return
  pendingEdit = true
  saveEdit()
}, { deep: true, flush: 'post' })
watch([sourceBlocked, formulaPending], saveEdit, { flush: 'post' })
function saveEdit() {
  if (!pendingEdit || typing || sourceBlocked.value || formulaPending.value) return
  pendingEdit = false
  if (props.dirty || props.saving) apply()
}
function apply() {
  if (!isNew.value && !auth.hasPermission('data-collect:update')) return
  if (!form.value || !rules.value || rules.value.error || sourceBlocked.value) return
  const editor = form.value
  const processing = rules.value
  emit('apply', async () => {
    await processing.validate()
    await editor.validate()
    if (sourceBlocked.value || rules.value !== processing) throw new Error(t('collectorWaveEdit.incomplete'))
  })
}
</script>
