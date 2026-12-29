import type { PluginConfiguration } from '../types/workspace'
import { validDecimal } from './signalProcessing'

export const pointCleaning = {
  quality: { states: ['good'] },
  fixed: { invalidValues: [], value: 0 },
  previous: { invalidValues: [], maxAgeMillis: 30000 },
  rangeFixed: { min: '', max: '', value: '' },
  rangePrevious: { min: '', max: '', maxAgeMillis: 30000 },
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
const rangeDecimal = (value: unknown) => typeof value === 'string' && validDecimal(value)
const maxAgeLimit = 9007199254740991n

function decimalParts(value: unknown) {
  const match = String(value).match(/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/)
  if (!match) return undefined
  const whole = match[2] || ''
  const fraction = match[3] ?? match[4] ?? ''
  const raw = whole + fraction
  const first = raw.search(/[1-9]/)
  if (first < 0) return { sign:0, digits:'', point:0n }
  let digits = raw.slice(first)
  let trailing = 0
  while (digits.length > 1 && digits.endsWith('0')) {
    digits = digits.slice(0, -1)
    trailing += 1
  }
  const point = BigInt(match[5] || 0) - BigInt(fraction.length) + BigInt(trailing)
  return { sign:match[1] === '-' ? -1 : 1, digits, point }
}

function compareDecimal(left: unknown, right: unknown) {
  const a = decimalParts(left), b = decimalParts(right)
  if (!a || !b) return undefined
  if (a.sign !== b.sign) return a.sign > b.sign ? 1 : -1
  if (!a.sign) return 0
  const aOrder = BigInt(a.digits.length - 1) + a.point
  const bOrder = BigInt(b.digits.length - 1) + b.point
  const magnitude = aOrder !== bOrder ? (aOrder > bOrder ? 1 : -1)
    : a.digits === b.digits ? 0 : a.digits > b.digits ? 1 : -1
  return a.sign * magnitude
}

function validMaxAgeMillis(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && BigInt(value) <= maxAgeLimit
}

/** 编辑态原文仅在全十进制数字且精确落在安全范围内时转为 JSON 正整数。 */
export function maxAgeMillisFromInput(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined
  const parsed = BigInt(value)
  return parsed >= 1n && parsed <= maxAgeLimit ? Number(parsed) : undefined
}

export function invalidPointCleaningField(config: PluginConfiguration, numeric: boolean): string | undefined {
  if (config.action !== 'rangeFixed' && config.action !== 'rangePrevious') return undefined
  if (!numeric) return 'numeric'
  if (!rangeDecimal(config.min)) return 'min'
  if (!rangeDecimal(config.max)) return 'max'
  const range = compareDecimal(config.min, config.max)
  if (range === undefined || range > 0) return 'range'
  if (config.action === 'rangeFixed') {
    if (!rangeDecimal(config.value)) return 'value'
    const lower = compareDecimal(config.value, config.min), upper = compareDecimal(config.value, config.max)
    if (lower === undefined || upper === undefined || lower < 0 || upper > 0) return 'value'
  } else if (!validMaxAgeMillis(config.maxAgeMillis)) return 'maxAgeMillis'
  return undefined
}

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
    case 'rangeFixed':
    case 'rangePrevious': return invalidPointCleaningField(config, numeric) === undefined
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
