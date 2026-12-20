<template>
  <section class="cw-setup">
    <header class="cw-head">
      <div class="cw-row cw-setup-title"><button class="cw-icon-button cw-nav-trigger" :aria-label="$t('collectorWorkspace.navigation')" @click="$emit('navigation')"><WorkspaceIcon name="menu" :size="21" /></button><WorkspaceIcon class="cw-heading-icon" :object="initialCollector" :size="25" /><h1>{{ $t('collectorWorkspace.newCollection') }}</h1><span class="cw-badge gray">{{ $t('collectorWorkspace.unsaved') }}</span></div>
      <a-button type="text" :disabled="saving" @click="$emit('cancel')"><AIcon type="ArrowLeftOutlined" />{{ $t('collectorWorkspace.selectPlugin') }}</a-button>
    </header>
    <section class="cw-connection-editor" :aria-label="$t('collectorWorkspace.channelAndCollector')">
      <div class="cw-setup-columns">
        <div class="cw-setup-connection">
          <div class="cw-between cw-section-heading">
            <h2><AIcon type="ApiOutlined" />{{ $t('collectorWorkspace.connection') }}</h2>
            <small v-if="createdChannelId" class="cw-muted"><AIcon type="CheckCircleOutlined" />{{ $t('collectorWorkspace.channelSaved') }}</small>
            <small v-else class="cw-muted">{{ provider.name || provider.id }}</small>
            <a-button type="text" size="small" :aria-label="$t('collectorWorkspace.channelAndCollector')" :aria-expanded="expanded" @click="expanded = !expanded">
              <AIcon :type="expanded ? 'UpOutlined' : 'DownOutlined'" />
            </a-button>
          </div>
          <div class="cw-setup-name-row">
            <span class="cw-muted">{{ $t('Channel.index.290640-3') }}</span>
            <a-auto-complete
              class="cw-setup-channel-control"
              :value="existingChannelId ? connection?.name : channelName"
              :options="channelOptions"
              :disabled="saving || !!createdChannelId"
              :default-active-first-option="false"
              :show-arrow="!!availableChannels.length && !createdChannelId"
              :list-item-height="48"
              :list-height="288"
              @search="editChannelName"
              @select="value => existingChannelId = String(value)"
            >
              <a-input
                :maxlength="64"
                :aria-label="$t('Channel.index.290640-3')"
                :placeholder="$t('Save.index.290643-3')"
              />
              <template #option="{ label, icon, description }">
                <SelectOption :label="label" :icon="icon" :description="description" />
              </template>
            </a-auto-complete>
          </div>
          <fieldset v-if="!existingChannelId" v-show="expanded" :disabled="saving || !!createdChannelId">
            <ObjectConfiguration ref="channelForm" kind="channel" :value="initialChannel" :channels="channels" :providers="[provider]" form-only />
          </fieldset>
        </div>
        <div class="cw-setup-device">
          <div class="cw-section-heading"><h2><AIcon type="SettingOutlined" />{{ $t('collectorWorkspace.collectorSettings') }}</h2></div>
          <div class="cw-setup-name-row">
            <span class="cw-muted">{{ $t('Save.index.4001415-4') }}</span>
            <a-input
              v-model:value="collectorName"
              :disabled="saving"
              :maxlength="64"
              :aria-label="$t('Save.index.4001415-4')"
              :placeholder="$t('Save.index.4001415-5')"
            />
          </div>
          <div v-show="expanded">
            <ObjectConfiguration ref="collectorForm" kind="collector" :value="initialCollector" :channels="channels" :providers="[provider]" :connection="connection" form-only />
          </div>
        </div>
      </div>
      <a-alert v-if="expanded && error" type="error" :message="error" show-icon />
      <div v-show="expanded" class="cw-between cw-connection-actions">
        <small class="cw-muted">{{ $t('collectorWorkspace.applyFirst') }}</small>
        <j-permission-button type="primary" has-permission="data-collect:add" :loading="saving" @click="apply">
          <AIcon type="CheckOutlined" />{{ $t('collectorWorkspace.applyConfig') }}
        </j-permission-button>
      </div>
    </section>
  </section>
</template>
<script setup lang="ts">
import { computed, toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CollectorObject, ProviderDescriptor } from '../../../../types/workspace'
import { useCollectionSetup } from '../../hook/useCollectionSetup'
import ObjectConfiguration from './ObjectConfiguration.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { SelectOption } from '@jetlinks-web-core/components'
const props = defineProps<{ provider: ProviderDescriptor; channels: CollectorObject[]; channelId?: string }>()
const emit = defineEmits<{ cancel: []; navigation: []; saved: [value: CollectorObject] }>()
const { channelForm, collectorForm, existingChannelId, createdChannelId, availableChannels, connection, dirty, expanded, collectorName, channelName, saving, error, initialChannel, initialCollector, apply } = useCollectionSetup(props.provider, toRef(props, 'channels'), value => emit('saved', value), props.channelId)
const { t } = useI18n()
const channelOptions = computed(() => availableChannels.value.length ? [
  { value: '', label: t('collectorOptions.create'), icon: 'PlusOutlined', description: channelName.value },
  ...availableChannels.value.map(item => ({
    value: item.id, label: item.name, icon: 'ApiOutlined', description: item.description || t('collectorOptions.reuse')
  }))
] : [])

// 只有选中候选项才复用已有通道，输入同名文本仍编辑新通道草稿。
function editChannelName(name: string) {
  existingChannelId.value = ''
  channelName.value = name
}
defineExpose({ dirty, saving })
</script>
