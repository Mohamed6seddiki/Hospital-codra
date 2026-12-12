/**
 * Session, permissions, node status and toasts. All records live on the node;
 * nothing clinical is held or invented in the browser.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api, post, getToken, setToken, setUnauthorizedHandler } from './api.js'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

export const ROLE_LABEL = {
  admission_clerk: 'Admissions clerk',
  triage_nurse: 'Triage nurse',
  physician: 'Doctor',
  lab_tech: 'Lab technician',
  pharmacist: 'Pharmacist',
  radiology_or_staff: 'Radiology and theatre',
  hospital_admin: 'Hospital admin',
  secondary_participant: 'Limited partner',
  warehouse_manager: 'Warehouse manager',
  warehouse_worker: 'Warehouse worker',
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(null)
  const [starting, setStarting] = useState(Boolean(getToken()))
  const [notice, setNotice] = useState('')
  const [network, setNetwork] = useState(null)
  const [online, setOnline] = useState(true)
  const [toasts, setToasts] = useState([])
  const nextId = useRef(0)

  const toast = useCallback((msg, tone = 'ok') => {
    const id = ++nextId.current
    setToasts((t) => [...t, { id, msg, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 4000)
  }, [])

  const logout = useCallback((message = '') => {
    setToken(null)
    setUser(null)
    setNetwork(null)
    setNotice(message)
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => logout('Your session ended. Sign in again.'))
  }, [logout])

  useEffect(() => {
    if (!getToken()) return
    api('/me').then(setUser).catch(() => setToken(null)).finally(() => setStarting(false))
  }, [])

  const login = useCallback(async (username, password) => {
    const r = await post('/auth/login', { username, password })
    setToken(r.token)
    setUser(await api('/me'))
    setNotice('')
  }, [])

  const refreshNetwork = useCallback(async () => {
    try {
      setNetwork(await api('/network'))
      setOnline(true)
    } catch (e) {
      if (e.status === 0 || e.status >= 500) setOnline(false)
    }
  }, [])

  useEffect(() => {
    if (!user) return
    refreshNetwork()
    const t = setInterval(refreshNetwork, 3000)
    return () => clearInterval(t)
  }, [user, refreshNetwork])

  const can = useCallback((...perms) => !!user && perms.some((p) => user.permissions.includes(p)), [user])

  return (
    <Ctx.Provider value={{ user, starting, notice, login, logout, can, network, online, refreshNetwork, toast, toasts }}>
      {children}
    </Ctx.Provider>
  )
}

/** Load a GET endpoint; refreshes every `every` ms while the tab is visible. */
export function useQuery(path, { every = 10000 } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) })
  const current = useRef(path)
  current.current = path

  const reload = useCallback(async () => {
    if (!path) return
    try {
      const data = await api(path)
      if (current.current === path) setState({ data, error: null, loading: false })
    } catch (error) {
      // Keep the last good data on screen if a refresh fails.
      if (current.current === path) setState((s) => ({ data: error.status === 403 ? null : s.data, error, loading: false }))
    }
  }, [path])

  useEffect(() => {
    setState({ data: null, error: null, loading: Boolean(path) })
    reload()
    if (!path || !every) return
    const t = setInterval(() => { if (!document.hidden) reload() }, every)
    return () => clearInterval(t)
  }, [path, every, reload])

  return { ...state, reload }
}

/** Run a change once at a time, report it, and refresh. Returns true on success. */
export function useAction() {
  const { toast, refreshNetwork } = useApp()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const run = useCallback(async (fn, { done, then } = {}) => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    try {
      const result = await fn()
      const message = typeof done === 'function' ? done(result) : done
      if (message) toast(message)
      await then?.(result)
      refreshNetwork()
      return true
    } catch (e) {
      toast(e.message, 'error')
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [toast, refreshNetwork])
  return [run, busy]
}
