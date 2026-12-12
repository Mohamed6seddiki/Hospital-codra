import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { makeSeed } from './seed.js'
import { USERS, can } from './perms.js'
import { addAudit, verifyAudit } from './audit.js'
import { iso, uid } from './util.js'
import {
  login as apiLogin,
  health,
  getToken,
  setToken,
  getCatalogs,
  getWards,
  getTriage,
  getServices,
  getOrg,
  getPairing,
  getUsers,
} from './api.js'

/**
 * Backend demo accounts seeded by apps/node (seed/fixtures.ts).
 * Password for all of them: Demo#2026
 */
export const BACKEND_ACCOUNTS = [
  { username: 'clerk1', label: 'Admissions clerk' },
  { username: 'triage1', label: 'Triage nurse' },
  { username: 'doctor1', label: 'Physician' },
  { username: 'labtech1', label: 'Lab technician' },
  { username: 'pharma1', label: 'Pharmacist' },
  { username: 'radio1', label: 'Radiology' },
  { username: 'surgery1', label: 'Surgery' },
  { username: 'admin1', label: 'Hospital admin' },
]
export const BACKEND_PASSWORD = 'Demo#2026'

const KEY = 'sijil-demo-v1'
const USER_KEY = 'sijil-user-v1'
const Ctx = createContext(null)
export const useHospital = () => useContext(Ctx)

export const reachable = (st) =>
  1 + (st.net.internetCut ? 0 : Object.values(st.net.peersUp).filter(Boolean).length)
export const canAgree = (st) => reachable(st) >= st.quorum
export const agreeLabel = (st) => `Agreed by ${reachable(st)} of ${st.hospitals.length} hospitals`
export const peerFresh = (st, hospitalId) =>
  hospitalId === st.siteId || (!st.net.internetCut && !!st.net.peersUp[hospitalId])

/** Trust state shown to staff. Peer-origin copies become stale when that peer is unreachable. */
export function displayState(st, e) {
  if (e.state === 'final' && e.origin && !peerFresh(st, e.origin)) {
    return { state: 'stale', detail: `Last verified ${new Date(e.verifiedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` }
  }
  return { state: e.state, detail: e.detail }
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw)
      if (s.version === 1) return s
    }
  } catch {}
  return makeSeed()
}

function stage(d, item, kind, summary) {
  item.state = 'pending'
  if (canAgree(d)) {
    item.detail = 'Waiting for peers'
    return 'online'
  }
  item.detail = 'Saved here. Will send when peers are reachable.'
  d.outbox.push({ id: uid('EV'), kind, refId: item.id, to: 'Peer hospitals', summary, attempts: 0, state: 'queued', createdAt: iso() })
  return 'queued'
}

export function HospitalProvider({ children }) {
  const stRef = useRef(null)
  if (stRef.current === null) stRef.current = load()
  const [ver, setVer] = useState(0)
  const [userId, setUserId] = useState(() => {
    try { return localStorage.getItem(USER_KEY) } catch { return null }
  })
  const [toasts, setToasts] = useState([])
  const user = USERS.find((u) => u.id === userId) || null
  const userRef = useRef(user)
  userRef.current = user

  // Backend session: JWT + live node health (chain status, queue, modules).
  const [backend, setBackend] = useState(() => {
    const t = getToken()
    return t ? { token: t, username: null, role: null, online: true, health: null } : null
  })
  const backendRef = useRef(backend)
  backendRef.current = backend

  const refreshHealth = useCallback(async () => {
    const b = backendRef.current
    if (!b?.token) return
    try {
      const h = await health()
      setBackend((prev) => (prev?.token === b.token ? { ...prev, health: h, online: true } : prev))
    } catch {
      setBackend((prev) => (prev?.token === b.token ? { ...prev, online: false } : prev))
    }
  }, [])

  useEffect(() => {
    if (!backend?.token) return
    refreshHealth()
    const t = setInterval(refreshHealth, 10000)
    return () => clearInterval(t)
  }, [backend?.token, refreshHealth])

  // Config/reference data from the backend (Phase 4).
  const [config, setConfig] = useState({
    loading: true,
    error: null,
    catalogs: null,
    wards: null,
    triage: null,
    services: null,
    org: null,
    pairing: null,
    users: null,
  })

  const loadConfig = useCallback(async () => {
    if (!backend?.token) return
    try {
      const [catalogs, wards, triage, services, org, pairing] = await Promise.all([
        getCatalogs(),
        getWards(),
        getTriage(),
        getServices(),
        getOrg(),
        getPairing(),
      ])
      setConfig({
        loading: false,
        error: null,
        catalogs,
        wards,
        triage,
        services,
        org,
        pairing,
        users: null,
      })
    } catch (e) {
      setConfig((prev) => ({ ...prev, loading: false, error: e.message }))
    }
  }, [backend?.token])

  useEffect(() => {
    if (!backend?.token) return
    loadConfig()
  }, [backend?.token, loadConfig])

  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(stRef.current)) } catch {}
  }
  const set = useCallback((fn) => {
    const d = structuredClone(stRef.current)
    fn(d)
    stRef.current = d
    save()
    setVer((v) => v + 1)
  }, [])

  const toast = useCallback((msg) => {
    const id = uid('T')
    setToasts((t) => [...t, { id, msg }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  const audit = (d, a) => addAudit(d, userRef.current, a)

  const finalizeLater = (coll, id) =>
    setTimeout(() => set((d) => {
      const it = d[coll].find((x) => x.id === id)
      if (!it || it.state !== 'pending') return
      if (d.outbox.some((e) => e.refId === id && e.state === 'queued')) return
      if (!canAgree(d)) return
      it.state = 'final'
      it.detail = agreeLabel(d)
      it.verifiedAt = iso()
      addAudit(d, null, { action: 'consensus.commit', target: `${coll}/${id} v${it.version || 1}` })
    }), 1000)

  const autoAcceptLater = (refId) =>
    setTimeout(() => set((d) => {
      const r = d.referrals.find((x) => x.id === refId)
      if (!r || r.direction !== 'out' || !r.shared || r.accepted || r.declined) return
      if (!peerFresh(d, r.to)) return
      r.accepted = true
      r.history.push({ at: iso(), text: `Accepted by Hospital ${r.to} admissions` })
      addAudit(d, null, { action: 'referral.accepted', target: `${r.id} by Hospital ${r.to}` })
    }), 2600)

  // ---- reconciliation of queued changes
  const flush = () => {
    const st = stRef.current
    if (st.sync.running) return
    const eligible = st.outbox.filter((e) => e.state === 'queued' && (e.kind === 'lab-order' ? !st.net.labDown : canAgree(st)))
    if (!eligible.length) return
    set((d) => {
      d.sync.running = true
      d.sync.startedAt = Date.now()
      d.sync.progress = { total: eligible.length }
    })
    setTimeout(() => {
      let accepts = []
      set((d) => {
        let sent = 0, dup = 0
        const nowIso = iso()
        for (const ev of d.outbox) {
          if (ev.state !== 'queued') continue
          const ok = ev.kind === 'lab-order' ? !d.net.labDown : canAgree(d)
          if (!ok) continue
          const deliver = () => {
            if (d.processed.includes(ev.id)) { dup++; return }
            d.processed.push(ev.id)
            if (ev.kind === 'entry') {
              const e = d.entries.find((x) => x.id === ev.refId)
              if (e && e.state === 'pending') { e.state = 'final'; e.detail = agreeLabel(d); e.verifiedAt = nowIso }
            } else if (ev.kind === 'referral') {
              const r = d.referrals.find((x) => x.id === ev.refId)
              if (r) { r.state = 'final'; r.detail = agreeLabel(d); r.shared = true; r.history.push({ at: nowIso, text: `Delivered to Hospital ${r.to}` }); accepts.push(r.id) }
            } else if (ev.kind === 'lab-order') {
              const o = d.labOrders.find((x) => x.id === ev.refId)
              if (o) o.sentToLab = true
            }
          }
          deliver()
          if (sent === 0) deliver() // the network retried the first delivery: the inbox ignores a known event id
          ev.state = 'sent'; ev.sentAt = nowIso; ev.attempts += 1; sent++
        }
        d.entries.forEach((e) => { if (e.origin !== d.siteId && peerFresh(d, e.origin)) e.verifiedAt = nowIso })
        const ms = Date.now() - (d.sync.startedAt || Date.now())
        d.sync.running = false
        d.sync.progress = null
        d.sync.lastMs = ms
        d.sync.summary = { at: nowIso, sent, dupBlocked: dup, dupCreated: 0, review: d.disputes.filter((x) => !x.resolved).length }
        addAudit(d, null, { action: 'sync.reconciled', target: `${sent} sent, ${dup} duplicate delivery ignored, 0 duplicates created` })
      })
      accepts.forEach(autoAcceptLater)
    }, 1600)
  }

  // outage clock and flush, driven by every change
  useEffect(() => {
    const st = stRef.current
    const ag = canAgree(st)
    if (!ag && !st.outage.startedAt) {
      set((d) => { d.outage.startedAt = iso(); d.outage.recoveredAt = null; addAudit(d, null, { action: 'network.isolated', target: 'Agreement not possible. Working locally.' }) })
    } else if (ag && st.outage.startedAt) {
      set((d) => {
        d.outage.lastDurationMs = Date.now() - new Date(d.outage.startedAt).getTime()
        d.outage.startedAt = null
        d.outage.recoveredAt = iso()
        addAudit(d, null, { action: 'network.recovered', target: 'Peers reachable again' })
      })
    }
    flush()
  }, [ver])

  // retries and freshness
  useEffect(() => {
    const t = setInterval(() => set((d) => {
      d.outbox.forEach((e) => { if (e.state === 'queued') e.attempts += 1 })
      d.entries.forEach((e) => { if (e.origin !== d.siteId && peerFresh(d, e.origin)) e.verifiedAt = iso() })
      d.peerBeds.forEach((b) => { if (peerFresh(d, b.hospital)) b.verifiedAt = iso() })
      d.peerStock.forEach((b) => { if (peerFresh(d, b.hospital)) b.verifiedAt = iso() })
    }), 8000)
    return () => clearInterval(t)
  }, [set])

  const U = () => userRef.current || { name: 'unknown', roleLabel: 'unknown' }

  const actions = {
    login(id) {
      try { localStorage.setItem(USER_KEY, id) } catch {}
      setUserId(id)
      const u = USERS.find((x) => x.id === id)
      set((d) => addAudit(d, u, { action: 'session.start', target: 'Local sign-in' }))
    },
    async loginBackend(username, password) {
      const r = await apiLogin(username, password)
      setToken(r.token)
      setBackend({ token: r.token, username, role: r.role, online: true, health: null })
      set((d) => addAudit(d, null, { action: 'session.start', target: `Backend sign-in as ${username} (${r.role})` }))
      return r
    },
    logout() {
      set((d) => audit(d, { action: 'session.end', target: 'Signed out' }))
      try { localStorage.removeItem(USER_KEY) } catch {}
      setUserId(null)
      setToken(null)
      setBackend(null)
    },
    toast,
    audit: (a) => set((d) => audit(d, a)),
    openPatient(id) { set((d) => audit(d, { action: 'patient.open', target: `Patient ${id}` })) },
    deny(target) { set((d) => audit(d, { action: 'access.denied', target, outcome: 'denied' })) },

    // network and demo controls
    setInternetCut(v) { set((d) => { d.net.internetCut = v; audit(d, { action: v ? 'demo.cut_external_access' : 'demo.restore_external_access', target: 'External access' }) }) },
    setPeer(id, up) { set((d) => { d.net.peersUp[id] = up; audit(d, { action: up ? 'demo.start_instance' : 'demo.stop_instance', target: `Hospital ${id}` }) }) },
    setLabDown(v) { set((d) => { d.net.labDown = v; audit(d, { action: v ? 'demo.interrupt_lab' : 'demo.restore_lab', target: 'Laboratory service' }) }) },
    resetDemo() {
      stRef.current = makeSeed(); save(); setVer((v) => v + 1)
    },

    // patients and admission
    registerPatient(form) {
      const id = String(1100 + stRef.current.patients.length + Math.floor(Math.random() * 90))
      set((d) => {
        d.patients.push({ id, name: form.name, dob: form.dob, sex: form.sex, phone: form.phone || '', emergencyContact: form.emergencyContact || '', allergies: [], identity: 'Registered here today', home: d.siteId })
        audit(d, { action: 'patient.register', target: `Patient ${id}` })
      })
      return id
    },
    linkIdentity(patientId, peerRecordId) {
      const st = stRef.current
      const id = uid('E')
      const mode = { v: null }
      set((d) => {
        const p = d.patients.find((x) => x.id === patientId)
        const e = {
          id, patientId, type: 'identity', title: `Identity link to ${peerRecordId}`, body: 'Linked after verification at the admissions desk.',
          origin: d.siteId, author: U().name, authorRole: U().roleLabel, version: 1, at: iso(), verifiedAt: iso(), state: 'pending', detail: '',
          history: [{ version: 1, body: 'Linked after verification', by: U().name, at: iso(), reason: 'Created' }],
        }
        d.entries.unshift(e)
        if (canAgree(d)) { stage(d, e, 'entry', `Identity link ${patientId}`); mode.v = 'online' }
        else { e.state = 'held'; e.detail = 'Held: needs confirmation from peers'; mode.v = 'held' }
        if (p) p.identity = 'Link proposed'
        audit(d, { action: 'identity.link', target: `Patient ${patientId} with ${peerRecordId}` })
      })
      if (mode.v === 'online') finalizeLater('entries', id)
      return mode.v
    },
    admit({ patientId, ward, bedId, reason, team }) {
      const eid = uid('E')
      set((d) => {
        const bed = d.beds.find((b) => b.id === bedId)
        bed.status = 'occupied'; bed.patientId = patientId; bed.since = iso()
        const e = {
          id: eid, patientId, type: 'care', title: `Admitted to ${ward}, bed ${bedId}`, body: `${reason}. Care team: ${team}.`,
          origin: d.siteId, author: U().name, authorRole: U().roleLabel, version: 1, at: iso(), verifiedAt: iso(), state: 'pending', detail: '',
          history: [{ version: 1, body: reason, by: U().name, at: iso(), reason: 'Created' }],
        }
        d.entries.unshift(e)
        const mode = stage(d, e, 'entry', `Admission of Patient ${patientId}`)
        e._mode = mode
        audit(d, { action: 'admission.record', target: `Patient ${patientId} to ${ward} ${bedId}` })
      })
      const e = stRef.current.entries.find((x) => x.id === eid)
      if (e && e._mode === 'online') finalizeLater('entries', eid)
      return eid
    },
    handOver(patientId, team) {
      set((d) => audit(d, { action: 'encounter.handover', target: `Patient ${patientId} to ${team}` }))
      toast(`Handed over to ${team}`)
    },
    moveBed(fromId, toId) {
      set((d) => {
        const a = d.beds.find((b) => b.id === fromId), b = d.beds.find((x) => x.id === toId)
        b.status = 'occupied'; b.patientId = a.patientId; b.since = iso()
        a.status = 'cleaning'; a.patientId = null; a.since = null
        audit(d, { action: 'bed.move', target: `${fromId} to ${toId}` })
      })
    },
    setBedStatus(id, status) {
      set((d) => { const b = d.beds.find((x) => x.id === id); b.status = status; if (status === 'free') { b.patientId = null; b.since = null }; audit(d, { action: 'bed.status', target: `${id} set to ${status}` }) })
    },
    discharge(bedId, patientId) {
      set((d) => {
        const b = d.beds.find((x) => x.id === bedId)
        b.status = 'cleaning'; b.patientId = null; b.since = null
        audit(d, { action: 'discharge', target: `Patient ${patientId} from ${bedId}` })
      })
      toast('Discharged. Bed is now being cleaned.')
    },

    // patient file
    addEntry({ patientId, type, title, body, local }) {
      const id = uid('E')
      set((d) => {
        const e = {
          id, patientId, type, title, body, origin: d.siteId, author: U().name, authorRole: U().roleLabel, version: 1, at: iso(), verifiedAt: iso(),
          state: local ? 'local' : 'pending', detail: local ? 'Stays in this hospital' : '',
          history: [{ version: 1, body, by: U().name, at: iso(), reason: 'Created' }],
        }
        d.entries.unshift(e)
        if (!local) e._mode = stage(d, e, 'entry', `${title} (Patient ${patientId})`)
        audit(d, { action: local ? 'entry.create.local' : 'entry.create', target: `Patient ${patientId}: ${title}` })
      })
      const e = stRef.current.entries.find((x) => x.id === id)
      if (e?._mode === 'online') finalizeLater('entries', id)
      return id
    },
    correctEntry(id, body, reason) {
      let mode = null
      set((d) => {
        const e = d.entries.find((x) => x.id === id)
        e.version += 1; e.body = body; e.at = iso()
        e.history.push({ version: e.version, body, by: U().name, at: iso(), reason })
        if (e.state !== 'local') mode = stage(d, e, 'entry', `Correction v${e.version}: ${e.title}`)
        audit(d, { action: 'entry.correct', target: `${e.title} v${e.version}`, reason })
      })
      if (mode === 'online') finalizeLater('entries', id)
    },

    // laboratory
    createLabOrder({ patientId, test, priority }) {
      const id = uid('L').replace('L-', 'L-2')
      set((d) => {
        const dep = d.net.labDown
        d.labOrders.unshift({ id, patientId, test, priority, step: 0, result: '', orderedBy: U().name, at: iso(), sentToLab: !dep, rejected: null })
        if (dep) d.outbox.push({ id: uid('EV'), kind: 'lab-order', refId: id, to: 'Laboratory service', summary: `${test} for Patient ${patientId}`, attempts: 0, state: 'queued', createdAt: iso() })
        audit(d, { action: 'lab.order', target: `${test} for Patient ${patientId}` })
      })
      return stRef.current.net.labDown ? 'saved' : 'sent'
    },
    labAdvance(id, result) {
      set((d) => {
        const o = d.labOrders.find((x) => x.id === id)
        o.step += 1
        if (result) o.result = result
        audit(d, { action: 'lab.advance', target: `${o.id}: ${['Ordered', 'Collected', 'Received', 'In analysis', 'Result entered'][o.step] || ''}` })
      })
    },
    labReject(id, reason) {
      set((d) => { const o = d.labOrders.find((x) => x.id === id); o.rejected = reason; audit(d, { action: 'lab.reject', target: o.id, reason }) })
    },
    labRelease(id) {
      const eid = uid('E')
      let mode = null
      set((d) => {
        const o = d.labOrders.find((x) => x.id === id)
        o.step = 6
        const e = {
          id: eid, patientId: o.patientId, type: 'lab', title: `${o.test}: ${o.result}`, body: 'Verified and released by the laboratory.', releasedResult: true,
          origin: d.siteId, author: U().name, authorRole: U().roleLabel, version: 1, at: iso(), verifiedAt: iso(), state: 'pending', detail: '',
          history: [{ version: 1, body: o.result, by: U().name, at: iso(), reason: 'Released' }],
        }
        d.entries.unshift(e)
        mode = stage(d, e, 'entry', `${o.test} result for Patient ${o.patientId}`)
        audit(d, { action: 'lab.release', target: `${o.id} ${o.test} for Patient ${o.patientId}` })
      })
      if (mode === 'online') finalizeLater('entries', eid)
      toast('Result released to the care team')
    },

    // pharmacy
    createPharmReq({ patientId, item, qty }) {
      set((d) => { d.pharmReqs.unshift({ id: uid('P').replace('P-', 'P-2'), patientId, item, qty, requestedBy: U().name, step: 0, at: iso() }); audit(d, { action: 'pharmacy.request', target: `${item} x${qty} for Patient ${patientId}` }) })
    },
    pharmAdvance(id) {
      set((d) => { const r = d.pharmReqs.find((x) => x.id === id); r.step += 1; audit(d, { action: 'pharmacy.advance', target: `${r.id} ${['Received', 'Checked', 'Ready', 'Dispensed'][r.step]}` }) })
    },
    dispense(reqId, stockId, qty, reason) {
      const eid = uid('E')
      let mode = null
      set((d) => {
        const r = d.pharmReqs.find((x) => x.id === reqId)
        const s = d.stock.find((x) => x.id === stockId)
        s.qty -= qty
        r.step = 3
        d.movements.unshift({ id: uid('M'), at: iso(), item: s.item, batch: s.batch, delta: -qty, by: U().name, ref: r.id, reason: reason || '' })
        const e = {
          id: eid, patientId: r.patientId, type: 'medication', title: `Dispensed: ${s.item} x${qty}`, body: `Batch ${s.batch}. Dispensed by the pharmacy. Administration is recorded separately by nursing.`,
          origin: d.siteId, author: U().name, authorRole: U().roleLabel, version: 1, at: iso(), verifiedAt: iso(), state: 'pending', detail: '',
          history: [{ version: 1, body: `Batch ${s.batch}`, by: U().name, at: iso(), reason: 'Dispensed' }],
        }
        d.entries.unshift(e)
        mode = stage(d, e, 'entry', `Dispensing for Patient ${r.patientId}`)
        audit(d, { action: 'pharmacy.dispense', target: `${s.item} x${qty}, batch ${s.batch}, Patient ${r.patientId}`, reason })
      })
      if (mode === 'online') finalizeLater('entries', eid)
      toast('Dispensed. Stock updated.')
    },

    // radiology
    createRadReq({ patientId, exam }) {
      set((d) => { d.radReqs.unshift({ id: uid('R').replace('R-', 'R-4'), patientId, exam, step: 0, when: '', report: '', requestedBy: U().name, at: iso() }); audit(d, { action: 'radiology.request', target: `${exam} for Patient ${patientId}` }) })
    },
    radSchedule(id, when) { set((d) => { const r = d.radReqs.find((x) => x.id === id); r.step = 1; r.when = when; audit(d, { action: 'radiology.schedule', target: `${r.id} at ${when}` }) }) },
    radStart(id) { set((d) => { const r = d.radReqs.find((x) => x.id === id); r.step = 2; audit(d, { action: 'radiology.start', target: r.id }) }) },
    radReport(id, report) {
      const eid = uid('E')
      let mode = null
      set((d) => {
        const r = d.radReqs.find((x) => x.id === id)
        r.step = 3; r.report = report
        const e = {
          id: eid, patientId: r.patientId, type: 'imaging', title: `${r.exam}: report`, body: report,
          origin: d.siteId, author: U().name, authorRole: U().roleLabel, version: 1, at: iso(), verifiedAt: iso(), state: 'pending', detail: '',
          history: [{ version: 1, body: report, by: U().name, at: iso(), reason: 'Reported' }],
        }
        d.entries.unshift(e)
        mode = stage(d, e, 'entry', `${r.exam} report for Patient ${r.patientId}`)
        audit(d, { action: 'radiology.report', target: `${r.id} ${r.exam}` })
      })
      if (mode === 'online') finalizeLater('entries', eid)
    },

    // surgery
    toggleReady(caseId, key) { set((d) => { const c = d.cases.find((x) => x.id === caseId); c.ready[key] = !c.ready[key]; audit(d, { action: 'surgery.readiness', target: `${caseId} ${key} ${c.ready[key] ? 'confirmed' : 'cleared'}` }) }) },
    setRoom(id, status, reason) { set((d) => { const r = d.rooms.find((x) => x.id === id); r.status = status; r.reason = reason || ''; audit(d, { action: 'surgery.room', target: `${id} set to ${status}`, reason }) }) },
    postOp(caseId, form) {
      const eid = uid('E')
      let mode = null
      set((d) => {
        const c = d.cases.find((x) => x.id === caseId)
        c.handover = { ...form, at: iso(), by: U().name }
        const e = {
          id: eid, patientId: c.patientId, type: 'handover', title: `Post-operative handover: ${c.procedure}`,
          body: `Done: ${form.done}. Complications: ${form.complications || 'none'}. Instructions: ${form.instructions}. Receiving team: ${form.team}.`,
          origin: d.siteId, author: U().name, authorRole: U().roleLabel, version: 1, at: iso(), verifiedAt: iso(), state: 'pending', detail: '',
          history: [{ version: 1, body: form.done, by: U().name, at: iso(), reason: 'Created' }],
        }
        d.entries.unshift(e)
        mode = stage(d, e, 'entry', `Post-op handover for Patient ${c.patientId}`)
        audit(d, { action: 'surgery.handover', target: `${caseId} to ${form.team}` })
      })
      if (mode === 'online') finalizeLater('entries', eid)
    },

    // referrals
    createReferral(f) {
      const id = `R-2026-${String(20 + stRef.current.referrals.length).padStart(3, '0')}`
      set((d) => {
        d.referrals.unshift({
          id, patientId: f.patientId, direction: 'out', from: d.siteId, to: f.to, urgency: f.urgency, reason: f.reason, summary: f.summary,
          attachedEntryId: null, shared: false, accepted: false, transfer: false, handedOver: false, declined: null, infoRequested: false,
          state: 'local', detail: 'Draft. Not shared yet.', createdAt: iso(), createdBy: U().name, history: [{ at: iso(), text: `Draft created by ${U().name}` }],
        })
        audit(d, { action: 'referral.create', target: `${id} for Patient ${f.patientId}` })
      })
      return id
    },
    attachResult(refId, entryId) {
      set((d) => { const r = d.referrals.find((x) => x.id === refId); r.attachedEntryId = entryId; r.history.push({ at: iso(), text: 'Lab result attached' }); audit(d, { action: 'referral.attach', target: `${refId} with result ${entryId}` }) })
    },
    sendReferral(id) {
      let mode = null
      set((d) => {
        const r = d.referrals.find((x) => x.id === id)
        r.shared = true
        r.history.push({ at: iso(), text: `Sent to Hospital ${r.to}` })
        mode = stage(d, r, 'referral', `Referral ${r.id} to Hospital ${r.to}`)
        if (mode === 'queued') r.shared = false
        audit(d, { action: 'referral.send', target: `${id} to Hospital ${r.to}` })
      })
      if (mode === 'online') { finalizeLater('referrals', id); autoAcceptLater(id) }
      return mode
    },
    respondReferral(id, action, reason) {
      set((d) => {
        const r = d.referrals.find((x) => x.id === id)
        if (action === 'accept') { r.accepted = true; r.history.push({ at: iso(), text: `Accepted by ${U().name}` }) }
        if (action === 'info') { r.infoRequested = true; r.history.push({ at: iso(), text: `More information requested by ${U().name}` }) }
        if (action === 'decline') { r.declined = reason; r.history.push({ at: iso(), text: `Declined by ${U().name}: ${reason}` }) }
        audit(d, { action: `referral.${action}`, target: id, reason })
      })
    },
    requestTransfer(id) { set((d) => { const r = d.referrals.find((x) => x.id === id); r.transfer = true; r.history.push({ at: iso(), text: 'Transfer requested' }); audit(d, { action: 'transfer.request', target: id }) }) },
    markHandedOver(id) { set((d) => { const r = d.referrals.find((x) => x.id === id); r.handedOver = true; r.history.push({ at: iso(), text: 'Patient handed over' }); audit(d, { action: 'transfer.handover', target: id }) }) },

    // sync disputes
    resolveDispute(id, choice) {
      set((d) => {
        const x = d.disputes.find((q) => q.id === id)
        x.resolved = true; x.choice = choice
        const e = d.entries.find((q) => q.patientId === x.patientId && q.state === 'disputed')
        if (e) { e.state = canAgree(d) ? 'final' : 'pending'; e.detail = canAgree(d) ? agreeLabel(d) : 'Resolved here. Waiting for peers.'; e.verifiedAt = iso() }
        const p = d.patients.find((q) => q.id === x.patientId)
        if (p) p.identity = 'Identity confirmed'
        audit(d, { action: 'dispute.resolve', target: `${id} chose ${choice}`, reason: 'Resolved at the admissions desk' })
      })
    },
    confirmHeld(entryId) {
      set((d) => { const e = d.entries.find((x) => x.id === entryId); if (canAgree(d)) { e.state = 'final'; e.detail = agreeLabel(d); e.verifiedAt = iso(); audit(d, { action: 'held.confirm', target: e.title }) } })
    },

    // emergency and maternity
    emergencyIntake(f) {
      const id = uid('E').replace('E-', 'E-5')
      set((d) => { d.emergency.unshift({ id, patientId: f.patientId, complaint: f.complaint, triage: f.triage, service: f.service, arrived: iso(), status: 'Waiting' }); audit(d, { action: 'emergency.intake', target: `Patient ${f.patientId}, triage ${f.triage}` }) })
    },
    emergencyStatus(id, status) { set((d) => { const e = d.emergency.find((x) => x.id === id); e.status = status; audit(d, { action: 'emergency.status', target: `${id} ${status}` }) }) },
    neonatalHandoff(id, note) {
      set((d) => { const m = d.maternity.find((x) => x.id === id); m.handoff = { note, at: iso(), by: U().name }; m.stage = 'Delivered. Handed to neonatal team'; audit(d, { action: 'maternity.handoff', target: `${id} to neonatal` }) })
    },

    // backup and restore
    backup() {
      const blob = new Blob([JSON.stringify(stRef.current, null, 2)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `sijil-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`
      a.click()
      set((d) => { d.lastBackupAt = iso(); audit(d, { action: 'backup.create', target: 'Full local backup' }) })
    },
    restore(json) {
      stRef.current = json; save(); setVer((v) => v + 1)
      set((d) => audit(d, { action: 'backup.restore', target: 'Restored from backup' }))
    },
  }

  const s = stRef.current
  const value = useMemo(() => ({
    s, user, a: actions, toasts, backend, config,
    agree: canAgree(s), reach: reachable(s), total: s.hospitals.length,
    isolated: !canAgree(s),
    queued: s.outbox.filter((e) => e.state === 'queued').length,
    can: (...p) => can(user, ...p),
    ds: (e) => displayState(s, e),
    auditCheck: () => verifyAudit(s.audit),
    // eslint-disable-next-line
  }), [ver, userId, toasts, backend, config])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
