import { isSignalType, stateValue, type PointRow } from '../types/workspace'
import { executingRuntimes, metricValue } from './runtimeMonitoring'
import { pointRootMetrics } from './workspaceList'

export function isSignalPoint(point?: PointRow) {
  const input = point?.metadata?.dataType
  return input ? isSignalType(input) : point?.inputType === 'signal'
}

const signalMetrics = [...pointRootMetrics, ...[
  'sampleRateHz', 'codec', 'samplesPerChannel', 'unit', 'valueDomain', 'scale', 'offset', 'timeSource',
  'windowTimestamp', 'windowHasResult', 'receivedCount', 'sampleCount', 'quality', 'processingStatus', 'windowTimeSource',
  'missingWindowCount'
].map(key => 'signal.' + key)]

export function pointObservationMetrics(selected?: PointRow) {
  return isSignalPoint(selected) ? signalMetrics : pointRootMetrics
}

/** 最近到达、结窗与输出可能不同步。只读选中实例，不能混用节点汇总的最长间隔。 */
export function signalObservation(point: PointRow, paused = false) {
  if (paused) return { status: 'paused' } as const
  if (['disabled', 'paused', 'stopped'].includes(stateValue(point.state))) return { status: 'disabled' } as const
  const runtime = point.runtime
  if (!runtime || !executingRuntimes([runtime]).length || ['disabled', 'stopped', 'paused'].includes(runtime.state || '')) {
    return { status: 'unavailable' } as const
  }
  const metrics = runtime.metrics
  const signal = metrics?.observations?.signal
  const field = (key: string) => {
    const item = signal?.values[key]
    return item?.available && item.value != null ? String(item.value) : undefined
  }
  const rate = metricValue(signal, 'sampleRateHz')
  const samples = metricValue(signal, 'samplesPerChannel')
  const windowEnd = metricValue(signal, 'windowTimestamp')
  const hasResult = field('windowHasResult')
  const quality = field('quality')
  const processing = field('processingStatus')
  const receivedAge = metricValue(metrics, 'receivedAgeNanos')
  const outputAge = metricValue(metrics, 'outputAgeNanos')
  return {
    status: 'observing' as const,
    receivedAge, outputAge, failure: runtime.currentFailure,
    waitingFirst: signal?.values.sampleRateHz?.available && rate == null && receivedAge == null,
    block: rate && samples != null ? {
      rate, samples, durationMs: samples * 1000 / rate,
      codec: field('codec'), unit: field('unit'), timeSource: field('timeSource'),
      domain: field('valueDomain'), scale: field('scale'), offset: field('offset')
    } : undefined,
    windowEnd, quality, processing, windowTimeSource: field('windowTimeSource'),
    missingWindowCount: metricValue(signal, 'missingWindowCount'),
    // 设备可能换段回拨。优先用当前窗自己的结算状态，旧节点才以页面收到的结果时间估计。
    missingResult: windowEnd != null && (hasResult == null
      ? point.latest?.timestamp == null || Number(point.latest.timestamp) < windowEnd
      : hasResult === 'false'),
    received: metricValue(signal, 'receivedCount'), expected: metricValue(signal, 'sampleCount'),
    waitingWindow: signal?.values.windowTimestamp?.available && windowEnd == null && rate != null,
    waitingOutput: metrics?.values.outputAgeNanos?.available && outputAge == null
  }
}
