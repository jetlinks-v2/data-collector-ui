import {request, ndJson} from '@jetlinks-web/core'
import { getBaseApi } from '@jetlinks-web-core/utils';
import { parseJsonResponseWithPrecision } from '@jetlinks-web-core/utils/json';
import type { PointValueData } from '@data-collector-ui/utils/pointValue';
import type { AxiosResponseRewrite } from '@jetlinks-web/types';
import type { ByteLayoutInfo } from '../../utils/byteLayouts';

import type { ExpressionFunction } from '@jetlinks-web-core/components/Expression';
import type { ProcessorDocumentation } from '../../types/processorDocumentation';

export const getProcessorDocumentations = (provider:string,signal:AbortSignal) =>
    request.get<Record<string,ProcessorDocumentation>>(
        '/data-collect/point/processor/' + encodeURIComponent(provider) + '/documentation',
        undefined, {signal,hiddenError:true},
    );

export async function getCollectorExpressionFunctions():Promise<ExpressionFunction[]> {
    const response = await request.get('/data-collect/point/expression/functions', undefined, { hiddenError:true });
    if (!response.success) throw new Error(response.message || 'Expression functions unavailable');
    return response.result || [];
}

// 在默认 JSON.parse 之前处理点位数值，避免后续展示读取到已经舍入的 Number。
const pointValueResponse = { transformResponse: [parseJsonResponseWithPrecision] };

// 不分页接口仍要求请求体显式关闭分页，覆盖调用方的默认分页参数。
export const queryCollector = (data: any) =>
    request.post(`/data-collect/collector/_query/no-paging?paging=false`, {
        ...data,
        paging: false,
    });

// 详情查询同样在请求体关闭分页，供采集器树和分离列表读取全部数据。
export const queryCollectorTree = (data: any) =>
    request.post(`/data-collect/collector/_detail/no-paging?paging=false`, {
        ...data,
        paging: false,
    });

export const queryCollectorDevice = (data: any) =>
    request.post(`/data-collect/collector/_query`, data)

export const queryChannelNoPaging = (data?: any) =>
    request.post(`/data-collect/channel/_query/no-paging`, {
        paging: false,
        sorts: [{name: 'createTime', order: 'desc'}],
        ...(data || {}),
    });

export const save = (data: any) => request.post(`/data-collect/collector`, data);

export const update = (id: string, data: any) =>
    request.put(`/data-collect/collector/${id}`, data);

export const detail = (id: string) =>
    request.get(`/data-collect/collector/${id}`);

export const remove = (id: string) =>
    request.remove(`/data-collect/collector/${id}`);

export const queryPoint = (data: any) =>
    request.post(`/data-collect/point/convert/_query`, data);

export const pointDetail = (id: string) =>
    request.get(`/data-collect/point/${id}`);

export const queryPointCount = (data: any, signal?: AbortSignal) =>
    request.post(`/data-collect/point/_count`, data, { signal });

export const queryPointStatistics = (data: any) =>
    request.post(`/data-collect/point/count/statistics`, data);

export const _validateField = (id: string, data?: any) =>
    request.get(`/data-collect/point/${id}/_validate`, data);

export const queryCodecProvider = () => request.get(`/things/collector/codecs`);
export const queryByteLayouts = (): Promise<AxiosResponseRewrite<ByteLayoutInfo[]>> => request.get(`/things/collector/byte-layouts`);

export const updatePoint = (id: string, data: any) =>
    request.put(`/data-collect/point/${id}`, data);

export const savePointBatch = (data: any) =>
    request.patch(`/data-collect/point`, data);

export const savePoint = (data: any) =>
    request.post(`/data-collect/point`, data);

export const batchDeletePoint = (data: any) =>
    request.post(`/data-collect/point/batch/_delete`, data);

export const removePoint = (id: string) =>
    request.remove(`/data-collect/point/${id}`);

export const readPoint = (collectorId: string, data: string[]): Promise<AxiosResponseRewrite<PointValueData[]>> =>
    request.post(`/data-collect/collector/${collectorId}/points/_read`, data, pointValueResponse);

export interface PointWriteRequest { pointId: string; value: unknown; others?: Record<string, unknown> }
export const writePoint = (collectorId: string, data: PointWriteRequest[]): Promise<AxiosResponseRewrite<PointValueData[]>> =>
    request.post(`/data-collect/collector/${collectorId}/points/_write`, data, pointValueResponse);

export const queryPointNoPaging = (data: any) =>
    request.post(`/data-collect/point/_query/no-paging`, data);


// export const scanOpcUAList = (data: any) =>
//     request.get(
//         `/data-collect/opc/channel/${data.id}/nodes?nodeId=${data?.nodeId || ''
//         }`,
//     );

export const scanOpcUAList = (id: string, command: string, data: any) => request.post(`/data-collect/channel:${id}/command/${command}`, data);


export const queryTypeList = () => request.get(`/data-collect/opc/data-types`);

export const getProviders = () => request.get('/data-collect/channel/gateway/codec/providers')

export const getStates = () => request.get('/dictionary/running-state/items')

export const getSnapTypes = () => request.get('/s7/client/s7codecs/list')

export const getArea = () => request.get('/s7/client/s7area/list')

export const exportTemplate = (provider: string, format: string) => request.get(`/data-collect/point/${provider}/template.${format}`, {}, {responseType: 'blob'})

/**
 * BACNet协议扫描对象
 * @param channelId 通道id
 * @param instanceNumber 设备实例号
 */
export const getBacnetObjectList = (channelId: string, instanceNumber: string) => request.get(`/collect/BACNetIp/${channelId}/${instanceNumber}/objects`);

/**
 * 查询未使用的属性id
 * @param data 采集器Id
 */
export const getBacnetPropertyIdNotUse = (data: any) => request.post(`/data-collect/BACNetIp/command/QueryUnusedPropertyIds`, data)

// /**
//  * 查询所有属性id
//  */
// export const getBacnetAllPropertyId = () => request.get('/collect/BACNetIp/property/ids')

/**查询bacnet值类型*/
export const getBacnetValueType = () => request.post(`/data-collect/BACNetIp/command/QueryValueTypes`)

/**
 * 导出点位数据
 */
export const exportPoint = (collectorId: string, provider: string) => request.get(`/data-collect/point/${collectorId}/${provider}/export.xlsx`, {}, {responseType: 'blob'})
export const importPoint = (collectorId: string, provider: string, data: any) => request.post(`/data-collect/point/${collectorId}/${provider}/import`, data, {headers: { 'Content-Type': 'multipart/form-data' } })

//获取iec104
export const queryIEC104 = () => request.get("/collect/iec104/types");

export const getFunction = () => request.get('/dictionary/streaming-agg-type/items')

export const getOperator = () => request.get('/property-calculate-rule/description')
export const getCollectorError = () => request.get('/data-collect/collector/error/types')

/**
 * 查询点位历史数据
 */
export const queryPointHistory = (collectorId: string, data: any, signal?: AbortSignal) => request.post(`/data-collect/collector/${collectorId}/data/_query`, data, { ...pointValueResponse, signal });

/**
 * 点位历史数据聚合
 */
export const queryPointAggregation = (collectorId: string, data: any, signal?: AbortSignal) => request.post(`/data-collect/collector/${collectorId}/data/_aggregation`, data, { ...pointValueResponse, signal });
export const queryAlarmLogList = (pointId: string, data: any) => request.post(`/alarm/history/collector/${pointId}/_query`, data)
export const queryPointMetadata = (provider:any, data: any) => request.post(`/data-collect/point/${provider}/_metadata`, data)
export const commandRequest = {
  pointConfigMetadata: (type: string) => request.post(`/data-collect/${type}/command/GetPointConfigMetadata`)
}

export const getSupportAccessModes = (provider) => request.post(`/data-collect/${provider}/command/GetSupportAccessModes`)


/**
 * 采集器导入模板下载
 */
export const collectorDownloadImportTemplate = (provider: string, format: string) => request.get(`/data-collect/collector/${provider}/template.${format}`, {}, {responseType: 'blob'})

/**
 * 采集器导入
 */
export const collectorImport = (channelId: string, provider: string) => `${getBaseApi()}/data-collect/collector/${channelId}/${provider}/import`

/**
 * 点位导入
 */
export const pointImport = (collectorId: string, provider: string) => `${getBaseApi()}/data-collect/point/${collectorId}/${provider}/import`

/**
 * 根据条件批量启用点位
 */
export const enablePoints = (data: any) => request.post(`/data-collect/point/batch/param/_enable`, data);

/**
 * 根据条件批量禁用点位
 */
export const disablePoints = (data: any) => request.post(`/data-collect/point/batch/param/_disable`, data);

/**
 * 根据条件批量删除点位
 */
export const deletePoints = (data: any) => request.remove(`/data-collect/point/batch/param/_delete`, {}, {data});

/**
 * 根据条件批量修改点位
 */
export const updatePoints = (data: any) => request.post(`/data-collect/point/batch/param/_update`, data);

/**
 * 获取点位数据类型
 */
export const getPointDataType = (id: string, signal?: AbortSignal) => request.get(`/things/collector/codecs/${id}/_detail`, undefined, { signal });

/**
 * 查询设备列表
 */
export const queryDeviceList = (data: any) => request.post(`/device-instance/_query/no-paging`, data);

/**
 * 查询设备详情
 */
export const queryDeviceDetail = (id: string) => request.get(`/device-instance/${id}/detail`);

/**
 * 查询设备映射的点位列表
 */
export const queryDevicePoints = (deviceId: string) => request.get(`things/collector/device/${deviceId}/_query`);

/**
 * 查询点位关联的设备列表
 */
export const queryPointRelatedDevices = (pointId: string, data?: any) =>
    request.post(`/data-collect/point/${pointId}/collector/_query/no-paging`, data || { paging: false });

/**
 * 保存点位关联设备映射
 */
export const savePointRelatedDevices = (pointId: string, autoCreate: boolean, data: any[]) =>
    request.patch(`/data-collect/point/${pointId}/collector?autoCreate=${autoCreate}`, data);

/**
 * 删除点位关联设备映射
 */
export const deletePointRelatedDevices = (pointId: string, data: string[]) =>
    request.post(`/data-collect/point/${pointId}/collectors/_delete`, data);

/**
 * 下载点位关联设备映射导入模板
 */
export const downloadPointRelatedDevicesTemplate = (format: string) =>
    request.get(`/data-collect/point/download/collector/mapping/template.${format}`, {}, { responseType: 'blob' });

/**
 * 点位关联设备映射导入
 */
export const importPointRelatedDevices = (pointId: string, fileUrl: string, autoCreate: boolean) =>
   ndJson.get(`/data-collect/point/${pointId}/collector/import?fileUrl=${fileUrl}&autoCreate=${autoCreate}`)
