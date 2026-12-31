<template>
  <nav ref="navigationRoot" class="cw-object-navigation" :aria-label="$t('collectorWorkspace.navigation')">
    <div class="cw-navigation-controls">
    <div class="cw-navigation-controls-content">
    <div ref="headingContent" class="cw-navigation-heading">
      <a-segmented v-model:value="view" block :options="viewOptions"><template #label="{payload}"><span class="cw-row"><AIcon :type="payload.icon" /><AutoFitText :ref="value => rememberLabel(payload.icon,value)" :text="payload.title" /></span></template></a-segmented>
      <PanelCollapseButton v-if="!drawer" :collapsed="false" :aria-controls="controls" :label="$t('collectorWorkspace.collapse')" @toggle="$emit('collapse')" />
    </div>
    <div ref="searchContent" class="cw-navigation-search">
      <WorkspaceSearch :key="view" v-model:value="conditions[view]" :label="searchLabel" />
    </div>
    </div>
    </div>
    <div class="cw-navigation-list">
    <button class="cw-nav-item" :aria-current="!selected && !selectedChannel" @click="$emit('select')">
      <span class="cw-nav-overview-title">
        <WorkspaceIcon name="grid" :size="16" />
        <span>{{ $t('PointWorkspace.allPoints') }}</span>
        <strong v-if="!loading && total != null">{{ total }}</strong>
      </span>
      <span v-if="!loading && total != null" class="cw-nav-overview-counts">
        <span><AIcon type="ApartmentOutlined" />{{ $t('collectorWorkspace.collector') }} <b>{{ collectors.length }}</b></span>
        <span><AIcon type="ApiOutlined" />{{ $t('collectorWorkspace.channel') }} <b>{{ channels.length }}</b></span>
      </span>
    </button>
    <WorkspaceSkeleton v-if="loading" kind="navigation" />
    <template v-else><section v-for="group in groups" :key="group.id" :class="view === 'space' ? 'cw-nav-group' : 'cw-nav-flat'">
      <div v-if="view === 'space'" class="cw-nav-group-heading">
      <div class="cw-nav-group-toggle" :class="{ current: group.id === selectedChannel || group.items.some(item => item.id === selected) }">
        <button class="cw-nav-group-fold" :aria-label="$t(collapsed.has(group.id) ? 'collectorWorkspace.expandNavigation' : 'collectorWorkspace.collapse')" :aria-expanded="!collapsed.has(group.id)" @click="toggle(group.id)"><AIcon type="DownOutlined" :class="{ folded: collapsed.has(group.id) }" /></button><button class="cw-nav-group-name" @click="toggle(group.id)"><span>{{ group.name }}</span><small>{{ group.items.length }}</small></button>
      </div>
      </div>
      <div v-if="!collapsed.has(group.id)" class="cw-nav-children" role="group" :aria-label="group.name">
        <div v-for="item in group.items" :key="item.id" class="cw-nav-child" :class="{selected:item.id === selectedId}" @click="view === 'channel' ? $emit('selectChannel', item) : $emit('select', item)">
          <button class="cw-nav-select" :aria-current="item.id === selectedId">
            <WorkspaceIcon :object="item" :size="16" />
            <span class="cw-nav-name" :title="[item.name, item.id].join(' · ')">{{ item.name }}</span>
            <span class="cw-nav-meta">
              <span class="cw-nav-protocol" :title="providerNames.get(item.provider) || item.provider">
                {{ providerNames.get(item.provider) || item.provider }}
              </span>
              <span v-if="duplicateNames.has(item.name)" class="cw-nav-id" :title="item.id" :aria-label="item.id">#{{ item.id.slice(-6) }}</span>
              <small v-if="itemCount(item) != null" class="cw-nav-point-count"
                     :title="$t(view === 'channel' ? 'collectorWorkspace.collectorCount' : 'collectorWorkspace.pointCount', { count: itemCount(item) })"
                     :aria-label="$t(view === 'channel' ? 'collectorWorkspace.collectorCount' : 'collectorWorkspace.pointCount', { count: itemCount(item) })">
                <AIcon v-if="view === 'channel'" type="ApartmentOutlined" /><WorkspaceIcon v-else name="grid" :size="12" />{{ itemCount(item) }}
              </small>
            </span>
          </button>
          <RuntimeCardMetrics :object="item" :kind="kind" variant="navigation" :state-action="stateActions.get(item.id)"
            :parent-disabled="view !== 'channel' && parentDisabled(item)" />
        </div>
      </div>
    </section></template>
    </div>
  </nav>
</template>
<script setup lang="ts">
import { computed, ref, shallowReactive, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useElementSize } from '@vueuse/core'
import { AutoFitText, PanelCollapseButton } from '@jetlinks-web-core/components'
import { stateValue } from '../../../../types/workspace'
import type { CollectorObject, ProviderDescriptor } from '../../../../types/workspace'
import type { WorkspaceStateAction } from '../../hook/useObjectState'
import type { WorkspaceObjectKind } from '../../../../utils/workspaceObjectStatus'
import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import { workspaceSearch } from '../../../../utils/workspaceList'
import WorkspaceSearch from './WorkspaceSearch.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import RuntimeCardMetrics from './RuntimeCardMetrics.vue'
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'
const props = defineProps<{ stateActionFor?: (kind: WorkspaceObjectKind, id: string, isCurrent?: () => boolean) => WorkspaceStateAction | undefined; providers?: ProviderDescriptor[]; collectors: CollectorObject[]; channels: CollectorObject[]; selected?: string; selectedChannel?: string; total?: number; loading?: boolean; drawer?: boolean; controls?: string; spaces?: Array<{ id: string; name: string; collectorIds: string[] }> }>()
const emit = defineEmits<{ select: [value?: CollectorObject]; selectChannel: [value: CollectorObject]; collapse: [] }>()
const { t } = useI18n(), view = ref<'collector' | 'space' | 'channel'>('collector'), collapsed = ref(new Set<string>())
const searchLabel = computed(() => t(view.value === 'channel' ? 'collectorWorkspace.searchChannels' : 'collectorWorkspace.searchCollectors'))
const conditions = shallowReactive<Record<typeof view.value, ConditionFilterTerm[]>>({ collector: [], channel: [], space: [] })
const match = computed(() => workspaceSearch(conditions[view.value]))
const selectedId = computed(() => view.value === 'channel' ? props.selectedChannel || props.collectors.find(item => item.id === props.selected)?.channelId : props.selected)
const providerNames = computed(() => new Map(props.providers?.map(provider => [provider.id, provider.name])))
const navigationItems = computed(() => view.value === 'channel' ? props.channels : props.collectors)
const kind = computed(() => view.value === 'channel' ? 'channel' : 'collector')
const channelsById = computed(() => new Map(props.channels.map(channel => [channel.id, channel])))
function parentDisabled(item: CollectorObject) {
  const channel = channelsById.value.get(item.channelId || '')
  return stateValue(channel?.state) === 'disabled' || (channel?.runtime?.available && channel.runtime.execution?.role === 'disabled')
}
const duplicateNames = computed(() => {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const item of navigationItems.value) {
    if (seen.has(item.name)) duplicates.add(item.name)
    seen.add(item.name)
  }
  return duplicates
})
const channelCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const collector of props.collectors) if (collector.channelId) counts.set(collector.channelId, (counts.get(collector.channelId) || 0) + 1)
  return counts
})
function itemCount(item: CollectorObject) { return view.value === 'channel' ? channelCounts.value.get(item.id) || 0 : item.pointNumber }
const stateActions = computed(() => {
  const mode = view.value
  const actions = new Map<string, WorkspaceStateAction>()
  for (const group of groups.value) {
    for (const item of group.items) {
      const action = props.stateActionFor?.(kind.value, item.id, () => view.value === mode && groups.value.some(group => group.items.some(value => value.id === item.id)))
      if (action) actions.set(item.id, action)
    }
  }
  return actions
})
const headingContent = ref<HTMLElement>(), searchContent = ref<HTMLElement>()
const navigationRoot = ref<HTMLElement>()
const { width: navigationWidth } = useElementSize(navigationRoot)
const labelRefs = shallowReactive(new Map<string,InstanceType<typeof AutoFitText>>())
function rememberLabel(key:string,value:unknown) {
  if(value)labelRefs.set(key,value as InstanceType<typeof AutoFitText>)
  else labelRefs.delete(key)
}
const preferredWidth = computed(() => {
  if(!navigationWidth.value || !labelRefs.size)return 272
  const extra = Math.max(...[...labelRefs.values()].map(label => label.preferredWidth - (label.element?.clientWidth || 0)))
  return Math.max(272,Math.min(432,Math.ceil(navigationWidth.value + extra * labelRefs.size)))
})
const { height: headingHeight } = useElementSize(headingContent)
const { height: searchHeight } = useElementSize(searchContent)
const controlsHeight = computed(() => headingHeight.value + searchHeight.value + 17)
defineExpose({ controlsHeight, preferredWidth })
const viewOptions = computed(() => [
  {value:'collector',payload:{icon:'ApartmentOutlined',title:t('collectorNavigation.byCollector')}},
  {value:'channel',payload:{icon:'ApiOutlined',title:t('collectorNavigation.byChannel')}},
  ...(props.spaces?.length ? [{value:'space',payload:{icon:'EnvironmentOutlined',title:t('collectorWorkspace.space')}}] : []),
])
const groups = computed(() => {
  const source = navigationItems.value
  const matches = match.value
  const candidates = matches ? source.filter(item => matches(item)) : source
  if (view.value !== 'space') return [{id:'_all',name:t(view.value === 'channel' ? 'collectorWorkspace.channel' : 'collectorWorkspace.allCollectors'),items:candidates}]
  const descriptors = props.spaces || []
  const known = new Set<string>()
  const result = descriptors.map(group => {
    const items = candidates.filter(item => group.collectorIds.includes(item.id))
    items.forEach(item => known.add(item.id)); return { id: group.id, name: group.name, items }
  }).filter(group => group.items.length)
  const unassigned = candidates.filter(item => !known.has(item.id))
  if (unassigned.length) result.push({ id: '_unassigned', name: t('collectorWorkspace.unassigned'), items: unassigned })
  return result
})
function toggle(id: string) { const next = new Set(collapsed.value); if (next.has(id)) next.delete(id); else next.add(id); collapsed.value = next }
watch([selectedId, view], () => {
  const group = groups.value.find(item => item.items.some(child => child.id === selectedId.value))
  if (group && collapsed.value.has(group.id)) toggle(group.id)
})
</script>
