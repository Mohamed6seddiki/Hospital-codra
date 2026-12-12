import React, { useEffect, useRef } from 'react'
import { ShieldCheck, Clock, PauseCircle, History, GitCompareArrows, Lock, Check, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { fmtTime } from '../lib/util.js'

export const STATE_META = {
  final: { label: 'Final', icon: ShieldCheck, color: 'text-sea' },
  pending: { label: 'Waiting for peers', icon: Clock, color: 'text-sea' },
  held: { label: 'Held: needs confirmation', icon: PauseCircle, color: 'text-hold' },
  stale: { label: 'May be out of date', icon: History, color: 'text-slate-soft' },
  disputed: { label: 'Two versions: review', icon: GitCompareArrows, color: 'text-alarm' },
  local: { label: 'Stays in this hospital', icon: Lock, color: 'text-slate-soft' },
}

/** State is shown as pattern + icon + words together, never colour alone. */
export function StateChip({ state, detail, className = '' }) {
  const m = STATE_META[state] || STATE_META.final
  const Icon = m.icon
  const text = detail || m.label
  return (
    <span className={`inline-flex items-center gap-2 text-sm font-medium ${className}`}>
      <span className={`chip-pattern edge-${state}`} aria-hidden="true" />
      <Icon size={16} className={m.color} aria-hidden="true" />
      <span className="text-slate">{text}</span>
    </span>
  )
}

export function TrustEdge({ state, children, className = '' }) {
  return <div className={`edge edge-${state} ${className}`}>{children}</div>
}

export function Button({ variant = 'primary', className = '', ...p }) {
  const base = 'inline-flex items-center justify-center gap-2 rounded-field font-bold px-4 min-h-[44px] text-base disabled:opacity-50 disabled:cursor-not-allowed transition-colors'
  const v = {
    primary: 'bg-sea text-white hover:bg-sea-deep',
    secondary: 'bg-paper text-sea border-2 border-sea hover:bg-mist',
    text: 'text-sea underline underline-offset-4 hover:text-sea-deep px-2',
    danger: 'bg-alarm text-white hover:opacity-90',
  }[variant]
  return <button type="button" className={`${base} ${v} ${className}`} {...p} />
}

export function Field({ label, children, hint, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="block font-bold text-[15px] mb-1">{label}</span>
      {children}
      {hint && <span className="block text-sm text-slate-soft mt-1">{hint}</span>}
    </label>
  )
}
const inputCls = 'w-full rounded-field border-2 border-stale bg-paper px-3 min-h-[44px] text-base focus:border-sea'
export const Input = (p) => <input className={inputCls} {...p} />
export const Select = ({ children, ...p }) => <select className={inputCls} {...p}>{children}</select>
export const Textarea = (p) => <textarea className={`${inputCls} py-2`} rows={3} {...p} />

export function PageHeader({ title, sub, action, big = false }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div>
        <h1 className={big ? 'text-[32px] leading-[38px] font-extrabold' : 'text-2xl font-bold leading-[30px]'}>{title}</h1>
        {sub && <p className="text-slate-soft mt-1 max-w-[70ch]">{sub}</p>}
      </div>
      {action}
    </div>
  )
}

export function Card({ className = '', children }) {
  return <div className={`bg-paper rounded-card border border-mist p-4 ${className}`}>{children}</div>
}

export function Empty({ children }) {
  return <p className="text-slate-soft py-6">{children}</p>
}

export function Callout({ tone = 'info', children }) {
  const t = {
    info: 'border-sea bg-[#E4F0F1]',
    hold: 'border-hold bg-[#FBF1DD]',
    alarm: 'border-alarm bg-[#FBE9E7]',
    ok: 'border-verified bg-[#E6F2EA]',
  }[tone]
  return <div role="status" className={`border-l-4 ${t} rounded-field px-4 py-3 text-[15px]`}>{children}</div>
}

export function Dialog({ open, onClose, title, children }) {
  const ref = useRef(null)
  useEffect(() => { if (open) ref.current?.focus() }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 bg-slate/50 flex items-center justify-center p-4" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="bg-paper rounded-card shadow-xl w-full max-w-lg p-5 outline-none">
        <h2 className="text-xl font-bold mb-3">{title}</h2>
        {children}
      </div>
    </div>
  )
}

export function ProvenanceLine({ e, hospitals }) {
  const name = hospitals?.find((h) => h.id === e.origin)?.name || `Hospital ${e.origin}`
  return (
    <p className="text-sm text-slate-soft mt-2">
      {name}, {e.author} ({e.authorRole}), <span className="font-mono">v{e.version}</span>, {fmtTime(e.at)}
    </p>
  )
}

export function Stepper({ steps }) {
  return (
    <ol className="flex flex-wrap gap-x-1 gap-y-2">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-center gap-2 pr-3">
          <span className={`flex items-center justify-center w-7 h-7 rounded-full text-sm font-bold border-2 ${s.done ? 'bg-sea border-sea text-white' : 'border-stale text-slate-soft'}`}>
            {s.done ? <Check size={16} aria-label="done" /> : i + 1}
          </span>
          <span className={s.done ? 'font-bold' : 'text-slate-soft'}>{s.label}</span>
        </li>
      ))}
    </ol>
  )
}

export function AccessDenied({ onMount }) {
  useEffect(() => { onMount?.() }, [])
  return (
    <div className="max-w-xl mt-10">
      <div className="edge edge-disputed pl-6 py-2">
        <h1 className="text-2xl font-bold flex items-center gap-2"><ShieldAlert className="text-alarm" /> You don't have access to this record</h1>
        <p className="mt-2 text-slate-soft">This attempt was logged. If you need access for your work, ask your unit manager or the hospital admin.</p>
        <div className="mt-4"><Link to="/" className="text-sea underline underline-offset-4 font-bold">Back to your work queue</Link></div>
      </div>
    </div>
  )
}

export function Toasts({ toasts }) {
  return (
    <div className="fixed bottom-20 sm:bottom-6 right-4 z-[60] space-y-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast-in bg-sea-deep text-white rounded-card px-4 py-3 shadow-lg max-w-sm">{t.msg}</div>
      ))}
    </div>
  )
}

export const Hospital = ({ s, id }) => s.hospitals.find((h) => h.id === id)?.name || `Hospital ${id}`
export const patientOf = (s, id) => s.patients.find((p) => p.id === id)
