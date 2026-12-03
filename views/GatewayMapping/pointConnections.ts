import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter/types';
import { pageQuery, type Adapter, type Binding, type DeviceProperty, type Entry, type ValueType, type Verdict } from './model';
export interface PointRow extends Entry {
    linked: Entry[];
    target?: Entry;
    source?: Binding;
    hint?: string;
}
export interface PropertyRow extends PointRow {
    field?: DeviceProperty;
}
export interface Connection {
    pointId: string;
    propertyId: string;
}
export type BindingApi = Pick<Adapter, 'page' | 'bindings' | 'batch'>;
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
    // 只查本页点位要展示的绑定，不为候选属性另查来源。跨页提交只用 match。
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
            const source = byProperty.get(r.target.id);
            if (source?.pointId === r.id) {
                r.target = undefined;
                r.hint = undefined;
            }
            else {
                r.source = source;
            }
        }
        return rows;
    }
    return { match, page };
}
// 只有新建属性的预览才需要解析编解码器和点位类型。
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
// 跨页只保留每个目标的写入参数；多个点位匹配同一属性时，不替用户选一个。
export function collectSuggestions(targets: Map<string, Connection | null>, rows: PointRow[]) {
    for (const r of rows) {
        if (!r.target) {
            continue;
        }
        const id = r.target.id;
        targets.set(id, !targets.has(id) && !r.hint ? { pointId: r.id, propertyId: id } : null);
    }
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
export async function applyConnections(api: Pick<Adapter, 'batch'>, device: string, collector: string, choices: Connection[], active: () => boolean, t: (key: string) => string, onBatch: (results: Verdict[], processed: number) => void) {
    for (let i = 0; active() && i < choices.length; i += 200) {
        const part = choices.slice(i, i + 200);
        const results = await api.batch(part.map(({ pointId, propertyId }) => ({ deviceId: device, collectorId: collector, pointId, propertyId })), true);
        onBatch(results, i + results.length);
        if (results.length !== part.length) {
            throw Error(t('GatewayBatch.incomplete'));
        }
    }
}
