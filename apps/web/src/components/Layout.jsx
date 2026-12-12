import React, { useEffect, useState } from 'react'
import { NavLink, Link, Outlet, useNavigate } from 'react-router-dom'
import {
  ListChecks, UserPlus, BedDouble, Scissors, Pill, FlaskConical, ScanLine, Siren, Baby, Share2,
  Network, RefreshCw, ScrollText, Settings, FlaskRound, LogOut, Lock, Contrast, Radio, WifiOff, Wifi,
} from 'lucide-react'
import { useHospital } from '../lib/store.jsx'
import { Toasts, Button, Input } from './ui.jsx'
import { fmtTime } from '../lib/util.js'

const NAV = [
  { to: '/', label: 'Work queue', icon: ListChecks, perms: null },
  { to: '/admission', label: 'Admission', icon: UserPlus, perms: ['admission', 'admission.search'] },
  { to: '/emergency', label: 'Emergency', icon: Siren, perms: ['emergency'] },
  { to: '/beds', label: 'Beds', icon: BedDouble, perms: ['beds.view', 'beds.manage'] },
  { to: '/surgery', label: 'Surgery', icon: Scissors, perms: ['surgery.view', 'surgery.manage'] },
  { to: '/maternity', label: 'Maternity', icon: Baby, perms: ['maternity'] },
  { to: '/pharmacy', label: 'Pharmacy', icon: Pill, perms: ['pharm.manage', 'pharm.view', 'pharm.request'] },
  { to: '/lab', label: 'Laboratory', icon: FlaskConical, perms: ['lab.manage', 'lab.order', 'lab.partner'] },
  { to: '/radiology', label: 'Radiology', icon: ScanLine, perms: ['rad.manage', 'rad.order'] },
  { to: '/referrals', label: 'Referrals', icon: Share2, perms: ['referral.create', 'referral.view'] },
  { to: '/network', label: 'Network', icon: Network, perms: ['network.view', 'admin'] },
  { to: '/sync', label: 'Sync', icon: RefreshCw, perms: ['sync.view', 'admin'] },
  { to: '/audit', label: 'Audit', icon: ScrollText, perms: ['audit'] },
  { to: '/admin', label: 'Admin', icon: Settings, perms: ['admin'] },
]

function BackendStatus() {
  const { backend } = useHospital()
  if (!backend) return null
  const h = backend.health
  if (!backend.online) {
    return <span className="flex items-center gap-2 text-[15px] text-[#F5B94A]">Node unreachable — actions will fail until it is back.</span>
  }
  if (!h) return <span className="text-[15px] opacity-80">Checking node…</span>
  const chainOk = h.chain_status?.local_verified && h.chain_status?.share_verified
  const queue = h.queue_depths?.event_queue ?? 0
  const down = Object.entries(h.modules ?? {}).filter(([, m]) => !m.enabled).map(([k]) => k)
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px]">
      <span className="flex items-center gap-2">
        <span className={`inline-block w-2.5 h-2.5 rounded-full ${chainOk ? 'bg-[#7FD1B0]' : 'bg-[#F5B94A] ring-2 ring-white'}`} aria-hidden="true" />
        {chainOk ? 'Hash chain verified' : `Chain ${h.chain_status?.local_verified ? 'SHARE' : 'LOCAL'} broken — read-only`}
      </span>
      <span>Queue: {queue}</span>
      {down.length > 0 && <span className="text-[#F5B94A]">Modules off: {down.join(', ')}</span>}
      {h.read_only && <span className="text-[#F5B94A]">Read-only</span>}
    </span>
  )
}

function NodeBar() {
  const { s, agree, reach, total, queued, user, a, backend } = useHospital()
  const nav = useNavigate()
  const hc = document.documentElement.classList.contains('hc')
  const [, force] = useState(0)
  const site = s.hospitals.find((h) => h.id === s.siteId)
  let status, tone
  if (s.net.internetCut) { status = 'No outside network. Working locally.'; tone = 'text-white' }
  else if (!agree) { status = `Peers unreachable. ${reach - 1} of ${total - 1} reachable.`; tone = 'text-white' }
  else { status = `Network: ${reach} of ${total} hospitals reachable`; tone = 'text-white' }
  const lastSync = s.sync.summary?.at

  return (
    <header className="bg-sea-deep text-white">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 min-h-[52px]">
        <Link to="/network" className="flex items-center gap-2 font-bold" aria-label="Open network status">
          <span className={`inline-block w-3 h-3 rounded-full ${agree ? 'bg-[#7FD1B0]' : 'bg-[#F5B94A]'} ${agree ? '' : 'ring-2 ring-white'}`} aria-hidden="true" />
          {site.name} ({site.city}, this site)
        </Link>
        <span aria-live="polite" className={`flex items-center gap-2 text-[15px] ${tone}`}>
          {agree ? <Wifi size={16} aria-hidden="true" /> : <WifiOff size={16} aria-hidden="true" />}
          {status}
        </span>
        {backend && <BackendStatus />}
        <Link to="/sync" className="flex items-center gap-2 text-[15px] underline underline-offset-4">
          <RefreshCw size={16} aria-hidden="true" className={s.sync.running ? 'animate-spin' : ''} />
          {s.sync.running ? `Sending ${s.sync.progress?.total ?? ''} queued changes…` : `${queued} queued`}
        </Link>
        {lastSync && <span className="text-sm opacity-80">Last sync {fmtTime(lastSync)}</span>}
        <div className="ml-auto flex items-center gap-3 text-[15px]">
          <button className="flex items-center gap-1 underline underline-offset-4" onClick={() => { document.documentElement.classList.toggle('hc'); force((x) => x + 1) }} aria-pressed={hc}>
            <Contrast size={16} aria-hidden="true" /> High contrast
          </button>
          {user && <span className="hidden sm:inline">{user.name}, {user.roleLabel}</span>}
          <button className="flex items-center gap-1 underline underline-offset-4" onClick={() => { a.logout(); nav('/login') }}>
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      </div>
    </header>
  )
}

function SyncSummary() {
  const { s } = useHospital()
  const [show, setShow] = useState(false)
  const at = s.sync.summary?.at
  useEffect(() => {
    if (!at) return
    setShow(true)
    const t = setTimeout(() => setShow(false), 8000)
    return () => clearTimeout(t)
  }, [at])
  if (!show || !s.sync.summary) return null
  const m = s.sync.summary
  return (
    <div role="status" className="bg-[#E6F2EA] border-b border-verified px-4 py-2 text-[15px]">
      Reconnected. {m.sent} sent, {m.dupCreated} duplicates created ({m.dupBlocked} repeated delivery ignored), {m.review} needs review. Reconciled in {(s.sync.lastMs / 1000).toFixed(1)} s.
    </div>
  )
}

function IdleLock() {
  const [locked, setLocked] = useState(false)
  const [pin, setPin] = useState('')
  const [err, setErr] = useState(false)
  useEffect(() => {
    let t
    const reset = () => { clearTimeout(t); t = setTimeout(() => setLocked(true), 5 * 60 * 1000) }
    reset()
    const ev = ['mousemove', 'keydown', 'touchstart', 'click']
    ev.forEach((e) => window.addEventListener(e, reset))
    return () => { clearTimeout(t); ev.forEach((e) => window.removeEventListener(e, reset)) }
  }, [])
  if (!locked) return null
  return (
    <div className="fixed inset-0 z-[70] bg-sea-deep flex items-center justify-center p-4">
      <form className="bg-paper rounded-card p-6 w-full max-w-sm" onSubmit={(e) => { e.preventDefault(); if (pin === '1234') { setLocked(false); setPin(''); setErr(false) } else setErr(true) }}>
        <h2 className="text-xl font-bold flex items-center gap-2"><Lock size={20} /> Session locked</h2>
        <p className="text-slate-soft my-2">Locked after 5 minutes without activity. Enter your PIN to continue. Demo PIN: 1234.</p>
        <Input autoFocus inputMode="numeric" type="password" value={pin} onChange={(e) => setPin(e.target.value)} aria-label="PIN" />
        {err && <p className="text-alarm mt-2">PIN is wrong. Try again.</p>}
        <Button className="mt-4 w-full" type="submit">Unlock</Button>
      </form>
    </div>
  )
}

export default function Layout() {
  const { user, can, toasts } = useHospital()
  const nav = NAV.filter((n) => !n.perms || can(...n.perms))
  const link = ({ isActive }) =>
    `flex items-center gap-3 px-3 min-h-[44px] rounded-field font-medium ${isActive ? 'bg-sea text-white' : 'text-slate hover:bg-mist'}`
  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[80] focus:bg-paper focus:p-3">Skip to content</a>
      <div className="bg-[#FBF1DD] border-b border-hold px-4 py-1.5 text-sm flex flex-wrap gap-3 items-center">
        <Radio size={14} aria-hidden="true" /> Demo mode: synthetic data only.
        <Link to="/demo" className="underline underline-offset-4 font-bold text-sea">Open demo console</Link>
      </div>
      <NodeBar />
      <SyncSummary />
      <div className="flex flex-1">
        <nav aria-label="Work areas" className="hidden sm:block w-16 lg:w-56 shrink-0 border-r border-mist bg-paper p-2 space-y-1">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={link} title={n.label}>
              <n.icon size={20} aria-hidden="true" />
              <span className="hidden lg:inline">{n.label}</span>
              <span className="sr-only lg:hidden">{n.label}</span>
            </NavLink>
          ))}
          <NavLink to="/demo" className={link} title="Demo console">
            <FlaskRound size={20} aria-hidden="true" /><span className="hidden lg:inline">Demo console</span><span className="sr-only lg:hidden">Demo console</span>
          </NavLink>
        </nav>
        <main id="main" className="flex-1 min-w-0 p-4 sm:p-6 pb-24 sm:pb-6 max-w-[1280px]">
          <Outlet />
        </main>
      </div>
      <nav aria-label="Quick areas" className="sm:hidden fixed bottom-0 inset-x-0 bg-paper border-t border-mist flex">
        {nav.slice(0, 4).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `flex-1 flex flex-col items-center py-2 text-xs font-medium min-h-[56px] ${isActive ? 'text-sea' : 'text-slate-soft'}`}>
            <n.icon size={22} aria-hidden="true" />{n.label}
          </NavLink>
        ))}
      </nav>
      <IdleLock />
      <Toasts toasts={toasts} />
    </div>
  )
}
