import { h, ref, type InjectionKey, type Ref, type VNode } from 'vue'
import { useI18n } from 'vue-i18n'
import { onlyMessage } from '@jetlinks-web/utils'
import { update as updateChannel } from '../../../api/data-collect/channel'
import { update as updateCollector } from '../../../api/data-collect/collector'
import { listWorkspaceChannels, listWorkspaceCollectors } from '../../../api/data-collect/workspace'
import { stateValue, type CollectorObject } from '../../../types/workspace'
import type { WorkspaceEnablement, WorkspaceObjectKind } from '../../../utils/workspaceObjectStatus'
import type { useWorkspaceData } from './useWorkspaceData'

interface StateTarget {
  kind: WorkspaceObjectKind
  id: string
  name: string
  expected: WorkspaceEnablement
  next: WorkspaceEnablement
  channelId?: string
  modifyTime?: number
}
interface StateOptions {
  busy: Ref<boolean>
  canUpdate: () => boolean
  blocked: () => boolean
  context: () => string
  hasDraft: (kind: WorkspaceObjectKind, id: string) => boolean
}
export interface WorkspaceStateAction {
  label: string
  title: string
  icon: string
  before: () => void
  confirm: { title: string; content: VNode; onConfirm: () => Promise<void>; afterClose: () => void }
}

export const workspaceStateConfirmingKey: InjectionKey<Ref<boolean>> = Symbol('workspaceStateConfirming')
export const workspaceObjectStateKey: InjectionKey<ReturnType<typeof useObjectState>['presentation']> = Symbol('workspaceObjectState')

/** 绑定打开确认时的已保存对象，以一次写入及权威回执更新配置。 */
export function useObjectState(data: ReturnType<typeof useWorkspaceData>, options: StateOptions) {
  const { t } = useI18n()
  const { busy } = options
  const confirming = ref(false)
  const objectType = (kind: WorkspaceObjectKind) => t(`collectorWorkspace.${kind}`)
  const blocked = () => busy.value || options.blocked()

  function presentation(kind: WorkspaceObjectKind, object: CollectorObject) {
    const state = stateValue(object.state)
    const runtime = data.objectRuntimeState(kind, object)
    const configuration = state === 'enabled' || state === 'disabled'
      ? t(`collectorWorkspace.${state}`) : t('collectorObjectState.unknown')
    const parentChannel = kind === 'collector' ? data.parentChannel(object) : undefined
    let hint = ''
    if (runtime === 'channelDisabled') {
      hint = t(options.canUpdate() ? 'collectorObjectState.enableParent' : 'collectorObjectState.contactParent', { name: parentChannel?.name || object.channelId })
    } else if (runtime === 'disabled') {
      hint = t(options.canUpdate() ? 'collectorObjectState.enableSelf' : 'collectorObjectState.contactSelf', { type: objectType(kind) })
    } else if (runtime === 'unassigned') hint = t('collectorObjectState.unassignedHint')
    else if (runtime === 'paused') hint = t('collectorObjectState.runtimePausedHint')
    else if (runtime === 'stopped') hint = t('collectorObjectState.runtimeStoppedHint')
    else if (runtime === 'monitoringPaused') hint = t('collectorObjectState.pausedHint')
    else if (runtime === 'monitoringDisconnected') hint = t('collectorObjectState.disconnectedHint')
    else if (runtime === 'runtimeUnverified') hint = t('collectorObjectState.unverifiedHint')
    return { configuration, state, runtime, parentChannel, hint }
  }

  function success(target: StateTarget) {
    data.applyObjectEnablement(target.kind, target.id, target.next)
    onlyMessage(t('collectorObjectState.saved', {
      type: objectType(target.kind), name: target.name, state: t(`collectorWorkspace.${target.next}`),
    }), 'success')
  }

  function failure(target: StateTarget, reason: string) {
    onlyMessage(t('collectorObjectState.failed', { type: objectType(target.kind), name: target.name, reason }), 'error')
  }

  async function confirm(target: StateTarget, isCurrent: () => boolean) {
    if (busy.value) return
    const saved = data.savedObject(target.kind, target.id)
    if (!isCurrent() || !saved || stateValue(saved.state) !== target.expected || saved.name !== target.name ||
      saved.channelId !== target.channelId || saved.modifyTime !== target.modifyTime) {
      onlyMessage(t('collectorObjectState.targetChanged'), 'warning')
      return
    }
    if (!options.canUpdate() || blocked()) {
      failure(target, t('collectorObjectState.unavailableAction'))
      return
    }

    busy.value = true
    try {
      await writeAndReconcile(target)
    } finally {
      busy.value = false
    }
  }

  async function writeAndReconcile(target: StateTarget) {
    let detail = t('collectorWorkspace.saveFailed')
    try {
      const update = target.kind === 'channel' ? updateChannel : updateCollector
      const response = await update(target.id, {
        state: target.next, runningState: target.next === 'enabled' ? 'running' : 'stopped',
      })
      if (response.success && response.result === true) {
        success(target)
        return
      }
      detail = response.message || detail
      if (response.result === false || (response.status >= 400 && response.status < 500 && response.status !== 408)) {
        failure(target, detail)
        return
      }
    } catch (cause) {
      const error = cause as { status?: number; message?: string; response?: { status?: number; data?: { message?: string } } } | undefined
      detail = error?.response?.data?.message || error?.message || detail
      const status = error?.response?.status ?? error?.status ?? 0
      if (status >= 400 && status < 500 && status !== 408) {
        failure(target, detail)
        return
      }
    }

    try {
      const read = target.kind === 'channel' ? listWorkspaceChannels : listWorkspaceCollectors
      const result = await read({ terms: [{ column: 'id', value: target.id }] })
      const value = result.success ? result.result?.find(item => item.id === target.id) : undefined
      const state = stateValue(value?.state)
      if (state === target.next) { success(target); return }
      if (state === 'enabled' || state === 'disabled') {
        failure(target, detail)
        return
      }
    } catch {
      // An uncertain write is never repeated automatically.
    }
    data.applyObjectEnablement(target.kind, target.id, undefined)
    failure(target, t('collectorObjectState.resultUnknown'))
  }

  function action(kind: WorkspaceObjectKind, id: string, isCurrent?: () => boolean): WorkspaceStateAction | undefined {
    if (!options.canUpdate() || blocked()) return
    const object = data.savedObject(kind, id)
    const state = stateValue(object?.state)
    if (!object || (state !== 'enabled' && state !== 'disabled')) return
    const next = state === 'enabled' ? 'disabled' : 'enabled'
    const target: StateTarget = { kind, id, name: object.name, expected: state, next, channelId: object.channelId, modifyTime: object.modifyTime }
    const context = options.context()
    const type = objectType(kind)
    const label = t(next === 'enabled' ? 'collectorListActions.enable' : 'collectorListActions.disable')
    const impact: string[] = []
    if (kind === 'channel') {
      const count = object.collectorNumber
      const shared = count ?? data.collectors.value.filter(child => child.channelId === id).length
      impact.push(t(count == null ? 'collectorObjectState.visibleCollectors' : 'collectorEditing.sharedCount', { count: shared }))
      impact.push(t(next === 'disabled' ? 'collectorObjectState.channelDisableImpact' : 'collectorObjectState.channelEnableImpact'))
    } else {
      impact.push(t(next === 'disabled' ? 'collectorObjectState.collectorDisableImpact' : 'collectorObjectState.collectorEnableImpact'))
      const parent = data.parentChannel(object)
      if (next === 'enabled' && stateValue(parent?.state) === 'disabled') {
        impact.push(t('collectorObjectState.enableParent', { name: parent?.name }))
      }
    }
    if (options.hasDraft(kind, id)) impact.push(t('collectorObjectState.keepsDraft'))
    return {
      label,
      before: () => { confirming.value = true },
      title: t('collectorObjectState.actionLabel', { action: label, type, name: object.name }),
      icon: next === 'enabled' ? 'PlayCircleOutlined' : 'PauseCircleOutlined',
      confirm: {
        title: t('collectorObjectState.confirm', { action: label, type }),
        content: h('div', { style: { overflowWrap: 'anywhere' } }, [
          h('div', object.name), h('div', object.id), ...impact.map(text => h('div', text)),
        ]),
        onConfirm: () => confirm(target, () => options.context() === context && (isCurrent?.() ?? true)),
        afterClose: () => { confirming.value = false },
      },
    }
  }

  return { busy, confirming, action, presentation }
}
