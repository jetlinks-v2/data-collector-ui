export interface PointValueData {
  parsedData?: unknown
  parseData?: unknown
  dataType?: string
  timestamp?: number
}

/** 只做展示格式化；精确数字字符串不再转换为 Number，结构化值保留 JSON 结构。 */
export const formatPointValue = (value: unknown, emptyText: string): string => {
  if (value === undefined || value === null || value === '') return emptyText
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/** 优先读取当前字段，同时兼容旧版 parseData；零值和 false 均为有效上报。 */
export const formatPointData = (data: PointValueData | undefined, emptyText: string): string => {
  const value = data && ('parsedData' in data ? data.parsedData : data.parseData)
  const text = formatPointValue(value, emptyText)
  return value === undefined || value === null || value === ''
    ? emptyText
    : `${text}${data?.dataType ? `(${data.dataType})` : ''}`
}
