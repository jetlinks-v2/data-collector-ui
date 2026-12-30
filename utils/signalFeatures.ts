/** 面板按此顺序列出可选项，结果沿用保存顺序。 */
export const signalFeatureIds: readonly string[] = [
  'rms', 'peak', 'mean', 'min', 'max', 'peakToPeak', 'acRms', 'crestFactor',
]

/** 信号结果可能来自无序映射。旧记录中已不再声明的字段仍可查看。 */
export function orderedSignalFields<T extends { id: string }>(fields: readonly T[], declared?: readonly { id: string }[]) {
  const order = [...(declared?.map(field => field.id) ?? []), ...signalFeatureIds]
  const rank = (id: string) => {
    const index = order.indexOf(id)
    return index < 0 ? order.length : index
  }
  return [...fields].sort((a, b) => rank(a.id) - rank(b.id))
}

/** 只缩短数值展示。数值字符串和明细仍按原值展示。 */
export function formatSignalNumber(value: number): string {
  return Number(value.toPrecision(5)).toString()
}

export function validSignalOutputs(outputs: readonly string[]) {
  return outputs.length > 0 && outputs.length <= signalFeatureIds.length &&
    new Set(outputs).size === outputs.length && outputs.every(id => signalFeatureIds.includes(id))
}

/** 配置预览和轻量目录尚无输出定义。只有已知的工程量特征可沿用输入单位。 */
export function signalFeatureUnit(id: string, inputUnit?: string) {
  return !isSignalRatio(id) && signalFeatureIds.includes(id) ? inputUnit : undefined
}

export function isSignalRatio(id: string) {
  return id === 'crestFactor'
}
