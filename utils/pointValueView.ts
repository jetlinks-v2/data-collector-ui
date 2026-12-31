import type { PointDataType } from '../types/workspace'

/** 目录与信号输入给出单位文本，数值属性还可能返回完整单位定义。 */
export function pointUnit(unit?: PointDataType['unit']) {
  return typeof unit === 'string' ? unit : unit?.symbol || unit?.id || unit?.value || unit?.name
}

/** Raw bytes must come from the server; parsed values cannot reconstruct a device payload. */
export function pointRawBytes(hex:unknown):number[]|undefined{
  if(typeof hex !== 'string' || hex.length % 2 || !/^[0-9a-f]*$/i.test(hex))return undefined
  return Array.from({length:hex.length/2},(_,index)=>parseInt(hex.slice(index*2,index*2+2),16))
}

/** Binary notation uses b7…b0 inside each byte; array element order is unrelated. */
export function byteBits(value:number){return Array.from({length:8},(_,index)=>({bit:7-index,on:Boolean(value & (1 << (7-index)))}))}

/** 仅将扁平对象拆成可读的字段，复合结构仍展示完整 JSON。 */
export function pointValueFields(value: unknown, type?: PointDataType, fallbackUnit?: (id: string) => string | undefined) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return
  const entries = Object.entries(value)
  if (!entries.length || entries.some(([, item]) => item != null && typeof item === 'object')) return
  const properties = new Map(type?.properties?.map(field => [field.id, field]))
  return entries.map(([id, item]) => {
    const property = properties.get(id)
    const unit = property ? pointUnit(property.valueType?.unit) : fallbackUnit?.(id)
    return { id, name: property?.name || id, unit, value: item as unknown }
  })
}
