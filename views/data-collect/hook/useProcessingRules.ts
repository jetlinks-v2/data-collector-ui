import { computed, onScopeDispose, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Modal } from 'ant-design-vue'
import { accessValues, isSignalType, type CollectorObject, type PointCapabilities } from '../../../types/workspace'
import { getPointDataType } from '../../../api/data-collect/collector'
import { useProcessingFormula } from './useProcessingFormula'
import { currentValue, expression } from '../../../utils/processingExpression'
import { pointCleaning, pointMappings, validPointCleaning, validPointMapping } from '../../../utils/pointProcessing'
import { processingDraft } from '../../../utils/processingDraft'
import { pointStorageFeatures as storageFeatures } from '../../../utils/pointStorage'
import { signalFeatureIds, validSignalOutputs } from '../../../utils/signalFeatures'
import { createAlarmConfiguration, useProcessingAlarm } from './useProcessingAlarm'
import { signalAlgorithms,cleaningSignalAlgorithms,signalDefaults,validSignal,validDecimal,supportsSignalInput,type SignalAlgorithm } from '../../../utils/signalProcessing'

export type ProcessingRuleKey =
  | 'converter'
  | 'processor'
  | 'outlier'
  | 'changedOnly'
  | 'deadband'
  | 'storage'
  | 'handler'
  | 'cloudReport'
export interface ProcessingRulePresentation { key:ProcessingRuleKey; title:string; icon:string; color:string; description:string; disabled?:boolean }

/** 共用点位草稿；仅用户操作才写配置，展开和读取不会重置点位覆盖或采集器默认值。 */
export function useProcessingRules(
  getModel: () => CollectorObject,
  getCapabilities: () => PointCapabilities = () => ({}),
  getInputTypes: (algorithm: string) => string[] | undefined = () => undefined,
  outputScope?: 'point' | 'template'
) {
  const { t } = useI18n()
  const managed = computed(() => getModel().managedConfiguration || {})
  const waveInput = computed(() => isSignalType(getCapabilities().dataType))
  const waveOutputs = computed<string[]>({
    get: () => Array.isArray(managed.value.signal?.outputs) ? managed.value.signal.outputs : [],
    set: outputs => {
      const model = getModel()
      model.managedConfiguration ||= {}
      model.managedConfiguration.signal = { ...managed.value.signal, outputs }
    }
  })
  const waveError = computed(() => {
    if (!waveInput.value) return managed.value.signal != null ? t('collectorWaveEdit.incomplete') : ''
    const modes = accessValues(getModel())
    if (modes.length !== 1 || modes[0] !== 'subscribe') {
      return t('collectorWaveEdit.subscribeOnly')
    }
    const outputs = waveOutputs.value
    if (validSignalOutputs(outputs)) return ''
    const unknown = outputs.filter(id => !signalFeatureIds.includes(id))
    return unknown.length ? t('collectorWaveEdit.unknownOutputs', { ids: unknown.join(', ') }) : t('collectorWaveEdit.required')
  })
  const decodedType = ref<string>()
  let typeRevision = 0
  watch(() => waveInput.value ? undefined : managed.value.codec, async codec => {
    const revision = ++typeRevision
    decodedType.value = undefined
    if (!codec) return
    try {
      const response = await getPointDataType(codec)
      if (revision === typeRevision && response.success) decodedType.value = response.result?.dataType?.id || response.result?.dataType?.type
    } catch { /* 未知类型保留已有配置，不按解码器名字猜测能力。 */ }
  }, { immediate:true })
  onScopeDispose(() => { ++typeRevision })
  const numeric = computed(() => {
    const type = managed.value.codec ? decodedType.value : getCapabilities().dataType?.id || getCapabilities().dataType?.type
    return !type || ['number','byte','short','int','long','float','double','decimal'].includes(type)
  })
  const hasChangedOnly = computed(() => getModel().features?.includes('changedOnly') || false)
  const inputType = computed(() => (managed.value.codec ? decodedType.value : getCapabilities().dataType?.id || getCapabilities().dataType?.type) || 'unknown')
  const writable = computed(()=>getModel().accessModes?.some(mode=>typeof mode === 'string' ? mode === 'write' : mode.value === 'write'))
  const mapping = computed(() => {
    const converter = managed.value.converter
    return converter?.enabled && converter.provider === 'point-mapping' ? converter.configuration?.type : undefined
  })
  const signalType = computed(() => mapping.value === 'bit' ? 'boolean' : mapping.value === 'enum' ? 'string' : inputType.value)
  const signalNumeric = computed(() => numeric.value && !['boolean','string'].includes(signalType.value))
  const supportsEdge = computed(() => signalNumeric.value || signalType.value === 'boolean')
  function pointOption(value: string, icon: string, disabled = false) {
    return { value, icon, label: t('pointProcessing.' + value), description: t('pointProcessing.' + value + 'Hint'), disabled }
  }
  const signalAlgorithm = computed({
    get:(): SignalAlgorithm | 'edge' => managed.value.processor?.provider === 'edge' ? 'edge' : managed.value.processor?.configuration?.algorithm,
    set:(algorithm:SignalAlgorithm | 'edge')=>{
      if (signalAlgorithm.value === algorithm) return
      const processor = managed.value.processor
      if (algorithm === 'edge') {
        processor.provider = 'edge'
        processor.configuration = { direction: 'rising' }
        return
      }
      if (processor.provider === 'edge') {
        processor.provider = 'signal'
        processor.configuration = signalDefaults(algorithm)
        return
      }
      const defaults=signalDefaults(algorithm),configuration={...defaults,...managed.value.processor.configuration,algorithm}
      // 保留草稿参数，但窗口规格不兼容时使用新算法的默认值。
      if (defaults.window !== undefined && !validSignal({...defaults,window:configuration.window})) configuration.window=defaults.window
      managed.value.processor.configuration=configuration
    },
  })
  const signalOptions = computed(()=>[
    pointOption('edge', 'SwapOutlined', !supportsEdge.value),
    ...signalAlgorithms.map(item=>({value:item.value,icon:item.icon,label:t(`collectorSignal.${item.key}`),description:t(`collectorSignal.${item.key}Hint`),disabled:!supportsSignalInput(signalType.value,getInputTypes(item.value))})),
  ])
  const outputNumeric = computed(()=>signalNumeric.value && !(managed.value.processor?.enabled && managed.value.processor.configuration?.algorithm === 'hysteresis'))
  const pushModes = computed(() => [
    {value:'absolute',label:t('collectorSignal.changeAbsolute'),icon:'SwapOutlined',description:t('collectorSignal.changeHint'),disabled:!outputNumeric.value},
    {value:'spanPercent',label:t('collectorSignal.changeSpan'),icon:'PercentageOutlined',description:t('collectorSignal.spanHint'),disabled:!outputNumeric.value},
    {value:'formula',label:t('collectorSignal.changeFormula'),icon:'FunctionOutlined',description:t('collectorSignal.changeFormulaHint')},
    pointOption('interval', 'ClockCircleOutlined'),
    pointOption('count', 'NumberOutlined'),
  ])
  const pushMode = computed({
    get:()=>['sample','change'].includes(managed.value.deadband?.provider) ? managed.value.deadband.configuration?.type || 'absolute' : 'formula',
    set:(mode:string)=>{
      if (mode !== 'formula') formulas.deadband.cancel()
      const old = managed.value.deadband
      if (mode === 'count' || mode === 'interval') {
        getModel().managedConfiguration!.deadband = { ...old, enabled:true, provider:'sample', configuration:{ type:mode, every:mode === 'count' ? 2 : 1000 } }
        return
      }
      const configuration = old?.provider === 'sample' ? {} : old?.configuration || {}
      getModel().managedConfiguration!.deadband={...old,enabled:true,provider:mode === 'formula' ? 'expression' : 'change',configuration:{...configuration,...(mode === 'formula' ? {expression:configuration.expression || expression({type:'literal',valueType:'boolean',value:true})} : {type:mode,threshold:configuration.threshold ?? 0})}}
    },
  })
  const storageValues = computed({
    get:() => (getModel().features || []).filter(value => storageFeatures.includes(value)),
    set:(values: string[]) => { getModel().features = [...(getModel().features || []).filter(value => !storageFeatures.includes(value)), ...values] },
  })
  const storageOptions = computed(() => storageFeatures.map((value, i) => ({ value, label:t(`collectorProcessing.storage${i}`), icon:['DatabaseOutlined','WarningOutlined','FilterOutlined'][i], description:t(`collectorProcessing.storageHint${i}`) })))
  const cleaningAction = computed({
    get:() => managed.value.outlier?.provider === 'signal' ? managed.value.outlier.configuration.algorithm : managed.value.outlier?.provider === 'valid-number' ? 'valid-number' : managed.value.outlier?.configuration?.action || 'ignore',
    set:(action:string) => {
      const rule=managed.value.outlier
      if (Object.hasOwn(pointCleaning, action)) {
        rule.provider = 'point-cleaning'
        rule.configuration = { action, ...structuredClone(pointCleaning[action as keyof typeof pointCleaning]) }
        return
      }
      if (rule.provider === 'point-cleaning') rule.configuration = { min:0, max:100 }
      if (cleaningSignalAlgorithms.includes(action as SignalAlgorithm)) {
        rule.provider='signal'
        rule.configuration={...signalDefaults(action as SignalAlgorithm),beforeConversion:true}
        return
      }
      rule.provider=action === 'valid-number' ? action : 'range'
      rule.configuration={...rule.configuration,beforeConversion:true,...(action === 'valid-number' ? {} : {action})}
    },
  })
  const cleaningOptions = computed(() => [
    { value:'ignore', label:t('collectorProcessing.keepRange'), icon:'SafetyOutlined', description:t('collectorProcessing.keepRangeHint'),disabled:!numeric.value },
    { value:'clamp', label:t('collectorProcessing.clampRange'), icon:'CompressOutlined', description:t('collectorProcessing.clampRangeHint'),disabled:!numeric.value },
    { value:'valid-number', label:t('collectorSignal.validNumber'), icon:'CheckCircleOutlined', description:t('collectorSignal.validNumberHint'), disabled:!numeric.value && inputType.value !== 'array' },
    ...Object.keys(pointCleaning).map(action => pointOption(action, 'SafetyOutlined', action !== 'quality' && !numeric.value)),
    ...signalOptions.value.filter(item=>cleaningSignalAlgorithms.includes(item.value as SignalAlgorithm)).map(item=>({...item,disabled:!numeric.value})),
  ])
  const conversionModes = computed(() => [
    { value:'simple', label:t('collectorProcessing.simpleConversion'), icon:'CalculatorOutlined', description:t('collectorProcessing.simpleConversionHint'), disabled:!numeric.value },
    { value:'formula', label:t('collectorProcessing.formulaConversion'), icon:'FunctionOutlined', description:t('collectorProcessing.formulaConversionHint') },
    ...Object.keys(pointMappings).map(type => {
      const option = pointOption(type, 'SwapOutlined', !!writable.value || (type !== 'enum' && !numeric.value))
      if (writable.value) option.description = t('pointProcessing.readOnly')
      return option
    }),
  ])
  const cloudHandler = 'edgeCollectorDataHandler'
  const outputSettings = () =>
    outputScope === 'template' ? getModel().configuration.template?.configuration : getModel().configuration
  const enabled = (key: ProcessingRuleKey) =>
    key === 'cloudReport'
      ? outputSettings()?.outputHandler === cloudHandler
      : key === 'changedOnly'
      ? hasChangedOnly.value
      : key === 'storage'
      ? !!storageValues.value.length
      : !!managed.value[key]?.enabled
  const rules = computed<ProcessingRulePresentation[]>(() => [
    { key:'converter', title:t('collectorProcessing.conversion'), icon:'CalculatorOutlined', color:'purple', description:t('collectorOptions.calculationHint') },
    { key:'processor', title:t('collectorSignal.title'), icon:'LineChartOutlined', color:'purple', description:t('collectorSignal.hint'), disabled:!signalNumeric.value && !['boolean','string','enum'].includes(signalType.value) },
    { key:'outlier', title:t('collectorProcessing.cleaning'), icon:'SafetyOutlined', color:'blue', description:t('collectorProcessing.cleaningHint') },
    { key:'changedOnly', title:t('collectorProcessing.change'), icon:'SwapOutlined', color:'cyan', description:t('collectorProcessing.changeHint') },
    { key:'deadband', title:t('collectorProcessing.conditions'), icon:'FilterOutlined', color:'cyan', description:t('collectorProcessing.conditionsHint') },
    { key:'storage', title:t('collectorProcessing.storage'), icon:'DatabaseOutlined', color:'default', description:t('collectorProcessing.storageHint') },
    ...(outputScope
      ? [
          {
            key: 'cloudReport' as const,
            title: t('cloudReport.title'),
            icon: 'CloudUploadOutlined',
            color: 'blue',
            description: t('cloudReport.pointHint')
          }
        ]
      : []),
    { key:'handler', title:t('collectorProcessing.alarm'), icon:'AlertOutlined', color:'orange', description:t('collectorProcessing.alarmHint') },
  ])
  const groups = computed(() => {
    const convertedCleaning = enabled('outlier') && !!managed.value.outlier?.provider && !['expression','valid-number','signal','point-cleaning'].includes(managed.value.outlier.provider) && !managed.value.outlier.configuration?.beforeConversion && enabled('converter')
    const stages=[
    { key:'cleaning', title:t('collectorProcessing.cleaning'), description:t(convertedCleaning ? 'collectorProcessing.cleaningConvertedHint' : 'collectorProcessing.cleaningSourceHint'), rules:rules.value.filter(rule => rule.key === 'outlier') },
    { key:'calculation', title:t('collectorProcessing.conversion'), description:t('collectorProcessing.conversionStageHint'), rules:rules.value.filter(rule => rule.key === 'converter') },
    { key:'signal', title:t('collectorSignal.title'), description:t(enabled('converter') ? 'collectorProcessing.processingConvertedHint' : 'collectorProcessing.processingSourceHint'), rules:rules.value.filter(rule => rule.key === 'processor') },
    { key:'output', title:t('collectorProcessing.outputConditions'), description:t('collectorProcessing.outputConditionsHint'), rules:rules.value.filter(rule => ['changedOnly','deadband'].includes(rule.key)) },
    ...(outputScope
      ? [
          {
            key: 'destination',
            title: t('cloudReport.destination'),
            description: t('cloudReport.pointHint'),
            rules: rules.value.filter((rule) => rule.key === 'cloudReport')
          }
        ]
      : []),
    { key:'actions', title:t('collectorProcessing.alarm'), description:t('collectorProcessing.alarmHint'), rules:rules.value.filter(rule => rule.key === 'handler') },
    ]
    // 旧配置只交换清洗与换算，后续滤波仍在清洗后；展示顺序不改写已保存的配置。
    if (convertedCleaning) [stages[0],stages[1]]=[stages[1],stages[0]]
    return waveInput.value ? stages.filter(stage => stage.key === 'destination' || stage.key === 'actions') : stages
  })
  const visibleGroups = computed(() => groups.value.map(group => ({ ...group, rules:group.rules.filter(rule => enabled(rule.key)) })).filter(group => group.rules.length))
  function add(key: ProcessingRuleKey) {
    const model = getModel()
    if (key === 'cloudReport') {
      const config =
        outputScope === 'template' ? ((model.configuration.template ||= {}).configuration ||= {}) : model.configuration
      config.outputHandler = cloudHandler
      return
    }
    if (key === 'changedOnly') { if (!hasChangedOnly.value) model.features = [...(model.features || []), key]; return }
    if (key === 'storage') { if (!storageValues.value.length) storageValues.value = ['storageData']; return }
    const defaults = key === 'converter' ? { provider:'expression', configuration:{ expression:expression(currentValue) } }
      : key === 'processor' ? {provider:'signal',configuration:signalDefaults(signalNumeric.value ? 'ema' : 'debounce')}
      : key === 'outlier' && !numeric.value && inputType.value !== 'array' ? { provider:'point-cleaning', configuration:{action:'quality',states:['good']} }
      : key === 'outlier' ? { provider:inputType.value === 'array' ? 'valid-number' : 'range', configuration:{ min:0, max:100, action:'ignore', beforeConversion:true } }
      : key === 'deadband' ? { provider:'expression', configuration:{ expression:expression({ type:'literal',valueType:'boolean',value:true }) } }
      : { provider:'alarm', configuration:createAlarmConfiguration() }
    model.managedConfiguration ||= {}
    const old = model.managedConfiguration[key]
    model.managedConfiguration[key] = old?.provider
      ? { ...old, enabled:true, configuration:old.configuration || {} }
      : { ...defaults, enabled:true }
  }
  function remove(key: ProcessingRuleKey) {
    if (key === 'cloudReport') {
      delete outputSettings()?.outputHandler
      return
    }
    if (key === 'outlier' || key === 'converter' || key === 'deadband') formulas[key].cancel()
    if (key === 'converter') writeFormula.cancel()
    if (key === 'changedOnly') getModel().features = getModel().features?.filter(item => item !== key)
    else if (key === 'storage') storageValues.value = []
    else if (managed.value[key]) managed.value[key].enabled = false
  }
  function configure(key: 'handler', configuration: Record<string, unknown>) {
    getModel().managedConfiguration![key] = { ...managed.value[key], configuration }
  }
  const schema = () => ({ ...getCapabilities().dataType, type:(managed.value.codec ? decodedType.value : getCapabilities().dataType?.type || getCapabilities().dataType?.id) || 'unknown' })
  const outputSchema = () => managed.value.processor?.enabled && managed.value.processor.configuration?.algorithm === 'hysteresis'
    ? { type:'boolean' } : mapping.value ? { type:signalType.value } : schema()
  const formulas = Object.fromEntries((['outlier','converter','deadband'] as const).map(key => [key,useProcessingFormula(key,()=>managed.value[key],value=>{ getModel().managedConfiguration![key]=value },key === 'deadband' ? outputSchema : schema,()=>processingDraft(getModel())[key])])) as Record<'outlier'|'converter'|'deadband',ReturnType<typeof useProcessingFormula>>
  const writeFormula = useProcessingFormula('converter',()=>managed.value.converter,value=>{ getModel().managedConfiguration!.converter=value },schema,()=>processingDraft(getModel()).writeExpression,'writeExpression')
  watch(waveInput, active => {
    if (!active) return
    Object.values(formulas).forEach(formula => formula.cancel())
    writeFormula.cancel()
  }, { immediate: true })
  const simpleConversion = computed(() => managed.value.converter?.provider === 'scale' || formulas.converter.simple.value)
  const conversion = computed(() => {
    const mode = formulas.converter.editing.value ? 'formula' : mapping.value || (simpleConversion.value ? 'simple' : 'formula')
    return conversionModes.value.find(item => item.value === mode)
  })
  function changeConversionMode(mode:string) {
    const editor = formulas.converter
    const converter = managed.value.converter
    if (Object.hasOwn(pointMappings, mode)) {
      if (mapping.value === mode || writable.value) return
      editor.cancel()
      writeFormula.cancel()
      converter.provider = 'point-mapping'
      converter.configuration = { type:mode, ...structuredClone(pointMappings[mode as keyof typeof pointMappings]) }
      return
    }
    if (mapping.value) {
      // 公式保存时再替换映射，取消编辑时保留已配置的量程或枚举项。
      if (mode === 'formula') editor.start(expression(currentValue))
      else {
        converter.configuration = {}
        editor.resetSimple()
      }
      return
    }
    if (mode === 'formula') { editor.start();return }
    if (simpleConversion.value) return
    if (editor.canSimplify.value && !editor.invalid.value) editor.simplify()
    else Modal.confirm({ title:t('collectorProcessing.resetConversionTitle'), content:t('collectorProcessing.resetConversionHint'), okText:t('collectorProcessing.resetConversion'), cancelText:t('collectorProcessing.cancelFormula'), onOk:editor.resetSimple })
  }
  const alarm = useProcessingAlarm(() => managed.value.handler?.configuration || {}, value => configure('handler', value), () => enabled('handler') && managed.value.handler.provider === 'alarm')
  const errors = computed<Partial<Record<ProcessingRuleKey,string>>>(() => {
    const result: Partial<Record<ProcessingRuleKey,string>> = {}, { outlier, converter, deadband, handler } = managed.value
    if (handler?.enabled && handler.provider === 'alarm' && alarm.limit.value.enabled) {
      const { time, threshold } = alarm.limit.value
      if (!alarm.trigger.value || time == null || !Number.isFinite(time) || time < 0 || (time > 0 && (threshold == null || !Number.isInteger(threshold) || threshold < 1))) result.handler = t('collectorProcessing.incompleteAlarm')
    }
    if (waveInput.value) return result
    if (outlier?.enabled && outlier.provider === 'point-cleaning' && !validPointCleaning(outlier.configuration, numeric.value)) {
      result.outlier = t('collectorSignal.invalid')
    }
    if (converter?.enabled && converter.provider === 'point-mapping') {
      if (writable.value) result.converter = t('pointProcessing.readOnly')
      else if (!validPointMapping(converter.configuration, numeric.value)) {
        result.converter = t(mapping.value === 'enum' ? 'pointProcessing.invalidEnum'
          : mapping.value === 'linear' ? 'pointProcessing.invalidLinear' : 'pointProcessing.invalidBit')
      }
    }
    const processor = managed.value.processor
    if (processor?.enabled && processor.provider === 'edge' &&
      (!supportsEdge.value || !['rising','falling','both'].includes(processor.configuration?.direction))) result.processor = t('pointProcessing.edgeHint')
    if (deadband?.enabled && deadband.provider === 'sample') {
      const { type, every } = deadband.configuration || {}
      if (!['interval','count'].includes(type) || !Number.isSafeInteger(every) || every < 1) result.deadband = t('collectorSignal.invalid')
    }
    if (managed.value.processor?.enabled && managed.value.processor.provider === 'signal') {
      const config=managed.value.processor.configuration || {}
      if (!validSignal(config) || !supportsSignalInput(signalType.value,getInputTypes(config.algorithm))) result.processor=t('collectorSignal.invalid')
    }
    if (deadband?.enabled && deadband.provider === 'change') {
      const config=deadband.configuration || {},threshold=Number(config.threshold ?? 0),silence=Number(config.maxSilenceMillis ?? 0)
      if (!outputNumeric.value || !Number.isFinite(threshold) || threshold<0 || !Number.isSafeInteger(silence) || silence<0 || silence>9223372036854 || config.type === 'spanPercent' && (threshold>100 || config.low == null || config.high == null || !Number.isFinite(Number(config.low)) || !Number.isFinite(Number(config.high)) || Number(config.low)>=Number(config.high))) result.deadband=t('collectorSignal.invalid')
    }
    if (outlier?.enabled && outlier.provider === 'valid-number') {
      const values=outlier.configuration?.invalidValues ?? []
      if (!Array.isArray(values) || values.length>64 || !values.every(validDecimal)) result.outlier=t('collectorSignal.invalidMarkers')
    }
    if (outlier?.enabled && outlier.provider === 'signal' && (!cleaningSignalAlgorithms.includes(outlier.configuration?.algorithm) || !validSignal(outlier.configuration))) result.outlier=t('collectorSignal.invalid')
    if (outlier?.enabled && outlier.provider === 'range') {
      const { min, max } = outlier.configuration || {}
      if (min == null || max == null || !Number.isFinite(Number(min)) || !Number.isFinite(Number(max)) || (outlier.configuration.action ? Number(min) > Number(max) : Number(min) >= Number(max))) result.outlier = t('collectorWorkspace.invalidRange')
    }
    if (converter?.enabled && converter.provider === 'scale') {
      const { factor, scale } = converter.configuration || {}
      if (factor != null && !Number.isFinite(Number(factor))) result.converter = t('collectorWorkspace.invalidFactor')
      else if (scale != null && (!Number.isInteger(Number(scale)) || Number(scale) < 0)) result.converter = t('collectorProcessing.invalidPrecision')
    }
    for (const key of ['outlier','converter','deadband'] as const) {
      if (enabled(key) && !formulas[key].editing.value && (formulas[key].invalid.value || managed.value[key]?.provider === 'expression' && !formulas[key].value.value)) result[key] = t('collectorProcessing.finishFormula')
    }
    if (converter?.enabled && converter.provider === 'expression' && writable.value && !writeFormula.editing.value && (!converter.configuration?.writeExpression || writeFormula.invalid.value)) result.converter=t('collectorProcessing.writeFormulaRequired')
    return result
  })
  const error = computed(() => {
    if (waveError.value) return waveError.value
    const editing = Object.values(formulas).some(formula => formula.editing.value) ||
      (writable.value && writeFormula.editing.value)
    return Object.values(errors.value)[0] || (editing ? t('collectorProcessing.finishFormula') : '')
  })
  return { managed, rules, groups, visibleGroups, enabled, add, remove, numeric, inputType, signalAlgorithm, signalOptions, pushMode, pushModes, storageValues, storageOptions, cleaningAction, cleaningOptions, conversionModes, conversion, simpleConversion, changeConversionMode, formulas, writeFormula,writable,alarm, errors, error,
    waveInput, waveOutputs, waveError,
    validate:async () => { if (error.value) throw new Error(error.value) } }
}
