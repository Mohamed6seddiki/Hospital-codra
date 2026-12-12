/**
 * REST client for the hospital-node backend (apps/node).
 *
 * In dev, Vite proxies /api to http://localhost:3000 (see vite.config.js).
 * In prod, set VITE_API_BASE to the node's origin (e.g. http://host:3000).
 */

const BASE = import.meta.env.VITE_API_BASE ?? ''
const TOKEN_KEY = 'sijil-token-v1'

export const getToken = () => {
  try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
}
export const setToken = (t) => {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY) } catch {}
}

/**
 * Perform an authenticated request. Throws ApiError with the server's
 * message on non-2xx responses.
 */
export async function api(path, { method = 'GET', body, token } = {}) {
  const headers = { 'content-type': 'application/json' }
  const t = token ?? getToken()
  if (t) headers.authorization = `Bearer ${t}`
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return null
  let data = null
  try { data = await res.json() } catch {}
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

/** POST /auth/login — returns { token, role, department }. */
export const login = (username, password) =>
  api('/auth/login', { method: 'POST', body: { username, password } })

/** GET /system/health — modules, queue depths, chain status, read_only. */
export const health = () => api('/system/health')

/** GET /admin/audit?limit=N — server-side audit log. */
export const auditLog = (limit = 50) => api(`/admin/audit?limit=${limit}`)

/** GET /admin/modules — module flags. */
export const moduleFlags = () => api('/admin/modules')

/** POST /admin/modules/:name/toggle — enable/disable a module. */
export const toggleModule = (name, enabled) =>
  api(`/admin/modules/${name}/toggle`, { method: 'POST', body: { enabled } })

/** POST /admin/backup — create an encrypted backup. */
export const createBackup = (passphrase, outputDir) =>
  api('/admin/backup', { method: 'POST', body: { passphrase, output_dir: outputDir } })

/** POST /break-glass — emergency override for a patient. */
export const breakGlass = (patientId, reason) =>
  api('/break-glass', { method: 'POST', body: { patient_id: patientId, reason } })

/** GET /patients/search?name=... — patient search. */
export const searchPatients = (name) => api(`/patients/search?name=${encodeURIComponent(name)}`)

/** POST /patients — register a patient. */
export const registerPatient = (form) => api('/patients', { method: 'POST', body: form })

/** POST /encounters — admit a patient. */
export const admit = (form) => api('/encounters', { method: 'POST', body: form })

/** PATCH /beds/:id — update bed status. */
export const updateBed = (id, status, patientId) =>
  api(`/beds/${id}`, { method: 'PATCH', body: { status, patient_id: patientId ?? null } })

/** POST /referrals — create a referral packet. */
export const createReferral = (form) => api('/referrals', { method: 'POST', body: form })

/** GET /referrals/:id/summary — printable transfer summary. */
export const referralSummary = (id) => api(`/referrals/${id}/summary`)

/** POST /lab/orders — create a lab order. */
export const createLabOrder = (form) => api('/lab/orders', { method: 'POST', body: form })

/** PATCH /lab/orders/:id/specimen — advance specimen status. */
export const updateSpecimen = (id, status, reason) =>
  api(`/lab/orders/${id}/specimen`, { method: 'PATCH', body: { status, reason } })

/** POST /lab/results — submit a draft result. */
export const submitLabResult = (form) => api('/lab/results', { method: 'POST', body: form })

/** POST /lab/results/:id/verify — 2nd-person verification. */
export const verifyLabResult = (id) => api(`/lab/results/${id}/verify`, { method: 'POST' })

/** POST /pharmacy/requests — medication request. */
export const createPharmReq = (form) => api('/pharmacy/requests', { method: 'POST', body: form })

/** POST /pharmacy/dispense — dispense medication. */
export const dispense = (form) => api('/pharmacy/dispense', { method: 'POST', body: form })

/** POST /radiology/orders — imaging order. */
export const createRadOrder = (form) => api('/radiology/orders', { method: 'POST', body: form })

/** POST /radiology/reports — imaging report. */
export const submitRadReport = (form) => api('/radiology/reports', { method: 'POST', body: form })

/** POST /surgery/schedules — schedule a procedure. */
export const scheduleSurgery = (form) => api('/surgery/schedules', { method: 'POST', body: form })

/** POST /surgery/:id/ready — mark OR readiness. */
export const markOrReady = (id, checklist) =>
  api(`/surgery/${id}/ready`, { method: 'POST', body: { checklist } })

/** POST /surgery/handover — post-op handover. */
export const postOpHandover = (form) => api('/surgery/handover', { method: 'POST', body: form })

/** POST /emergency/intake — 3-field unknown patient intake. */
export const emergencyIntake = (form) => api('/emergency/intake', { method: 'POST', body: form })

/** POST /emergency/:id/link — link emergency identity. */
export const linkEmergency = (id, nationalId, dob) =>
  api(`/emergency/${id}/link`, { method: 'POST', body: { national_id: nationalId, dob } })

// ---- Config endpoints (Phase 4) ----

/** GET /config/catalogs — lab tests, exams, workflow steps. */
export const getCatalogs = () => api('/config/catalogs')

/** GET /config/wards — wards + beds. */
export const getWards = () => api('/config/wards')

/** GET /config/triage — triage levels. */
export const getTriage = () => api('/config/triage')

/** GET /config/services — emergency services. */
export const getServices = () => api('/config/services')

/** GET /config/org — hospital name, quorum, peers. */
export const getOrg = () => api('/config/org')

/** GET /config/pairing — pairing code + fingerprint. */
export const getPairing = () => api('/config/pairing')

/** GET /users — user list (admin-only). */
export const getUsers = () => api('/users')
