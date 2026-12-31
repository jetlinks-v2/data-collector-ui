<template>
  <j-permission-button v-if="action" type="text" size="small" hasPermission="data-collect:update" class="cw-state-button" :aria-label="action.title" :title="action.title" :pop-confirm="action.confirm" :pop-confirm-before="beforeConfirm"><AIcon :type="action.icon" />{{ label }}</j-permission-button>
  <span v-else class="cw-badge gray">{{ label }}</span>
</template>
<script setup lang="ts">
import type { WorkspaceStateAction } from '../../hook/useObjectState'
const props = defineProps<{ action?: WorkspaceStateAction; label: string; before?: () => void }>()
function beforeConfirm() { props.before?.(); props.action?.before() }
</script>
