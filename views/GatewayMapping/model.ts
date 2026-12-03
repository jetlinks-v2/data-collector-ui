import type { PointValueData } from '../../utils/pointValue';
import type { ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter/types';
import { downloadFileByUrl } from '@jetlinks-web/utils';
export interface ValueType {
    type: string;
    [key: string]: unknown;
}
export interface DeviceProperty {
    id: string;
    name: string;
    valueType: ValueType;
    expands: {
        readOnly: boolean;
        type: string[];
    };
}
export interface Entry {
    productId?: string;
    accessModes?: (string | {
        value: string;
    })[];
    managedConfiguration?: {
        codec?: string;
    };
    valueType?: ValueType;
    state?: string | {
        value: string;
        text?: string;
    };
    id: string;
    name: string;
    collectorId?: string;
    channelId?: string;
    provider?: string;
    pointKey?: string;
}
export interface Binding {
    gatewayId?: string;
    metadataId: string;
    collectorId: string;
    pointId: string;
}
export interface SourceScope {
    collector?: Entry;
    channel?: Entry;
}
export type Kind = 'device' | 'channel' | 'collector' | 'point';
export interface Draft {
    line?: number;
    deviceId: string;
    propertyId: string;
    collectorId: string;
    pointId?: string;
    pointName?: string;
    pointKey?: string;
}
export interface Choice extends Draft {
    propertyName?: string;
    deviceName?: string;
    collectorName?: string;
}
export interface Verdict {
    status: 'new' | 'invalid' | 'applied';
    reason?: string;
    pointId?: string;
    pointName?: string;
}
export interface MappingWrite {
    active(): boolean;
    modelChanged: boolean;
}
export type RunMappingWrite = (device: string, operation: (job: MappingWrite) => Promise<void>) => Promise<void>;
export interface Adapter {
    page(kind: Kind, query: Record<string, unknown>): Promise<{
        data: Entry[];
        total: number;
    }>;
    valueSource: 'reported' | 'collected';
    observeValues(device: Entry, bindings: Binding[], next: (property: string, sample: PointValueData) => void, error: (cause: unknown) => void): {
        unsubscribe(): void;
    };
    writePermission: string | string[];
    points: ReturnType<typeof import('./pointAccess').pointAccess>;
    createWhenInactiveOnly?: boolean;
    addProperties?: (device: string, fields: DeviceProperty[]) => Promise<void>;
    model(device: string): Promise<Entry[]>;
    bindings(device: string, query: object): Promise<Binding[]>;
    batch(rows: Draft[], apply: boolean): Promise<Verdict[]>;
    unbind(device: string, propertyId: string): Promise<unknown>;
}
// 只追加新属性；保留独立模型的事件、功能、标签，以及其他设备级定义。
export function extendDeviceModel(raw: string | undefined, effective: Entry[], fields: DeviceProperty[], conflict: string) {
    const own = JSON.parse(raw || '{}');
    const seen = new Set([...effective, ...(own.properties || [])].map(p => p.id));
    for (const field of fields) {
        if (seen.has(field.id)) {
            throw Error(conflict);
        }
        seen.add(field.id);
    }
    return { ...own, properties: [...(own.properties || []), ...fields] };
}
// 同名来源在选择和查看连接时都带 ID；仅处理当前查询返回的目录项。
export function catalogLabels(entries: Entry[]) {
    const names = new Map<string, number>(), tails = new Map<string, number>();
    for (const { id, name } of entries) {
        names.set(name, (names.get(name) || 0) + 1);
        const tail = id.slice(-6);
        tails.set(tail, (tails.get(tail) || 0) + 1);
    }
    return new Map(entries.map(({ id, name }) => {
        const tail = id.slice(-6), hint = id.length > 10 && tails.get(tail) === 1 ? '…' + tail : id;
        return [id, name && names.get(name)! > 1 ? `${name} · ${hint}` : name || id];
    }));
}
export function searchTerms(keyword: string, fields: string[]): ConditionFilterTerm[] {
    return keyword.trim() ? fields.map((column, index) => ({ column, termType: 'like', value: `%${keyword.trim()}%`, type: index ? 'or' : 'and' })) : [];
}
export function pageQuery(kind: Kind, parent: string, index: number, size: number, options: {
    channelId?: string;
    pointConfig?: boolean;
    terms?: ConditionFilterTerm[];
    ids?: string[];
} = {}) {
    const terms: ConditionFilterTerm[] = [];
    if (kind === 'device') {
        terms.push({ column: 'parentId', value: parent }, { column: 'deviceType', value: 'childrenDevice' }, { column: 'productId$product-info', value: [{ column: 'accessProvider', value: 'collector-gateway' }] });
    }
    if (kind === 'point' && parent) {
        terms.push({ column: 'collectorId', value: parent });
    }
    if (options.channelId) {
        terms.push({ column: 'channelId', value: options.channelId });
    }
    if (options.ids) {
        terms.push({ column: 'id', termType: 'in', value: options.ids });
    }
    // 用户的 OR 条件只能在当前网关/采集器范围内组合。
    if (options.terms?.length) {
        terms.push({ terms: options.terms });
    }
    const includes = kind === 'device' ? ['id', 'name', 'state', 'productId'] : kind === 'point' ? ['id', 'name', 'pointKey', 'collectorId', 'channelId'] : kind === 'collector' ? ['id', 'name', 'channelId'] : ['id', 'name'];
    if (options.pointConfig && kind !== 'device') {
        includes.push('managedConfiguration', ...(kind === 'point' ? ['accessModes'] : []));
    }
    return { pageSize: size, pageIndex: index, terms, includes, sorts: [{ name: 'id', order: 'asc' }] };
}
// 目录只补本页用到的名称；点位与采集器查询仍在适配器选定的网关内。
export async function directoryEntries(api: Adapter, kind: 'channel' | 'collector', values: (string | undefined)[]): Promise<Entry[]> {
    const ids = [...new Set(values.filter((v): v is string => !!v))];
    return ids.length ? (await api.page(kind, pageQuery(kind, '', 0, ids.length, { ids }))).data : [];
}
export async function sheet(name: string, columns: string[], rows: string[][]) {
    const { default: ExcelJS } = await import('exceljs');
    const book = new ExcelJS.Workbook(), ws = book.addWorksheet(name);
    ws.columns = columns.map(header => ({ header, width: 26 }));
    ws.addRows(rows);
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    const file = new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(file);
    downloadFileByUrl(url, name, 'xlsx');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export const sheetFields = ['collectorId', 'pointId', 'pointKey', 'pointName', 'deviceId', 'propertyId'] as const;
export function resultOf(response: {
    success?: boolean;
    result?: any;
    message?: string;
}) {
    if (!response.success) {
        throw Error(response.message || 'Request failed');
    }
    return response.result;
}
export function errorText(cause: unknown, networkMessage: string) {
    if (cause instanceof Error) {
        const err = cause as Error & {
            code?: string;
            response?: {
                data?: {
                    message?: string;
                };
            };
        };
        return ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(err.code || '') ? networkMessage : err.response?.data?.message || err.message;
    }
    return String(cause);
}
export interface TableQuery {
    pageIndex: number;
    pageSize: number;
}
// ProTable 的列插槽会展开记录；保留原始行引用，导入预览和逐点调整才能编辑同一行。
export function tablePage<T extends {
    id?: string;
    key?: number;
}>(rows: T[], total: number, { pageIndex, pageSize }: TableQuery) {
    return { success: true, result: { data: rows.map(row => ({ key: row.id ?? row.key, row })), total, pageIndex, pageSize } };
}
export function bindingsFor(api: Pick<Adapter, 'bindings'>, device: string, ids: string[]): Promise<Binding[]> {
    return api.bindings(device, { paging: false, terms: [{ column: 'metadataId', termType: 'in', value: ids }] });
}
export async function disconnectSelected(api: Pick<Adapter, 'unbind'>, device: string, chosen: Binding[], isOpen: () => boolean, handled: (row: Binding) => void) {
    for (const row of chosen) {
        if (!isOpen()) {
            return;
        }
        await api.unbind(device, row.metadataId);
        handled(row);
    }
}
