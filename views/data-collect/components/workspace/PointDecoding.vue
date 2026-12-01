<template>
  <div class="cw-decoding-fields">
    <a-form-item :label="$t('collectorWorkspace.dataType')" :name="['managedConfiguration','codec']" :rules="[{required:true}]">
      <ConfigSelect v-model:value="model.managedConfiguration!.codec" :options="codecs.map(codec => ({value:codec.id,label:codec.name || codec.id}))" :loading="loading" kind="codec" show-search />
      <a-button v-if="failed" type="link" size="small" @click="retry">{{ $t('collectorWorkspace.loadFailed') }}</a-button>
    </a-form-item>
    <a-form-item :label="$t('collectorWorkspace.byteOrder')" :name="['managedConfiguration','byteLayout']">
      <ConfigSelect v-model:value="model.managedConfiguration!.byteLayout" :options="layouts.options.value.map(option => byteOrderOption(option.id, t, option.name))" :loading="layouts.loading.value" :placeholder="$t('collectorBatchDefault')" allow-clear />
      <a-button v-if="layouts.failed.value" type="link" size="small" @click="layouts.retry">{{ $t('collectorWorkspace.loadFailed') }}</a-button>
    </a-form-item>
  </div>
</template>
<script setup lang="ts">
import type { CollectorObject, PointCapabilities } from '../../../../types/workspace'
import { useI18n } from 'vue-i18n'
import { inject, toRef } from 'vue'
import { useByteLayouts } from '../../hook/useByteLayouts'
import { usePointCodecs } from '../../hook/usePointCodecs'
import ConfigSelect from '../../../../components/ConfigSelect.vue'
import { byteOrderOption } from '../../../../utils/configOptions'
const { t } = useI18n()
const props = defineProps<{ model: CollectorObject; capabilities: PointCapabilities }>()
const { codecs, loading, failed, retry } = usePointCodecs(toRef(props, 'capabilities'))
const inherited = inject<CollectorObject['managedConfiguration']>('point-collector-configuration', undefined)
const layouts = useByteLayouts(() => props.model.managedConfiguration?.codec || inherited?.codec)
</script>
