<template>
  <div class="cw-value-display" :class="{ 'cw-long-value': longValue }">
  <template v-if="!point.runtime && !point.latest && !point.id.startsWith('_new:')">
    <a-skeleton-input
      v-for="index in (previewBytes === 'column' ? 2 : 1)"
      :key="index"
      :role="previewBytes === 'column' ? 'cell' : undefined"
      active
      size="small"
      class="cw-metric-skeleton"
      :aria-label="$t('collectorWorkspace.loading')"
    />
  </template>
  <template v-else>
  <a-popover :open="open" :trigger="['hover', 'focus']" :mouse-enter-delay="0.15" :mouse-leave-delay="0.15" :placement="side === 'top' ? 'topLeft' : 'bottomLeft'" transition-name="" :auto-adjust-overflow="false" :arrow="true" :overlay-style="position" :destroy-tooltip-on-hide="true" overlay-class-name="cw-workspace-popover cw-point-value-overlay" @open-change="onVisibility">
    <template #content>
      <section
        v-if="open"
        ref="panel"
        :id="previewBytes ? `cw-packet-${point.id}` : undefined"
        class="cw-value-inspector"
        @click.stop
      >
        <header><strong>{{ point.name }}</strong><a-radio-group v-model:value="mode" size="small" :aria-label="$t('collectorValue.view')"><a-radio-button v-for="option in modes" :key="option.id" :value="option.id"><AIcon :type="option.icon" />{{ $t(`collectorValue.${option.id}`) }}</a-radio-button></a-radio-group></header>
        <template v-if="mode === 'value'">
          <pre v-if="!Array.isArray(value)" class="cw-current-value" :class="{ 'cw-value-empty': value == null }">{{ format(value) }}<small v-if="value != null && unit"> {{ unit }}</small></pre>
          <PointHistoryPreview v-if="history?.open.value && history.preview.value && history.point.value?.id === point.id" :state="history" />
          <PointValueGrid v-if="Array.isArray(value)" :values="value" mode="value" :compact="booleanArray" />
        </template>
        <a-spin v-else-if="loading" />
        <p v-else-if="failed" class="cw-value-note">{{ $t('collectorWorkspace.loadFailed') }}</p>
        <p v-else-if="bytes == null" class="cw-value-note">{{ $t('collectorValue.noRaw') }}</p>
        <PointValueGrid v-else :values="bytes" :mode="mode" />
        <footer v-if="mode === 'value' ? Array.isArray(value) : !loading && !failed && bytes != null">
          <small>
            {{
              mode === 'value'
                ? $t('collectorValue.elements', { count: Array.isArray(value) ? value.length : 1 })
                : $t('collectorValue.rawBytes', { count: byteCount })
            }}
            <template v-if="mode === 'bits'">· b7 → b0</template>
          </small>
        </footer>
        <small
          v-if="mode !== 'value' && sample?.rawByteLength && bytes && sample.rawByteLength > bytes.length"
          class="cw-value-note"
        >
          {{ $t('collectorValue.previewLimit', { count: bytes.length }) }}
        </small>
        <a-button v-if="history && !point.id.startsWith('_new:')" class="cw-value-history-action" type="text" size="small" @click="history.expand(); open = false"><AIcon type="ExpandAltOutlined" />{{ $t('collectorHistory.expand') }}</a-button>
      </section>
    </template>
    <div
      ref="trigger"
      class="cw-value-anchor"
      :class="{ 'is-open': open }"
      @click.stop="previewBytes ? inspect('value') : toggle()"
    >
      <div class="cw-value-content" :role="previewBytes === 'column' ? 'cell' : undefined">
        <!-- Array previews and scalar values share the same hover target. -->
        <PointValueStrip v-if="Array.isArray(value) && value.length" :key="booleanArray ? 'boolean' : 'value'" :value="value" :compact="booleanArray" />
        <button type="button" class="cw-value-trigger" :class="{'is-empty':value == null}" :aria-label="$t('collectorValue.inspect')"  :aria-expanded="open">
          <small v-if="Array.isArray(value)" class="cw-value-count">{{ $t('collectorValue.elements',{count:value.length}) }}</small>
          <span v-else class="cw-reading" :title="value == null ? emptyText : format(value)">{{ value == null ? emptyText : format(value) }}<small v-if="value != null && unit">{{ unit }}</small></span>
          <AIcon type="ExpandAltOutlined" class="cw-value-expand" />
        </button>
      </div>
      <div
        v-if="previewBytes"
        class="cw-sample-bytes"
        :role="previewBytes === 'column' ? 'cell' : undefined"
        @click.stop
      >
        <small v-if="previewBytes === 'inline'" class="cw-sample-label">{{ $t('collectorPointView.raw') }}</small>
        <button
          type="button"
          :id="`cw-bytes-${point.id}`"
          :aria-label="`${point.name} · ${$t('collectorPointView.raw')} · ${byteSummary}`"
          :aria-expanded="bytesExpanded"
          :aria-controls="bytesExpanded ? `cw-packet-${point.id}` : undefined"
          :title="$t('collectorValue.inspect')"
          :class="{ 'cw-sample-missing': !bytes?.length }"
          @click="inspect('bytes')"
        >
          <b>{{ byteSummary }}</b>
          <small v-if="bytes && byteCount > 4">+{{ byteCount - 4 }} B</small>
          <AIcon :type="bytesExpanded ? 'UpOutlined' : 'DownOutlined'" />
        </button>
      </div>
    </div>
  </a-popover>
  </template>
  </div>
</template>
<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PointRow } from '../../../../types/workspace'
import { formatPointValue } from '../../../../utils/pointValue'
import { pointRawBytes } from '../../../../utils/pointValueView'
import PointValueStrip from './PointValueStrip.vue'
import PointValueGrid from './PointValueGrid.vue'
import PointHistoryPreview from './PointHistoryPreview.vue'
import { usePointValueView } from '../../hook/usePointValueView'
import { useHoverPanel } from '../../hook/useHoverPanel'
import { POINT_HISTORY } from '../../hook/context'

const props = defineProps<{ point: PointRow; emptyText: string; unit?: string; previewBytes?: 'inline' | 'column' }>()
const {t}=useI18n()
const history=inject(POINT_HISTORY, undefined)
const open=ref(false),mode=ref('value')
const {trigger,panel,position,side,onVisibility,toggle}=useHoverPanel(open,visible=>{open.value=visible},{width:404,height:360,align:'left'})
const historyTrigger=()=>trigger.value?.querySelector('button') || trigger.value
let activeTrigger: 'bytes' | 'value' | undefined
watch(open, (visible) => {
  if (visible) void history?.show(props.point, historyTrigger(), true)
  else {
    activeTrigger = undefined
    history?.hidePreview(historyTrigger())
  }
})
onBeforeUnmount(()=>history?.hidePreview(historyTrigger()))
const { raw, loading, failed } = usePointValueView(
  () => props.point,
  computed(() => open.value && !props.previewBytes),
  mode
)
const sample = computed(() => (props.previewBytes ? props.point.latest : raw.value))
function inspect(next: 'bytes' | 'value') {
  mode.value = next
  if (!activeTrigger || activeTrigger === next) toggle()
  activeTrigger = open.value ? next : undefined
}
const value=computed(()=>props.point.latest && ('parsedData' in props.point.latest ? props.point.latest.parsedData : props.point.latest.parseData))
const longValue = computed(() => {
  const item = value.value
  return (typeof item === 'string' || typeof item === 'number' || typeof item === 'bigint') && String(item).length > 10
})
const booleanArray=computed(()=>Array.isArray(value.value) && value.value.length > 0 && value.value.every(item=>typeof item === 'boolean'))
const bytes = computed(() => pointRawBytes(sample.value?.hex))
const byteCount = computed(() => sample.value?.rawByteLength ?? bytes.value?.length ?? 0)
const bytesExpanded = computed(() => open.value && mode.value !== 'value')
const byteSummary = computed(() => {
  if (!bytes.value) return t(sample.value ? 'collectorPointView.noBytes' : 'collectorPointView.noSample')
  if (!bytes.value.length) return '0 B'
  return bytes.value
    .slice(0, 4)
    .map((byte) => byte.toString(16).padStart(2, '0').toUpperCase())
    .join(' ')
})
const modes=[{id:'value',icon:'DotChartOutlined'},{id:'bytes',icon:'BlockOutlined'},{id:'bits',icon:'AppstoreOutlined'}]
const format=(item:unknown)=>formatPointValue(item,t('collectorWorkspace.noData'))
</script>
<style scoped lang="less">
.cw-value-anchor { display:inline-flex; align-items:center; gap:6px; min-width:0; width:fit-content; max-width:100%; border-radius:4px; cursor:pointer; }
.cw-value-anchor:is(:hover,:focus-within,.is-open) { background:color-mix(in srgb,var(--primary-color) 6%,var(--bg-color-container)); box-shadow:0 0 0 3px color-mix(in srgb,var(--primary-color) 6%,var(--bg-color-container)); }
.cw-value-display { display:flex; align-items:center; gap:6px; min-width:0; flex:1; }
.cw-value-content { display:contents; }
.cw-sample-bytes {
  order: -1;
  flex: none;
  padding-inline-end: 8px;
  border-inline-end: 1px solid var(--cw-line);
}
.cw-sample-label {
  display: block;
  color: var(--cw-sub);
  font-size: 11px;
  line-height: 14px;
}
.cw-sample-bytes button {
  display: flex;
  align-items: center;
  gap: 4px;
  border: 0;
  padding: 0;
  background: none;
  color: inherit;
  cursor: pointer;
  font: 12px/18px Consolas, monospace;
}
.cw-sample-bytes .cw-sample-missing {
  color: var(--cw-sub);
}
.cw-value-count { font-size:11px; color:var(--text-color-secondary); white-space:nowrap; }
.cw-value-trigger { padding:0; border:0; background:none; display:inline-flex; align-items:center; gap:5px; min-width:0; max-width:100%; min-height:28px; text-align:left; color:inherit; cursor:pointer; }
.cw-value-trigger.is-empty .cw-reading { font-size:12px; font-weight:400; color:var(--text-color-secondary); }
.cw-value-anchor:is(:hover,:focus-within,.is-open) :is(.cw-reading,.cw-value-count,.cw-value-expand) { color:var(--primary-color); }
.cw-value-trigger .cw-reading { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cw-long-value .cw-value-anchor { width:100%; flex-wrap:wrap; gap:0 8px; }
.cw-long-value .cw-sample-bytes { display:flex; align-items:center; gap:6px; padding:0; border:0; }
.cw-long-value .cw-value-trigger { flex:none; max-width:100%; }
.cw-long-value .cw-value-trigger .cw-reading { font-size:16px; }
@container (max-width:300px) {
  .cw-long-value .cw-value-trigger .cw-reading { font-size:14px; }
}
.cw-long-value .cw-value-trigger .cw-reading small { flex:none; }
.cw-value-expand { opacity:.6; color:var(--text-color-secondary); font-size:11px; flex:none; }
.cw-value-anchor:is(:hover,:focus-within,.is-open) .cw-value-expand { opacity:1; }
.cw-value-inspector { width:404px; max-width:calc(100vw - 24px); max-height:var(--cw-panel-height); box-sizing:border-box; overflow:auto; overscroll-behavior:contain; padding:10px; color:var(--text-color); }
.cw-value-inspector>header,.cw-value-inspector>footer { display:flex; justify-content:space-between; align-items:center; gap:8px; }
.cw-value-inspector>header { margin-bottom:8px; }.cw-value-inspector>header>strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; font-weight:500; }
.cw-value-inspector .anticon { margin-right:3px; }
.cw-value-inspector pre { max-height:240px; overflow:auto; overflow-wrap:anywhere; white-space:pre-wrap; margin:0; font-size:14px; }
.cw-value-inspector .cw-value-empty { color:var(--text-color-secondary); font-family:inherit; font-size:12px; font-weight:400; line-height:20px; }
.cw-value-inspector footer>small,.cw-value-note { color:var(--text-color-secondary); font-size:11px; }
.cw-value-inspector footer { margin-top:10px; }.cw-value-note { display:block; margin:6px 0 0; }
.cw-current-value>small { color:var(--text-color-secondary); font-size:11px; }
.cw-value-history-action { display:flex; margin:6px 0 0 auto; height:24px; padding:0 4px; color:var(--text-color-secondary); font-size:11px; }
</style>
