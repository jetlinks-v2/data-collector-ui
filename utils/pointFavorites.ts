import { useUserStore } from '@jetlinks-web-core/store/user'
import { getProjectIdFromLocation } from '@jetlinks-web-core/utils/project-path'

const storagePrefix = 'jetlinks:data-collector:point-favorites:v1'

function storageKey(scopeKey: string) {
  return `${storagePrefix}:${scopeKey}`
}

export function pointFavoritesScope(gatewayId: string) {
  const user = useUserStore()
  const userId = user.userInfo?.id || user.userInfo?.username || 'anonymous'
  const projectId = getProjectIdFromLocation() || 'default'
  return [projectId, userId, gatewayId].map(value => encodeURIComponent(value)).join(':')
}

export function loadPointFavorites(scopeKey: string) {
  if (typeof localStorage === 'undefined') return new Set<string>()
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(scopeKey)) || '[]')
    return new Set(Array.isArray(value) ? value.filter(item => typeof item === 'string') : [])
  } catch {
    return new Set<string>()
  }
}

export function savePointFavorites(scopeKey: string, ids: Set<string>) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(storageKey(scopeKey), JSON.stringify([...ids]))
}
