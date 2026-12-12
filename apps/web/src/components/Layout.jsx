import React, { useEffect, useState } from 'react'
import { NavLink, Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { LogOut, Lock, Contrast, WifiOff, Wifi, MoreHorizontal, RefreshCw } from 'lucide-react'
import { useApp, ROLE_LABEL } from '../lib/store.jsx'
import { NAV } from '../lib/nav.js'
import { LOCK_KEY, ACTIVE_KEY } from '../lib/api.js'
import { Toasts, Button, Input, Callout } from './ui.jsx'

function NodeBar() {
  const { user, network, online, logout } = useApp()
  const nav = useNavigate()
  const [hc, setHc] = useState(() => document.documentElement.classList.contains('hc'))
  const toggleContrast = () => {
    const on = document.documentElement.classList.toggle('hc')
    try { localStorage.setItem('sijil-hc', on ? '1' : '0') } catch {}
    setHc(on)
  }
  const peers = network?.peers ?? []
  const up = peers.filter((p) => p.reachable).length
  const good = online && network && !network.isolated && up === peers.length
  let status = 'Checking the network…'
  if (!online) status = 'This screen cannot reach the hospital server.'
  else if (network?.isolated) status = 'No outside network. Working locally.'
  else if (network && peers.length === 0) status = 'No partner hospitals connected.'
  else if (network && up < peers.length) status = `Partners unreachable: ${up} of ${peers.length} reachable.`
  else if (network) status = `All ${peers.length === 1 ? 'partner hospitals' : `${peers.length} partner hospitals`} reachable`

  return (
    <header className="bg-sea-deep text-white">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 min-h-[52px]">
        <Link to="/network" className="flex items-center gap-2 font-bold" title="Network status">
          <span className={`inline-block w-3 h-3 rounded-full ${good ? 'bg-[#7FD1B0]' : 'bg-[#F5B94A] ring-2 ring-white'}`} aria-hidden="true" />
          {user.org.name}
        </Link>
        <span aria-live="polite" className="flex items-center gap-2 text-[15px]">
          {good ? <Wifi size={16} aria-hidden="true" /> : <WifiOff size={16} aria-hidden="true" />}
          {status}
        </span>
        <span className="flex items-center gap-2 text-[15px]">
          <RefreshCw size={16} aria-hidden="true" />
          {network?.queued ?? 0} queued
        </span>
        {network?.read_only && <span className="text-[15px] text-[#F5B94A] font-bold">Read-only: record check failed</span>}
        <div className="ml-auto flex items-center gap-3 text-[15px]">
          <button type="button" className="flex items-center gap-1 underline underline-offset-4 min-h-[36px]" onClick={toggleContrast} aria-pressed={hc}>
            <Contrast size={16} aria-hidden="true" /> High contrast
          </button>
          <span className="hidden md:inline">{user.name}, {ROLE_LABEL[user.role] ?? user.role}</span>
          <button type="button" className="flex items-center gap-1 underline underline-offset-4 min-h-[36px]" onClick={() => { logout(); nav('/') }}>
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      </div>
    </header>
  )
}

const IDLE_MS = 5 * 60 * 1000
const idleSince = () => Number(sessionStorage.getItem(ACTIVE_KEY) || Date.now())

/** Shared workstations lock after 5 minutes; the account password reopens them. */
function IdleLock() {
  const { user, login, logout } = useApp()
  // Stored for the tab, so reloading the page does not remove the lock.
  const [locked, setLocked] = useState(() => sessionStorage.getItem(LOCK_KEY) === '1' || Date.now() - idleSince() >= IDLE_MS)
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    if (locked) { sessionStorage.setItem(LOCK_KEY, '1'); return }
    let t
    const reset = () => {
      clearTimeout(t)
      // Timers pause while a computer sleeps: the first touch afterwards must not restart the clock.
      if (Date.now() - idleSince() >= IDLE_MS) return setLocked(true)
      sessionStorage.setItem(ACTIVE_KEY, String(Date.now()))
      t = setTimeout(() => setLocked(true), IDLE_MS)
    }
    reset()
    const ev = ['mousemove', 'keydown', 'touchstart', 'click']
    ev.forEach((e) => window.addEventListener(e, reset))
    return () => { clearTimeout(t); ev.forEach((e) => window.removeEventListener(e, reset)) }
  }, [locked])
  if (!locked) return null
  const unlock = async (e) => {
    e.preventDefault()
    try {
      await login(user.username, pw)
      setLocked(false); setPw(''); setErr('')
    } catch (x) {
      setErr(x.status === 401 ? 'Password is wrong. Try again.' : x.message)
    }
  }
  return (
    <div className="fixed inset-0 z-[70] bg-sea-deep flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Session locked">
      <form className="bg-paper rounded-card p-6 w-full max-w-sm" onSubmit={unlock}>
        <h2 className="text-xl font-bold flex items-center gap-2"><Lock size={20} aria-hidden="true" /> Session locked</h2>
        <p className="text-slate-soft my-2">Locked after 5 minutes without activity. Enter the password for {user.name}.</p>
        <Input autoFocus type="password" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Password" autoComplete="current-password" />
        {err && <p role="alert" className="text-alarm mt-2">{err}</p>}
        <Button className="mt-4 w-full" type="submit">Unlock</Button>
        <Button variant="text" className="mt-2 w-full" onClick={() => logout()}>Sign in as someone else</Button>
      </form>
    </div>
  )
}

export default function Layout() {
  const { can, toasts, network } = useApp()
  const [more, setMore] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setMore(false) }, [pathname])
  const nav = NAV.filter((n) => !n.perms || can(...n.perms))
  const link = ({ isActive }) =>
    `flex items-center gap-3 px-3 min-h-[44px] rounded-field font-medium ${isActive ? 'bg-sea text-white' : 'text-slate hover:bg-mist'}`
  const tab = ({ isActive }) => `flex-1 flex flex-col items-center justify-center py-2 text-xs font-medium min-h-[56px] ${isActive ? 'text-sea' : 'text-slate-soft'}`
  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }} className="sr-only focus:not-sr-only focus:absolute focus:z-[80] focus:bg-paper focus:p-3">Skip to content</a>
      <NodeBar />
      <div className="flex flex-1">
        <nav aria-label="Work areas" className="hidden sm:block w-16 lg:w-56 shrink-0 border-r border-mist bg-paper p-2 space-y-1">
          {nav.map((n) => (
            <NavLink key={n.key} to={`/${n.key}`} end={!n.key} className={link} title={n.label}>
              <n.icon size={20} aria-hidden="true" className="shrink-0" />
              <span className="sr-only lg:not-sr-only">{n.label}</span>
            </NavLink>
          ))}
          <p className="hidden lg:block text-sm text-slate-soft px-3 pt-4">Synthetic data only.</p>
        </nav>
        <main id="main" tabIndex={-1} className="flex-1 min-w-0 p-4 sm:p-6 pb-24 sm:pb-6 max-w-[1280px] outline-none">
          {network?.lab_enabled === false && <div className="mb-4"><Callout tone="hold">The lab is not responding. Orders are saved and will be sent. Result release is held.</Callout></div>}
          <Outlet />
        </main>
      </div>
      {more && (
        <nav aria-label="More areas" className="sm:hidden fixed bottom-14 inset-x-0 bg-paper border-t border-mist p-2 grid grid-cols-2 gap-1 max-h-[60vh] overflow-auto z-40">
          {nav.slice(3).map((n) => (
            <NavLink key={n.key} to={`/${n.key}`} className={link}><n.icon size={20} aria-hidden="true" />{n.label}</NavLink>
          ))}
        </nav>
      )}
      <nav aria-label="Quick areas" className="sm:hidden fixed bottom-0 inset-x-0 bg-paper border-t border-mist flex z-40">
        {nav.slice(0, 3).map((n) => (
          <NavLink key={n.key} to={`/${n.key}`} end={!n.key} className={tab}><n.icon size={22} aria-hidden="true" />{n.label}</NavLink>
        ))}
        <button type="button" className={tab({ isActive: more })} aria-expanded={more} onClick={() => setMore(!more)}>
          <MoreHorizontal size={22} aria-hidden="true" />More
        </button>
      </nav>
      <IdleLock />
      <Toasts toasts={toasts} />
    </div>
  )
}
