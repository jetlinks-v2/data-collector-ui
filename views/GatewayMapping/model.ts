import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter'
import { downloadFileByUrl } from '@jetlinks-web/utils'

export interface Entry { id: string; name: string; productId?: string; collectorId?: string; provider?: string; pointKey?: string }
export interface Binding { metadataId: string; collectorId: string; pointId: string; codec?: string }
export type Kind = 'device' | 'collector' | 'point'
export interface Draft { line?: number; deviceId: string; propertyId: string; collectorId: string; pointId?: string; pointName?: string; pointKey?: string; productId?: string; expectedPointId?: string; expectedCollectorId?: string }
export interface Verdict { status: 'new'|'replace'|'unchanged'|'conflict'|'invalid'|'applied'|'pending'; reason?: string; pointId?: string; pointName?: string; oldCollectorId?: string; oldPointId?: string }
export interface Adapter {
  page(kind: Kind, query: Record<string, unknown>): Promise<{data: Entry[]; total: number}>
  model(device: string): Promise<Entry[]>
  bindings(device: string, query: object): Promise<Binding[]>
  batch(rows: Draft[], apply: boolean): Promise<Verdict[]>
  unbind(device: string, propertyId: string): Promise<unknown>
}
export function pageQuery(kind: Kind, parent: string, index: number, size: number,
  options: {terms?: ConditionFilterTerm[]; ids?: string[]; productId?: string} = {}) {
  const terms: ConditionFilterTerm[] = []
  if (kind === 'device') {
    terms.push({column: 'parentId', value: parent}, {column: 'deviceType', value: 'childrenDevice'},
      {column: 'productId$product-info', value: [{column: 'accessProvider', value: 'collector-gateway'}]})
    if (options.productId) terms.push({column: 'productId', value: options.productId})
  }
  if (kind === 'point') terms.push({column: 'collectorId', value: parent})
  if (options.ids) terms.push({column: 'id', termType: 'in', value: options.ids})
  // 用户的 OR 条件只能在当前网关/采集器范围内组合。
  if (options.terms?.length) terms.push({terms: options.terms})
  const includes = kind === 'device' ? ['id','name','productId'] : kind === 'point' ? ['id','name','pointKey'] : ['id','name']
  return {pageSize: size, pageIndex: index, terms, includes, sorts: [{name: 'id', order: 'asc'}]}
}

export async function sheet(name: string, columns: string[], rows: string[][]) {
  const {default: ExcelJS} = await import('exceljs')
  const book = new ExcelJS.Workbook(), ws = book.addWorksheet(name)
  ws.columns = columns.map(header => ({header,width:26})); ws.addRows(rows); ws.views=[{state:'frozen',ySplit:1}]
  const file = new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(file)
  downloadFileByUrl(url, name, 'xlsx')
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export const sheetFields = ['collectorId','pointId','pointKey','pointName','deviceId','propertyId'] as const

export function resultOf(response: {success?:boolean;result?:any;message?:string}) {
  if (!response.success) throw Error(response.message || 'Request failed')
  return response.result
}
