import { computed, ref, type Ref } from 'vue'
import { collectorPayload } from './useObjectConfiguration'
import { cloneDeep, omit } from 'lodash-es'
import { useI18n } from 'vue-i18n'
import { save as saveChannel } from '../../../api/data-collect/channel'
import { save as saveCollector } from '../../../api/data-collect/collector'
import type { CollectorObject, ProviderDescriptor } from '../../../types/workspace'

export interface SetupForm { model: CollectorObject; dirty: boolean; validate(): Promise<unknown> }

/** One apply creates the connection first, then its collector; a retry reuses a saved connection. */
export function useCollectionSetup(provider: ProviderDescriptor, channels: Ref<CollectorObject[]>, saved: (value: CollectorObject) => void, channelId = '') {
  const { t } = useI18n()
  const channelForm = ref<SetupForm>(), collectorForm = ref<SetupForm>()
  const initialChannelId = channels.value.find(item => item.id === channelId && item.provider === provider.id)?.id || ''
  const existingChannelId = ref(initialChannelId), createdChannelId = ref(''), saving = ref(false), error = ref('')
  const availableChannels = computed(() => channels.value.filter(item => item.provider === provider.id))
  const connection = computed(() => existingChannelId.value ? availableChannels.value.find(item => item.id === existingChannelId.value) : channelForm.value?.model)
  const expanded = ref(true)
  const defaultChannelName = `${provider.name || provider.id} ${t('collectorWorkspace.channel')}`
  const initialChannel: CollectorObject = { id: '', name: defaultChannelName, provider: provider.id, configuration: {} }
  const initialCollector: CollectorObject = { ...initialChannel, configuration: {} }
  initialCollector.name = provider.name || provider.id
  const collectorName = computed({ get: () => collectorForm.value?.model.name ?? initialCollector.name, set: value => { if (collectorForm.value) collectorForm.value.model.name = value; else initialCollector.name = value } })
  const channelName = computed({
    get: () => channelForm.value?.model.name ?? initialChannel.name,
    set: value => {
      // 复用已有通道时会卸载新建表单，切回后沿用已输入的名称。
      initialChannel.name = value
      if (channelForm.value) channelForm.value.model.name = value
    }
  })
  const dirty = computed(() => !!createdChannelId.value || existingChannelId.value !== initialChannelId
    || (!existingChannelId.value && channelName.value !== defaultChannelName)
    || !!channelForm.value?.dirty || !!collectorForm.value?.dirty)
  async function apply() {
    if (saving.value || !collectorForm.value) return
    error.value = ''
    try {
      await collectorForm.value.validate()
      if (!collectorForm.value.model.name.trim()) throw new Error(t('collectorWorkspace.nameRequired'))
      if (!existingChannelId.value && !createdChannelId.value) {
        if (!channelName.value.trim()) throw new Error(t('Save.index.290643-3'))
        await channelForm.value?.validate()
      }
      saving.value = true
      let channelId = existingChannelId.value || createdChannelId.value
      if (!channelId) {
        if (!channelForm.value) return
        const response = await saveChannel(omit(cloneDeep(channelForm.value.model), ['id', 'accessModes', 'features', 'interval', 'managedConfiguration']))
        if (!response.success || !response.result?.id) throw new Error(response.message || t('collectorWorkspace.saveFailed'))
        channelId = createdChannelId.value = response.result.id
      }
      const model = cloneDeep(collectorForm.value.model)
      const payload = { ...omit(collectorPayload(model), 'id'), channelId, channelName: connection.value?.name }
      const response = await saveCollector(payload)
      if (!response.success || !response.result?.id) throw new Error(response.message || t('collectorWorkspace.saveFailed'))
      saved({ ...payload, ...response.result })
    } catch (cause) { if (cause instanceof Error) error.value = cause.message }
    finally { saving.value = false }
  }
  return { channelForm, collectorForm, existingChannelId, createdChannelId, availableChannels, connection, dirty, expanded, collectorName, channelName, saving, error, initialChannel, initialCollector, apply }
}
