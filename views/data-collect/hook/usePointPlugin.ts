import { onBeforeUnmount, provide, reactive, ref } from 'vue'
import { cloneDeep, isEqual } from 'lodash-es'
import { useI18n } from 'vue-i18n'
import { devGetProtocol } from '../../../utils/utils'
import { queryPointMetadata } from '../../../api/data-collect/collector'
import { DATA_COLLECTOR_SAVE_TYPE } from '../data'
import { isSignalType, pointTypeId, stateValue, type CollectorObject, type PluginConfiguration, type PointCapabilities } from '../../../types/workspace'

const resources = new Map<string, Promise<string | undefined>>()
type Source = { configuration: PluginConfiguration; metadata: PointCapabilities }
// 切换点位后重开未完成的草稿，取消仍要回到最近一次确认的源，不覆盖其他正在编辑的字段。
const confirmedSources = new WeakMap<CollectorObject, Source>()
const scalarKeys = ['codec', 'byteLayout', 'outlier', 'converter', 'processor', 'deadband']
const scalarFeatures = ['changedOnly', 'storageOutlier', 'storageDeadband']

/** The same injected model and metadata events serve single and batch configuration. */
export function usePointPluginContext(model: CollectorObject, collector: CollectorObject, resolved?: CollectorObject) {
  const { t } = useI18n()
  // A restored draft may have changed protocol fields: reuse metadata only for the configuration it describes.
  let confirmed = confirmedSources.get(model) || {
    configuration: cloneDeep(resolved?.configuration || model.configuration || {}),
    metadata: resolved?.metadata || {}
  }
  const initial = isEqual(model.configuration || {}, confirmed.configuration) && pointTypeId(confirmed.metadata.dataType)
    ? confirmed.metadata
    : resolved?.metadata && isEqual(model.configuration || {}, resolved.configuration || {}) ? resolved.metadata : undefined
  const capabilities = ref<PointCapabilities>(initial || {}), error = ref(''), metadataLoading = ref(false)
  let metadataInput: {provider:string;properties:PluginConfiguration}|undefined = initial
    ? {provider:model.provider,properties:{configuration:cloneDeep(model.configuration || {})}} : undefined
  let disposed = false, metadataRevision = 0
  model.configuration ||= {}; model.managedConfiguration ||= {}; model.features ||= []
  const template = {
    ...collector,
    ...cloneDeep(collector.configuration?.template || {}),
    configuration: collector.configuration
  }
  provide('plugin-form', model)
  provide('point-form-collector', template)
  provide('point-collector-configuration', collector.managedConfiguration)
  provide(DATA_COLLECTOR_SAVE_TYPE, 'point')
  provide('metadata-configuration', capabilities)
  const inputState = reactive<{
    incomplete: boolean
    change?: { toSignal: boolean; removeRules: boolean; canCancel: boolean }
  }>({ incomplete: false })
  let candidate: Source | undefined
  function commitSource(source: Source, removeConflicts = false) {
    const { metadata } = source
    const managed = model.managedConfiguration!
    if (isSignalType(metadata.dataType)) {
      if (removeConflicts && inputState.change?.removeRules) {
        scalarKeys.forEach(key => { delete managed[key] })
        model.features = model.features!.filter(key => !scalarFeatures.includes(key))
      }
      if (!isEqual(model.accessModes, ['subscribe'])) model.accessModes = ['subscribe']
    } else {
      if (removeConflicts) {
        delete managed.signal
        const modes = metadata.accessModes?.map(stateValue)
        if (modes?.length && !modes.includes('subscribe')) model.accessModes = [modes.includes('read') ? 'read' : modes[0]]
      }
      if (managed.codec && metadata.autoCodec === false && Array.isArray(metadata.supportCodecs)
        && !metadata.supportCodecs.some(codec => codec.id === managed.codec)) {
        managed.codec = undefined
      }
    }
    confirmed = source
    confirmedSources.set(model, source)
    capabilities.value = metadata
    candidate = undefined
    inputState.change = undefined
  }
  function resolveSource(metadata: PointCapabilities) {
    const source = { configuration: cloneDeep(model.configuration), metadata }
    const managed = model.managedConfiguration!
    const wasSignal = isSignalType(confirmed.metadata.dataType)
    // 老插件允许不返回类型，已选择特征的点位必须有明确的输入类型才可继续。
    if (!pointTypeId(metadata.dataType) && (managed.signal != null || wasSignal)) {
      inputState.incomplete = true
      return
    }
    const toSignal = isSignalType(metadata.dataType)
    const canCancel = !isEqual(confirmed.configuration, model.configuration)
    // 已存信号可能带有不执行的旧规则。仅从其他输入切入时提示清理，后续改源以最近确认的类型为准。
    const removeRules = toSignal && canCancel && !wasSignal &&
      (scalarKeys.some(key => managed[key] != null) || model.features!.some(key => scalarFeatures.includes(key)))
    const changeAccess = !isEqual(model.accessModes, ['subscribe']) && canCancel
    if (toSignal ? removeRules || changeAccess : managed.signal != null) {
      candidate = source
      inputState.change = { toSignal, removeRules, canCancel }
      return
    }
    commitSource(source)
  }
  function confirmChange() {
    if (!candidate) return
    if (!isEqual(candidate.configuration, model.configuration)) {
      void loadMetadata(model.provider, { configuration: model.configuration })
      return
    }
    commitSource(candidate, true)
  }
  function cancelChange() {
    if (!inputState.change?.canCancel) return
    model.configuration = cloneDeep(confirmed.configuration)
    metadataInput = { provider: model.provider, properties: { configuration: cloneDeep(confirmed.configuration) } }
    capabilities.value = confirmed.metadata
    candidate = undefined
    inputState.change = undefined
  }
  // 沿用已保存的普通点元数据时不重新清理解码器，也不产生初始草稿改动。
  if (initial && (isSignalType(initial.dataType) || model.managedConfiguration.signal != null)) resolveSource(initial)
  async function loadMetadata(provider: string, configuration?: PluginConfiguration | false): Promise<void> {
    if (!configuration) {
      ++metadataRevision
      metadataInput = undefined
      candidate = undefined
      inputState.change = undefined
      capabilities.value = {}
      metadataLoading.value = false
      error.value = ''
      inputState.incomplete = true
      return
    }
    const input={provider,properties:configuration}
    if(isEqual(input,metadataInput))return
    metadataInput=cloneDeep(input)
    const revision = ++metadataRevision
    const configurationAtRequest = cloneDeep(model.configuration)
    inputState.incomplete = false
    candidate = undefined
    inputState.change = undefined
    capabilities.value = {}
    metadataLoading.value = true; error.value = ''
    try {
      const response = await queryPointMetadata(provider, metadataInput.properties)
      if (disposed || revision !== metadataRevision) return
      // 插件可能只监听与地址相关的字段，请求期间草稿已变化时重新核对完整配置。
      if (!isEqual(configurationAtRequest, model.configuration)) {
        metadataInput = undefined
        return loadMetadata(provider, { configuration: model.configuration })
      }
      if (response.success) {
        resolveSource(response.result || {})
      }
      if (!response.success) { metadataInput = undefined; error.value = response.message || t('collectorWorkspace.loadFailed') }
    } catch (cause) { if (!disposed && revision === metadataRevision) {metadataInput=undefined;error.value = cause instanceof Error ? cause.message : String(cause)} }
    finally { if (!disposed && revision === metadataRevision) metadataLoading.value=false }
  }
  provide('point-metadata-events', { pointMetadataEvents: loadMetadata })
  onBeforeUnmount(() => { disposed = true; ++metadataRevision })
  return { capabilities, error, metadataLoading, loadMetadata, inputState, confirmChange, cancelChange }
}

/** Source loading is needed only when the plugin component is not already supplied. */
export function usePointPlugin(model: CollectorObject, collector: CollectorObject, resolved?: CollectorObject, waitForForm = false) {
  const { t } = useI18n(), context = usePointPluginContext(model, collector, resolved)
  const source = ref(''), loading = ref(true), error = context.error
  const awaitingForm = ref(waitForForm)
  // 插件在 setup 中可声明配置未完成，也可自行发起解析。挂载后只为未声明的插件补查。
  function formReady() {
    if (!awaitingForm.value) return
    awaitingForm.value = false
    if (context.inputState.incomplete || context.metadataLoading.value || context.inputState.change || error.value) return
    void context.loadMetadata(model.provider, { configuration: model.configuration })
  }
  let disposed = false
  async function load() {
    loading.value = true; error.value = ''
    if (!resources.has(model.provider)) resources.set(model.provider, devGetProtocol(model.provider, 'point'))
    try {
      const value = await resources.get(model.provider)
      if (disposed) return
      if (typeof value !== 'string' || !value.trim() || !/<(template|script)[\s>]/.test(value)) { resources.delete(model.provider); throw new Error(t('collectorWorkspace.pluginUnavailable')) }
      source.value = value
      if (!awaitingForm.value) void context.loadMetadata(model.provider, { configuration: model.configuration })
    } catch (cause) { if (!disposed) error.value = cause instanceof Error ? cause.message : String(cause) }
    finally { if (!disposed) loading.value = false }
  }
  void load()
  onBeforeUnmount(() => { disposed = true })
  return { ...context, source, loading, retry: load, awaitingForm, formReady }
}
