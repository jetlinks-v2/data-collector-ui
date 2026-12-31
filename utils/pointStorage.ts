import { stateValue } from '../types/workspace'
import type { CollectorObject } from '../types/workspace'

export const pointStorageFeatures: readonly string[] = ['storageData', 'storageOutlier', 'storageDeadband']
/** 信号窗只产生正常输出，保留的离群、死区配置不会触发窗口存储。 */
export function hasPointHistoryStorage(point: Pick<CollectorObject, 'features'>, signal = false): boolean {
  return (point.features || []).some(feature => {
    const value = stateValue(feature)
    return signal ? value === 'storageData' : pointStorageFeatures.includes(value)
  })
}
