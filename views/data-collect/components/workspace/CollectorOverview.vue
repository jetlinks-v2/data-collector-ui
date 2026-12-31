<template>
  <div class="cw-fleet">
    <article v-for="item in collectors" :key="item.id" class="cw-collector-card">
      <ObjectIdentity :object="item">
        <template #icon><button v-if="canUpdate" type="button" class="cw-icon-button" :aria-label="$t('collectorWorkspace.collectorSettings')" @click.stop="edit(item, $event)"><WorkspaceIcon :object="item" :size="24" /></button><WorkspaceIcon v-else :object="item" :size="24" /></template>
        <template #name><button v-if="canUpdate" class="cw-collector-name" type="button" @click.stop="edit(item, $event)"><strong :title="item.name">{{ item.name }}</strong></button><strong v-else :title="item.name">{{ item.name }}</strong></template>
        <template #status><ObjectStateButton :action="stateActionFor('collector', item.id, () => collectors.some(value => value.id === item.id))" :label="stateFor('collector', item).configuration" /></template>
        <j-permission-button type="text" size="small" hasPermission="data-collect:update" :aria-label="$t('collectorWorkspace.collectorSettings')" :title="$t('collectorWorkspace.collectorSettings')" @click.stop="edit(item, $event)"><AIcon type="SettingOutlined" /></j-permission-button>
      </ObjectIdentity>
      <div class="cw-collector-summary">
        <small :title="providerName(item.provider)">{{ providerName(item.provider) }}</small>
        <span class="cw-card-channel" :title="channelLabel(item)"><AIcon type="ApiOutlined" />{{ channelLabel(item) }}</span>
        <RuntimeCardMetrics :object="item" kind="collector" variant="status" :show-configuration="false" />
      </div>
      <RuntimeCardMetrics :object="item" kind="collector" variant="summary" />
      <footer>
        <span class="cw-collector-point-count">
          <WorkspaceIcon name="grid" :size="12" aria-hidden="true" />
          <span>{{ item.pointNumber == null ? '—' : $t('collectorWorkspace.pointCount', { count: item.pointNumber }) }}</span>
        </span>
        <button type="button" class="cw-collector-points" @click="$emit('select', item)">
          <span>{{ $t('collectorWorkspace.viewPoints') }}</span><AIcon type="RightOutlined" aria-hidden="true" />
        </button>
      </footer>
    </article>
  </div>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { CollectorObject, ProviderDescriptor } from '../../../../types/workspace'
import ObjectIdentity from './ObjectIdentity.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import ObjectStateButton from './ObjectStateButton.vue'
import type { useObjectState } from '../../hook/useObjectState'
import RuntimeCardMetrics from './RuntimeCardMetrics.vue'
const props = defineProps<{ collectors: CollectorObject[]; providers: ProviderDescriptor[]; stateActionFor: ReturnType<typeof useObjectState>['action']; stateFor: ReturnType<typeof useObjectState>['presentation']; canUpdate: boolean }>()
const emit = defineEmits<{ select: [value: CollectorObject]; edit: [value: CollectorObject, anchor: HTMLElement, trigger: HTMLElement] }>()
const { t } = useI18n()
function channelLabel(item: CollectorObject) {
  if (!item.channelId) return t('collectorWorkspace.unassigned')
  return props.stateFor('collector', item).parentChannel?.name || item.channelName ||
    t('collectorObjectState.channelNameMissing', { id: item.channelId })
}
const providerName = (id: string) => props.providers.find(item => item.id === id)?.name || id
function edit(item:CollectorObject,event:MouseEvent) { const trigger=event.currentTarget as HTMLElement,anchor=trigger.closest<HTMLElement>('article'); if(anchor)emit('edit',item,anchor,trigger) }
</script>
