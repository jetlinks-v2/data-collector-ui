<template>
  <GatewayWorkbench :device="{ id: 'edge-runtime' }" view="overview" standalone />
</template>

<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, watch } from 'vue'
import { useBasicLayoutControllerContext } from '@jetlinks-web-core/layout/hooks/basicLayoutContext'
import GatewayWorkbench from './index.vue'

const { state, narrow } = useBasicLayoutControllerContext()
let collapsedHere = false

// 只临时收起当前工作台的桌面侧栏，保留用户在壳层手动设置的偏好。
function enter() {
  if (narrow.value || state.collapsed) return
  collapsedHere = true
  state.collapsed = true
}

function leave() {
  if (collapsedHere && !narrow.value) state.collapsed = false
  collapsedHere = false
}

watch(() => state.collapsed, collapsed => {
  if (!collapsed) collapsedHere = false
})
onMounted(enter)
onActivated(enter)
onDeactivated(leave)
onBeforeUnmount(leave)
</script>
