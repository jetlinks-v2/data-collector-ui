import type { PluginConfiguration } from '../types/workspace'
import { validDecimal } from './signalProcessing'

export const pointCleaning = {
  quality: { states: ['good'] },
  fixed: { invalidValues: [], value: 0 },
  previous: { invalidValues: [], maxAgeMillis: 30000 },
  zero: { limit: 0 },
  constant: { samples: 3 },
  decrease: {},
  reset: {},
}
export const pointMappings = {
  linear: { low: 4, high: 20, targetLow: 0, targetHigh: 100 },
  enum: { entries: [{ key: '', label: '' }] },
  bit: { index: 0 },
}

const decimal = (value: unknown) => validDecimal(value) && Number.isFinite(Number(value))
const positive = (value: number) => Number.isSafeInteger(value) && value > 0

export function validPointCleaning(config: PluginConfiguration, numeric: boolean) {
  if (config.action === 'quality') {
    return Array.isArray(config.states) && config.states.length > 0 &&
      config.states.every((state: string) => typeof state === 'string' && state.trim())
  }
  if (!numeric) return false
  switch (config.action) {
    case 'fixed':
    case 'previous': {
      const markers = config.invalidValues ?? []
      return Array.isArray(markers) && markers.length <= 64 && markers.every(decimal) &&
        (config.action === 'fixed' ? decimal(config.value) : positive(config.maxAgeMillis))
    }
    case 'zero': return decimal(config.limit) && Number(config.limit) >= 0
    case 'constant': return positive(config.samples) && config.samples >= 2 && config.samples <= 2147483647
    case 'decrease':
    case 'reset': return true
    default: return false
  }
}

export function validPointMapping(config: PluginConfiguration, numeric: boolean) {
  switch (config.type) {
    case 'linear':
      return numeric && [config.low, config.high, config.targetLow, config.targetHigh].every(decimal)
        && Number(config.high) > Number(config.low)
    case 'bit': return numeric && Number.isInteger(config.index) && config.index >= 0 && config.index <= 63
    case 'enum': {
      const entries: Array<{key: string; label: string}> = config.entries
      return Array.isArray(entries) && entries.length > 0 &&
        entries.every(item => typeof item.key === 'string' && item.key.trim() && typeof item.label === 'string' && item.label.trim()) &&
        new Set(entries.map(item => item.key)).size === entries.length
    }
    default: return false
  }
}
