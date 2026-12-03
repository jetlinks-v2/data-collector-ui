import { request } from '@jetlinks-web/core';
import { parseJsonResponseWithPrecision } from '@jetlinks-web-core/utils/json';
import type { PointValueData } from '../../utils/pointValue';
import { resultOf, type Entry, type ValueType } from './model';
export const can = (p: Entry | undefined, mode: string) => p?.accessModes?.some(m => (typeof m === 'string' ? m : m.value) === mode);
export interface PointDetail extends Entry {
    configuration?: Record<string, unknown>;
    metadata?: {
        dataType?: ValueType;
    };
}
export function pointAccess(prefix: () => string) {
    const url = (path: string) => prefix() + path;
    const io = { transformResponse: [parseJsonResponseWithPrecision] };
    return {
        async details(collector: string, ids: string[]): Promise<PointDetail[]> {
            return resultOf(await request.post(url('/data-collect/point/convert/_query/no-paging'), { terms: [{ column: 'collectorId', value: collector }, { column: 'id', termType: 'in', value: ids }] }));
        },
        async codecs(): Promise<Map<string, ValueType>> {
            const list: {
                id: string;
                dataType: ValueType;
            }[] = resultOf(await request.get(url('/things/collector/codecs')));
            return new Map(list.map(c => [c.id, c.dataType]));
        },
        async read(collector: string, point: string): Promise<PointValueData | undefined> {
            // 试读接口返回采样数组，不是点位写入接口的 result 包装。请求失败仍交给平台处理。
            const reply = await request.post<PointValueData[]>(url('/data-collect/collector/' + encodeURIComponent(collector) + '/points/_read'), [point], { ...io, headers: { Accept: 'application/json' } });
            const result: PointValueData[] = Array.isArray(reply) ? reply : resultOf(reply);
            return result.find(p => p.pointId === point);
        },
        async write(collector: string, values: {
            pointId: string;
            value: unknown;
            others?: object;
        }[]) {
            return request.post<PointValueData[]>(url('/data-collect/collector/' + encodeURIComponent(collector) + '/points/_write'), values, io);
        },
    };
}
