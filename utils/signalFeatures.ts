/** 按配置面板顺序提交，服务端按字段返回窗口结果。 */
export const signalFeatureIds: readonly string[] = [
  'rms', 'peak', 'mean', 'min', 'max', 'peakToPeak', 'acRms', 'crestFactor',
]

export function validSignalOutputs(outputs: readonly string[]) {
  return outputs.length > 0 && outputs.length <= signalFeatureIds.length &&
    new Set(outputs).size === outputs.length && outputs.every(id => signalFeatureIds.includes(id))
}

/** 配置预览和轻量目录尚无输出定义。只有已知的工程量特征可沿用输入单位。 */
export function signalFeatureUnit(id: string, inputUnit?: string) {
  return id !== 'crestFactor' && signalFeatureIds.includes(id) ? inputUnit : undefined
}
