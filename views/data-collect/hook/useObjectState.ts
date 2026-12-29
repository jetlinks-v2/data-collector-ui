import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { update as updateChannel } from '../../../api/data-collect/channel'
import { update as updateCollector } from '../../../api/data-collect/collector'
import { stateValue } from '../../../types/workspace'
import type { useWorkspaceData } from './useWorkspaceData'

/** Changes persisted enablement without replacing runtime observations or open drafts. */
export function useObjectState(data: ReturnType<typeof useWorkspaceData>) {
  const { t } = useI18n()
  const busy = ref(false), error = ref('')
  const object = computed(() => data.collector.value || data.channel.value)
  const state = computed(() => stateValue(object.value?.state))
  const available = computed(() => ['enabled', 'disabled'].includes(state.value))
  const label = computed(() => t(state.value === 'enabled' ? 'Channel.index.290640-7' : 'Channel.index.290640-12'))
  watch(() => object.value?.id, () => { error.value = '' })
  async function setState(kind: 'collector' | 'channel', id: string, next: 'enabled' | 'disabled') {
    if (busy.value) return
    const items = kind === 'collector' ? data.collectors : data.channels
    busy.value = true
    error.value = ''
    try {
      const response = await (kind === 'collector' ? updateCollector : updateChannel)(id, {
        state: next, runningState: next === 'enabled' ? 'running' : 'stopped',
      })
      if (!response.success) throw new Error(response.message || t('collectorWorkspace.saveFailed'))
      const current = items.value.find(item => item.id === id)
      if (current) data.applyObject(kind, { ...current, state: next })
    } finally {
      busy.value = false
    }
  }

  async function toggle() {
    if (!object.value || !available.value) return
    const target = object.value
    try {
      await setState(data.collector.value ? 'collector' : 'channel', target.id, state.value === 'enabled' ? 'disabled' : 'enabled')
    } catch (cause) {
      if (object.value?.id === target.id) error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }
  return { busy, error, available, state, label, toggle, setState }
}
