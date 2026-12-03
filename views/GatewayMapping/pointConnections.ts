import { pageQuery, type Adapter, type DeviceProperty, type Entry, type ValueType, type Verdict } from './model'

export interface PointRow extends Entry {
  linked: Entry[]
  target?: Entry
  addition?: DeviceProperty
  verdict?: Verdict
  hint?: string
}
export interface Connection { pointId:string; propertyId:string; addition?:DeviceProperty; expectedCollectorId?:string; expectedPointId?:string }
const validId = (id?:string) => !!id && /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(id)
const suggestedId = (p:Entry) => validId(p.pointKey) ? p.pointKey! : 'pt_'+p.id.replace(/-/g,'_')

// 只读建议与实际连接分开。读取一页和跨页批量操作使用同一套匹配规则。
export function pointPlanner(api:Adapter, device:string, collector:string, properties:Entry[], canCreate:boolean, t:(key:string)=>string) {
  const model = new Map(properties.map(p=>[p.id,p])), names = new Map<string,Entry|undefined>()
  for (const p of properties) names.set(p.name,names.has(p.name) ? undefined : p)
  let source:Entry|undefined, codecs:Map<string,ValueType>|undefined
  async function suggestAdditions(rows:PointRow[]) {
    if (!rows.length) return
    if (!canCreate) {
      for (const row of rows) row.hint = api.createWhenInactiveOnly ? 'existingOnlyEdge' : 'existingOnly'
      return
    }
    if (!source) {
      const page = await api.page('collector',pageQuery('collector','',0,1,{ids:[collector],pointConfig:true}))
      source = page.data[0]
      if (!source) throw Error(t('GatewayBatch.sourceGone'))
    }
    const codec = (row:Entry) => row.managedConfiguration?.codec || source?.managedConfiguration?.codec
    const native = rows.filter(r=>!codec(r))
    const [details, types] = await Promise.all([
      native.length ? api.points.details(collector,native.map(r=>r.id)) : [],
      rows.some(codec) && !codecs ? api.points.codecs() : codecs,
    ])
    codecs = types
    const byId = new Map(details.map(p=>[p.id,p.metadata?.dataType]))
    for (const row of rows) {
      const id = suggestedId(row), key = codec(row), type = key ? codecs?.get(key) : byId.get(row.id)
      if (!validId(id)) row.hint = 'invalidId'
      else if (!type?.type || type.type === 'unknown') row.hint = 'unknownType'
      else row.target = row.addition = {id,name:row.name || row.id,valueType:type,expands:{readOnly:true,type:['report']}}
    }
  }
  return async (points:Entry[]):Promise<PointRow[]> => {
    if (!points.length) return []
    const bindings = await api.bindings(device,{paging:false,terms:[{column:'collectorId',value:collector},{column:'pointId',termType:'in',value:points.map(p=>p.id)}]})
    const links = new Map<string,Entry[]>()
    for (const b of bindings) {
      const fields = links.get(b.pointId) || []
      fields.push(model.get(b.metadataId) || {id:b.metadataId,name:b.metadataId}); links.set(b.pointId,fields)
    }
    const rows:PointRow[] = points.map(point=>{
      const linked = links.get(point.id) || []
      const target = linked.length ? undefined : model.get(point.pointKey || '') || model.get(suggestedId(point)) || names.get(point.name)
      return {...point,linked,target,hint:!linked.length && !target && names.has(point.name) ? 'ambiguousAttribute' : undefined}
    })
    await suggestAdditions(rows.filter(r=>!r.linked.length && !r.target && !r.hint))
    const counts = new Map<string,number>()
    for (const r of rows) if (r.target) counts.set(r.target.id,(counts.get(r.target.id) || 0)+1)
    for (const r of rows) if (r.target && counts.get(r.target.id)! > 1) r.hint = 'duplicateAttribute'
    const existing = rows.filter(r=>r.target && !r.addition && !r.hint)
    for (let i=0; i<existing.length; i+=200) {
      const part = existing.slice(i,i+200)
      const result = await api.batch(part.map(r=>({deviceId:device,collectorId:collector,pointId:r.id,propertyId:r.target!.id})),false)
      if (result.length !== part.length) throw Error(t('GatewayBatch.incomplete'))
      part.forEach((r,index)=>{
        r.verdict=result[index]
        if (r.verdict.status==='unchanged') { r.linked=[r.target!]; r.target=undefined }
        else if (r.verdict.status==='invalid') r.hint='reason.'+(r.verdict.reason || 'changed')
      })
    }
    return rows
  }
}

// 跨页只保留每个目标的写入参数，不保留点位表；同一目标出现两次时两项都不自动连接。
export function collectSuggestions(targets:Map<string,Connection|null>, rows:PointRow[]) {
  for (const r of rows) {
    if (!r.target) continue
    const id = r.target.id
    targets.set(id,!targets.has(id) && !r.hint && (r.addition || r.verdict?.status==='new')
      ? {pointId:r.id,propertyId:id,addition:r.addition} : null)
  }
}
