import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter/types';
import { pageQuery, type Adapter, type Binding, type DeviceProperty, type Entry, type ValueType } from './model';
export interface PointRow extends Entry {
    linked: Entry[];
    target?: Entry;
    source?: Binding;
    hint?: string;
}
export interface PropertyRow extends PointRow {
    field?: DeviceProperty;
}
const validId = (id?: string) => !!id && /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(id);
const suggestedId = (p: Entry) => validId(p.pointKey) ? p.pointKey! : 'pt_' + p.id.replace(/-/g, '_');
export function pointPlanner(api: Pick<Adapter, 'bindings'>, device: string, collector: string, properties: Entry[], gatewayId: string) {
    const model = new Map(properties.map(p => [p.id, p])), names = new Map<string, Entry | undefined>();
    for (const p of properties)
        names.set(p.name, names.has(p.name) ? undefined : p);
    function match(points: Entry[]): PointRow[] {
        const counts = new Map<string, number>();
        const rows = points.map((point): PointRow => {
            const target = model.get(point.pointKey || '') || model.get(suggestedId(point)) || names.get(point.name);
            if (target) {
                counts.set(target.id, (counts.get(target.id) || 0) + 1);
            }
            return { ...point, linked: [], target, hint: !target && names.has(point.name) ? 'ambiguousAttribute' : undefined };
        });
        for (const row of rows)
            if (row.target && counts.get(row.target.id)! > 1) {
                row.hint = 'duplicateAttribute';
            }
        return rows;
    }
    // 本页绑定用于识别已连接的属性，避免将已有连接再次列为待调整或新属性。
    async function page(points: Entry[]) {
        const rows = match(points);
        if (!rows.length) {
            return rows;
        }
        const byPoint = new Map(rows.map(r => [r.id, r]));
        const bindings = await api.bindings(device, { paging: false, includes: ['id', 'metadataId', 'gatewayId', 'collectorId', 'pointId'], terms: [
                { column: 'gatewayId', value: gatewayId }, { column: 'collectorId', value: collector }, { column: 'pointId', termType: 'in', value: [...byPoint.keys()] },
            ] });
        const byProperty = new Map(bindings.map(b => [b.metadataId, b]));
        for (const b of bindings) {
            byPoint.get(b.pointId)?.linked.push(model.get(b.metadataId) || { id: b.metadataId, name: b.metadataId });
        }
        for (const r of rows) {
            if (!r.target) {
                continue;
            }
            r.source = byProperty.get(r.target.id);
        }
        return rows;
    }
    return { match, page };
}
// 自动匹配中，只有缺失属性的点位需要解析编解码器和数据类型。
export function propertyPlanner(api: Pick<Adapter, 'bindings' | 'page' | 'points'>, device: string, collector: string, properties: Entry[], t: (key: string) => string, gatewayId: string) {
    const planner = pointPlanner(api, device, collector, properties, gatewayId);
    let source: Entry | undefined, codecs: Map<string, ValueType> | undefined;
    return async (points: Entry[]): Promise<PropertyRow[]> => {
        const rows: PropertyRow[] = await planner.page(points), missing = rows.filter(r => !r.linked.length && !r.target && !r.hint);
        if (!missing.length) {
            return rows;
        }
        if (!source) {
            const page = await api.page('collector', pageQuery('collector', '', 0, 1, { ids: [collector], pointConfig: true }));
            source = page.data[0];
            if (!source) {
                throw Error(t('GatewayBatch.sourceGone'));
            }
        }
        const codec = (row: Entry) => row.managedConfiguration?.codec || source?.managedConfiguration?.codec;
        const native = missing.filter(r => !codec(r));
        const [details, types] = await Promise.all([
            native.length ? api.points.details(collector, native.map(r => r.id)) : [],
            missing.some(codec) && !codecs ? api.points.codecs() : codecs,
        ]);
        if (types) {
            codecs = types;
        }
        const byId = new Map(details.map(p => [p.id, p.metadata?.dataType]));
        for (const row of missing) {
            const id = suggestedId(row), key = codec(row), type = key ? codecs?.get(key) : byId.get(row.id);
            if (!validId(id)) {
                row.hint = 'invalidId';
            }
            else if (!type?.type || type.type === 'unknown') {
                row.hint = 'unknownType';
            }
            else {
                row.field = { id, name: row.name || row.id, valueType: type, expands: { readOnly: true, type: ['report'] } };
            }
        }
        return rows;
    };
}
export async function* pointPages(api: Pick<Adapter, 'page'>, collector: string, terms: ConditionFilterTerm[], pointConfig = false) {
    for (let page = 0;; page++) {
        const part = await api.page('point', pageQuery('point', collector, page, 200, { terms, pointConfig }));
        yield part;
        if (!part.data.length || (page + 1) * 200 >= part.total) {
            return;
        }
    }
}
