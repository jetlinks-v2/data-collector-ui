import { stateValue, type CollectorObject } from '../types/workspace'

export type WorkspaceObjectKind = 'channel' | 'collector'
export type WorkspaceEnablement = 'enabled' | 'disabled'

interface ObservationState {
  parentDisabled: boolean
  paused: boolean
  disconnected: boolean
  waiting: boolean
}

/** 通道和采集器的运行说明。保存状态、父级配置和当前快照分别取值。 */
export function workspaceObjectRuntime(object: CollectorObject, observation?: ObservationState, indexedState?: string): string {
  if (observation?.parentDisabled) return 'channelDisabled'
  const configured = stateValue(object.state)
  if (configured === 'disabled') return 'disabled'
  if (observation?.paused) return 'monitoringPaused'
  if (observation?.disconnected) return 'monitoringDisconnected'
  if (indexedState && !observation?.waiting) return indexedState
  const runtime = object.runtime
  if (runtime?.available === false) return 'unavailable'
  if (!runtime || observation?.waiting) return 'pending'

  const role = runtime.execution?.role
  if (role && ['unassigned', 'standby', 'candidate', 'preparing'].includes(role)) return role
  if (runtime.protectionState) return runtime.protectionState
  if (runtime.currentFailure) return 'collectionError'
  if (role === 'disabled' || runtime.state === 'disabled' || runtime.runtimeState === 'disabled') return 'runtimeUnverified'
  if (role === 'takingOver') return role
  if (runtime.state === 'paused' || runtime.state === 'stopped') return runtime.state
  if (runtime.runtimeState && runtime.runtimeState !== 'running') return runtime.runtimeState
  if (runtime.lastFailure && !runtime.failureSettled) return 'currentFailure' in runtime ? 'recovered' : 'recentError'
  return runtime.runtimeState || 'pending'
}

export function workspaceObjectRuntimeKey(state: string) {
  if (state === 'disabled' || state === 'channelDisabled' || state === 'unavailable') return `collectorWorkspace.${state}`
  if (['paused', 'stopped', 'unassigned', 'monitoringPaused', 'monitoringDisconnected', 'runtimeUnverified'].includes(state)) {
    return `collectorObjectState.${state}`
  }
  return `collectorRuntime.states.${state}`
}
