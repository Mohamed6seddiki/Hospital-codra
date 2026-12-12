/**
 * REST client for the hospital node (apps/node).
 *
 * In dev, Vite proxies /api to the node (see vite.config.js). In production set
 * VITE_API_BASE to the node's origin. The token lives in sessionStorage so it
 * ends with the browser tab on shared computers.
 */
const BASE = import.meta.env.VITE_API_BASE ?? ''
const TOKEN_KEY = 'sijil-token-v2'

export const getToken = () => {
  try { return sessionStorage.getItem(TOKEN_KEY) } catch { return null }
}
export const LOCK_KEY = 'sijil-locked'
export const ACTIVE_KEY = 'sijil-active'
export const setToken = (t) => {
  try {
    // A new sign-in or a sign-out starts with no lock and no activity history.
    sessionStorage.removeItem(LOCK_KEY)
    sessionStorage.removeItem(ACTIVE_KEY)
    t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY)
  } catch {}
}

let onUnauthorized = () => {}
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn }

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** Server error codes look like "BED_NOT_FREE: bed C1 is occupied"; show the sentence. */
export function plainMessage(raw) {
  const text = String(raw || '').replace(/^[A-Z_]{4,}(: )?/, '') || String(raw).replace(/_/g, ' ').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'content-type': 'application/json' }
  const token = getToken()
  if (token) headers.authorization = `Bearer ${token}`
  let res
  try {
    res = await fetch(`${BASE}/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError('The hospital server is not answering. Check the local network, then try again.', 0)
  }
  let data = null
  try { data = await res.json() } catch {}
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login') onUnauthorized()
    const fallback = res.status >= 500 ? 'The hospital server is not answering. Try again.' : `Request failed (${res.status})`
    throw new ApiError(data?.error ? plainMessage(data.error) : fallback, res.status)
  }
  return data
}

export const post = (path, body = {}) => api(path, { method: 'POST', body })
export const patch = (path, body = {}) => api(path, { method: 'PATCH', body })
