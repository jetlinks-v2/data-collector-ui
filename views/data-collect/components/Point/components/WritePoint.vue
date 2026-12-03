<template>
  <a-modal :title="title || $t('WritePoint.index.769007-0')" :open="true" width="500px" :keyboard="!loading" :mask-closable="!loading" @cancel="handleCancel">
    <p class="write-point-hint">{{ title ? $t('GatewayBatch.writeHint') : $t('collectorWrite.hint') }}</p>
    <a-form
        class="form"
        layout="vertical"
        :model="formData"
        name="basic"
        autocomplete="off"
        :disabled="loading"
        ref="formRef"
    >
      <a-form-item
          :label="data.name"
          name="value"
          :rules="[
                    {
                        required: true,
                        message: $t('WritePoint.index.769007-1', [data.name]),
                    },
                ]"
          v-if="
                    data.provider === 'MODBUS_TCP' &&
                    data?.configuration.function === 'Coils'
                "
      >
        <a-textarea
            :placeholder="$t('WritePoint.index.769007-2')"
            v-model:value="formData.value"
            :maxlength="200"
            :rows="3"
            showCount
        />
      </a-form-item>
      <a-form-item
          :label="data.name"
          name="value"
          :rules="[
                    {
                        required: true,
                        message: $t('WritePoint.index.769007-1', [data.name]),
                    },
                    {
                        validator: validatorOpc_UA,
                        trigger: 'change',
                    },
                ]"
          v-else-if="data.provider === 'OPC_UA'"
      >
        <template v-for="(i, index) in formData.value">
          <div style="margin-top: 10px">
            <!-- Int64 以字符串提交，避免超出 JavaScript 安全整数范围后丢失精度。 -->
            <a-input-number
                v-if="
                                [
                                    'double',
                                    'float',
                                    'llong',
                                    'long',
                                    'integer',
                                    'short',
                                ].includes(valueType)
                            "
                style="width: 100%"
                :placeholder="$t('WritePoint.index.769007-2')"
                v-model:value="formData.value[index]"
                :string-mode="valueType === 'llong'"
            />
            <a-select
                v-else-if="['boolean'].includes(valueType)"
                style="width: 100%"
                v-model:value="formData.value[index]"
                :options="[
                                {
                                    label: $t('WritePoint.index.769007-3'),
                                    value: true,
                                },
                                {
                                    label: $t('WritePoint.index.769007-4'),
                                    value: false,
                                },
                            ]"
                :placeholder="$t('WritePoint.index.769007-5')"
                allowClear
                show-search
                :filter-option="filterOption"
            />
            <a-date-picker
                v-else-if="['datetime'].includes(valueType)"
                style="width: 100%"
                format="YYYY-MM-DD HH:mm:ss"
                show-time
                :placeholder="$t('WritePoint.index.769007-5')"
                @change="(value: Dayjs, dateString: string)=>onChange(value,dateString,index)"
            />

            <a-input
                v-else
                :placeholder="$t('WritePoint.index.769007-2')"
                v-model:value="formData.value[index]"
            />
          </div>
        </template>
        <div style="margin-top: 10px">
          <a-button @click="formData.value.push('')">+</a-button>
          <a-button
              v-if="formData.value.length !== 1"
              @click="
                            formData.value.splice(formData.value.length - 1, 1)
                        "
          >-
          </a-button
          >
        </div>
      </a-form-item>
      <a-form-item
          :label="data.name"
          name="value"
          :rules="[
                    {
                        required: true,
                        message: $t('WritePoint.index.769007-1', [data.name]),
                    },
                ]"
          v-else-if="data.provider === 'snap7'"
      >
        <a-input-number
            v-if="s7Type.includes(data.configuration?.type)"
            style="width: 100%"
            :placeholder="$t('WritePoint.index.769007-2')"
            v-model:value="formData.value"
            :min="-999999999999999"
            :max="999999999999999"
        />
        <a-select
            v-else-if="['Bool'].includes(data.configuration?.type)"
            style="width: 100%"
            v-model:value="formData.value"
            :options="[
                        {
                            label: $t('WritePoint.index.769007-3'),
                            value: true,
                        },
                        {
                            label: $t('WritePoint.index.769007-4'),
                            value: false,
                        },
                    ]"
            :placeholder="$t('WritePoint.index.769007-5')"
            allowClear
            show-search
            :filter-option="filterOption"
        />
        <a-input
            v-else
            :placeholder="$t('WritePoint.index.769007-2')"
            v-model:value="formData.value"
        />
      </a-form-item>
      <a-form-item
          :label="data.name"
          name="value"
          :rules="
                    ['hex'].includes(valueType)
                        ? [
                              {
                                  required: true,
                                  message: $t('WritePoint.index.769007-1', [data.name]),
                              },
                              {
                                  validator: validateHex,
                                  trigger: 'blur',
                              },
                          ]
                        : [
                              {
                                  required: true,
                                  message: $t('WritePoint.index.769007-1', [data.name]),
                              },
                          ]
                "
          v-else
      >
        <a-input-number
            v-if="valueTypeArray.includes(valueType)"
            style="width: 100%"
            :placeholder="$t('WritePoint.index.769007-2')"
            v-model:value="formData.value"
            :min="-999999999999999"
            :max="999999999999999"
        />
        <a-select
            v-else-if="['boolean', 'bool'].includes(valueType)"
            style="width: 100%"
            v-model:value="formData.value"
            :options="[
                        {
                            label: $t('WritePoint.index.769007-3'),
                            value: true,
                        },
                        {
                            label: $t('WritePoint.index.769007-4'),
                            value: false,
                        },
                    ]"
            :placeholder="$t('WritePoint.index.769007-5')"
            allowClear
            show-search
            :filter-option="filterOption"
        />
        <a-date-picker
            v-else-if="['datetime'].includes(valueType)"
            style="width: 100%"
            format="YYYY-MM-DD HH:mm:ss"
            show-time
            :placeholder="$t('WritePoint.index.769007-5')"
            @change="onChange"
        />

        <a-input
            v-else
            :placeholder="$t('WritePoint.index.769007-2')"
            v-model:value="formData.value"
        />
      </a-form-item>
      <a-form-item
          v-if="data?.provider === 'BACNetIp'"
          :rules="[
                    {
                        required: true,
                        message: $t('WritePoint.index.769007-6'),
                    },
                ]"
          :name="['others', 'priority']"
      >
        <template #label>
          <div>
            <span>{{ $t('WritePoint.index.769007-7') }}</span>
            <a-tooltip>
              <template #title
              >{{ $t('WritePoint.index.769007-8') }}
                <br/>
                {{ $t('WritePoint.index.769007-9') }}<br/>
                {{ $t('WritePoint.index.769007-10') }}<br/>
                {{ $t('WritePoint.index.769007-11') }}
              </template
              >
              <AIcon
                  type="QuestionCircleOutlined"
                  style="margin-left: 10px"
              ></AIcon>
            </a-tooltip>
          </div>
        </template>
        <a-select v-model:value="formData.others.priority">
          <a-select-option
              v-for="(i, index) in priority"
              :value="index + 1"
          >
            {{ index + 1 }}
          </a-select-option>
        </a-select>
      </a-form-item>
    </a-form>
    <a-alert v-if="writeError" type="error" show-icon :message="writeError" />
    <template #footer>
      <a-button key="back" :disabled="loading" @click="handleCancel">{{ $t('WritePoint.index.769007-12') }}</a-button>
      <j-permission-button
          key="submit"
          type="primary"
          :loading="loading"
          :hasPermission="permission"
          @click="handleOk"
          style="margin-left: 8px"
      >
        {{ $t(title ? 'GatewayBatch.writeSubmit' : 'WritePoint.index.769007-13') }}
      </j-permission-button>
    </template>
  </a-modal>
</template>
<script lang="ts" setup>
import type { PropType } from 'vue';
import type {FormInstance} from 'ant-design-vue';
import type {Dayjs} from 'dayjs';
import {writePoint} from '@data-collector-ui/api/data-collect/collector';
import {useI18n} from 'vue-i18n';
import {onlyMessage} from '@jetlinks-web/utils';

const {t: $t} = useI18n();

const props = defineProps({
  title: String,
  permission: { type: [String,Array] as PropType<string|string[]>, default:'data-collect:update' },
  send: { type: Function as PropType<typeof writePoint>, default: writePoint },
  data: {
    type: Object,
    default: () => {
    },
  },
});

// 当前点位的编解码器保存在 managedConfiguration；兼容旧字段，避免 ASCII 被回退成数字输入。
const valueType: string = (
    props.data?.provider === 'OPC_UA'
        ? props?.data?.configuration?.type || 'String'
        : props.data?.managedConfiguration?.codec || props.data?.configuration?.codec?.provider || 'int8'
).toLocaleLowerCase();

// 64 位整数沿用文本输入，避免转换为 JavaScript number 后丢失精度。
const valueTypeArray = [
  'int8',
  'int16',
  'int32',
  'unsigned_int16',
  'unsigned_int32',
  'ieee754_float',
  'ieee754_double',
  'ieee754_float32',
  'ieee754_float64',
  'bcd_8',
  'bcd_16',
  'bcd_32',
  'bcd_48',
  'unpacked_bcd_16',
  'unpacked_bcd_32',
  'q1_15',
  'q1_31',
  'q8_8',
  'q7_9',
  'q15_1',
  'q31_1',
  'fix_scaled_10',
  'number',
];

const s7Type = [
  'Byte',
  'Word',
  'DWord',
  'USInt',
  'SInt',
  'Int',
  'UDInt',
  'DInt',
  'Real',
  'LReal',
];

const emit = defineEmits(['save', 'close']);
const loading = ref(false);
const writeError = ref('');
const formRef = ref<FormInstance>();
const priority = new Array(16);
const formData = ref({
  value: props.data.provider === 'OPC_UA' ? [''] : '',
  others: {
    priority: 1,
  },
});

const validateHex = async (rule: any, value: any) => {
  return /^0[xX][0-9A-Fa-f]+$|^[0-9A-Fa-f]+$/.test(value)
      ? Promise.resolve()
      : Promise.reject($t('WritePoint.index.769007-14'));
};

const validatorOpc_UA = async (rule: any, value: any) => {
  return value.length &&
  value.every((i) => {
    return i !== undefined && i !== null && i !== '' || i === 0;
  })
      ? Promise.resolve()
      : Promise.reject($t('WritePoint.index.769007-15', [props.data.name]));
};

const collectorId = props.data.collectorId;
const pointId: string = props.data.id;

const onChange = (value: Dayjs, dateString: string, index?: number) => {
  if (props.data.provider === 'OPC_UA') {
    formData.value.value[index] = dateString;
  } else {
    formData.value.value = dateString;
  }
};

const handleOk = async () => {
  if (loading.value) return;
  writeError.value = '';
  loading.value = true;
  try {
    const data = await formRef.value?.validate();
    if (!data) return;
    const value = props.data.provider === 'OPC_UA' && data.value.length === 1 ? data.value[0] : data.value;
    const response = await props.send(collectorId, [{ ...data, value, pointId }]);
    if (!response.success) throw new Error(response.message || $t('collectorWrite.failed'));
    onlyMessage($t('collectorWrite.completed'));
    emit('save');
  } catch (error) {
    // 表单校验由字段原位提示；请求失败时保留输入，不触发完成与关闭。
    if (!error || typeof error !== 'object' || !('errorFields' in error)) {
      writeError.value = error instanceof Error ? error.message : $t('collectorWrite.failed');
    }
  } finally {
    loading.value = false;
  }
};

const handleCancel = () => {
  if (!loading.value) emit('close');
};

const filterOption = (input: string, option: any) => {
  return option.label.toLowerCase().indexOf(input.toLowerCase()) >= 0;
};

const convertHexToDecimal = (value: any) => {
  // 去除可能存在的前缀（如0x）
  let hexString = value.replace(/^0x/i, '');
  // 将16进制字符串转换为10进制数值
  return parseInt(hexString, 16);
};
</script>

<style lang="less" scoped>
.write-point-hint { color: var(--text-color-secondary); font-size: 12px; margin: 0 0 12px; }
</style>
