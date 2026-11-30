<template>
  <span v-if="badge" class="cw-access-badge" :class="{'cw-writable':writable}" :title="$t('collectorWorkspace.access')"><AIcon :type="readable&&writable?'SwapOutlined':writable?'ArrowUpOutlined':readable?'ArrowDownOutlined':subscribed?'ThunderboltOutlined':'MinusOutlined'" />{{ label }}</span>
  <div v-else class="cw-point-commands" @click.stop>
    <PointReadFeedback v-if="trial?.scope==='point' && trial.ids.includes(point.id)" compact :state="trial" @stop="$emit('stop')" />
    <j-permission-button v-if="readable" type="link" size="small" hasPermission="data-collect:view" :aria-label="`${$t('collectorWorkspace.read')} ${point.name}`" :title="reason || $t('collectorWorkspace.savedOnly')" :disabled="!!reason || trial?.running" @click="$emit('read')"><AIcon type="ArrowDownOutlined"/>{{ $t('collectorWorkspace.read') }}</j-permission-button>
    <j-permission-button v-if="writable" class="cw-write-button" type="link" size="small" hasPermission="data-collect:update" :aria-label="`${$t('collectorPointView.write')} ${point.name}`" :disabled="!!reason || writing" :loading="writing" :title="reason || $t('WritePoint.index.769007-0')" @click="$emit('write')"><AIcon v-if="!writing" type="ArrowUpOutlined"/>{{ $t('collectorPointView.write') }}</j-permission-button>
  </div>
</template>
<script setup lang="ts">
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import {accessValues,stateValue,type PointRow} from '../../../../types/workspace'
import type {PointTrialState} from '../../hook/usePointTrial'
import PointReadFeedback from './PointReadFeedback.vue'
const props=defineProps<{point:PointRow;badge?:boolean;parentEnabled?:boolean;busy?:boolean;selecting?:boolean;writing?:boolean;trial?:PointTrialState}>()
defineEmits<{read:[];write:[];stop:[]}>()
const {t}=useI18n()
const modes=computed(()=>accessValues(props.point)),readable=computed(()=>modes.value.includes('read')),writable=computed(()=>modes.value.includes('write')),subscribed=computed(()=>modes.value.includes('subscribe'))
const label=computed(()=>{
  const key=readable.value ? writable.value?'readWrite':'readOnly' : writable.value?'writeOnly':subscribed.value?'subscribe':'none'
  return (props.point.accessModes==null?t('collectorWorkspace.unknown'):t(`collectorPointView.${key}`))+(subscribed.value && key!=='subscribe'?' · '+t('collectorPointView.subscribe'):'')
})
const reason=computed(()=>props.selecting ? t('collectorPointView.exitSelection') : props.point.id.startsWith('_new:') || props.busy ? t('collectorList.applyDraft') : !props.parentEnabled || stateValue(props.point.state)!=='enabled' ? t('collectorWorkspace.disabled') : '')
</script>
