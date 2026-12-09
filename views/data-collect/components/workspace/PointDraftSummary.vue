<template>
  <div class="cw-pending-point">
    <a-button type="text" size="small" class="cw-point-select" :aria-expanded="expanded" :aria-current="expanded || undefined" @click.stop="$emit('edit')"><AIcon type="FormOutlined" /><strong>{{ point.name || $t('collectorWorkspace.newPoint') }}</strong><AIcon :type="expanded ? 'UpOutlined' : 'DownOutlined'" /></a-button>
    <small class="cw-draft-pending">{{ $t('collectorWorkspace.unsaved') }}</small>
    <a-button size="small" type="text" @click.stop="$emit('cancel')">{{ $t('collectorPointDraft.cancel') }}</a-button>
  </div>
</template>
<script setup lang="ts">
import type { PointRow } from '../../../../types/workspace'
defineProps<{ point: PointRow; expanded: boolean }>()
defineEmits<{ edit: []; cancel: [] }>()
</script>
