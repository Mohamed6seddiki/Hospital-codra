import React, { useEffect, useId, useRef, useState } from 'react'
import { ShieldCheck, Clock, PauseCircle, History, GitCompareArrows, Lock, Check, ShieldAlert, AlertTriangle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useQuery } from '../lib/store.jsx'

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
  const m = STATE_META[state] || STATE_META.local
  const Icon = m.icon
  return (
    <span className={`inline-flex items-center gap-2 text-sm font-medium ${className}`}>
      <span className={`chip-pattern edge-${state}`} aria-hidden="true" />
      <Icon size={16} className={`${m.color} shrink-0`} aria-hidden="true" />
      <span className="text-slate">{detail || m.label}</span>
    </span>
  )
}

export function TrustEdge({ state, children, className = '' }) {
  return <div className={`edge edge-${state} ${className}`}>{children}</div>
}

export function Button({ variant = 'primary', className = '', busy = false, disabled, children, ...p }) {
  const base = 'inline-flex items-center justify-center gap-2 rounded-field font-bold px-4 min-h-[44px] text-base disabled:opacity-50 disabled:cursor-not-allowed transition-colors'
  const v = {
    primary: 'bg-sea text-white hover:bg-sea-deep',
    secondary: 'bg-paper text-sea border-2 border-sea hover:bg-mist',
    text: 'text-sea underline underline-offset-4 hover:text-sea-deep px-2',
    danger: 'bg-alarm text-white hover:opacity-90',
  }[variant]
  return (
    <button type="button" className={`${base} ${v} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...p}>
      {children}
    </button>
  )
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

export function Check2({ label, ...p }) {
  return (
    <label className="flex items-center gap-3 min-h-[44px]">
      <input type="checkbox" className="w-5 h-5 accent-[#0B5A63]" {...p} />
      {label}
    </label>
  )
}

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
  return <div role={tone === 'alarm' ? 'alert' : 'status'} className={`border-l-4 ${t} rounded-field px-4 py-3 text-[15px]`}>{children}</div>
}

export function Allergies({ list }) {
  if (!list?.length) return null
  return (
    <Callout tone="alarm">
      <span className="flex items-center gap-2 font-bold"><AlertTriangle size={18} aria-hidden="true" /> Allergies: {list.join(', ')}</span>
    </Callout>
  )
}

/** Loading, error and empty handling for a useQuery result. */
export function Loaded({ q, children }) {
  if (q.loading) return <p className="text-slate-soft py-6" role="status">Loading…</p>
  if (!q.data) {
    if (q.error?.status === 403) return <AccessDenied />
    return (
      <Callout tone="alarm">
        {q.error?.message || 'Could not load.'} <Button variant="text" onClick={q.reload}>Try again</Button>
      </Callout>
    )
  }
  return (
    <>
      {q.error && <div className="mb-3"><Callout tone="hold">Showing the last data received. {q.error.message}</Callout></div>}
      {children(q.data)}
    </>
  )
}

export function Table({ head, children, empty, label }) {
  const rows = React.Children.count(children)
  if (!rows && empty) return <Empty>{empty}</Empty>
  return (
    <div className="bg-paper rounded-card border border-mist overflow-x-auto">
      <table className="tbl" aria-label={label}>
        <thead><tr>{head.map((h, i) => <th key={i} scope="col">{h || <span className="sr-only">Action</span>}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function PatientSelect({ value, onChange, label = 'Patient' }) {
  const [term, setTerm] = useState('')
  const [debounced, setDebounced] = useState('')
  const [large, setLarge] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250)
    return () => clearTimeout(t)
  }, [term])
  const q = useQuery(`/patients/options${debounced ? `?q=${encodeURIComponent(debounced)}` : ''}`, { every: 0 })
  useEffect(() => { if (q.data?.more) setLarge(true) }, [q.data])
  // The chosen patient stays listed even when the current list does not include them.
  const missing = value && q.data && !q.data.patients.some((p) => p.patient_id === value)
  const one = useQuery(missing ? `/patients/options?id=${encodeURIComponent(value)}` : null, { every: 0 })
  const patients = [...(missing ? one.data?.patients ?? [] : []), ...(q.data?.patients ?? [])]
  return (
    <div className="space-y-2">
      {large && <Input type="search" aria-label="Search patients" placeholder="Search by name or record number" value={term} onChange={(e) => setTerm(e.target.value)} />}
      <Field label={label} hint={q.error ? q.error.message : large ? 'Only some patients are listed. Search to find others.' : undefined}>
        <Select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{q.loading ? 'Loading…' : 'Choose a patient'}</option>
          {patients.map((p) => <option key={p.patient_id} value={p.patient_id}>{p.name} ({p.mrn})</option>)}
        </Select>
      </Field>
    </div>
  )
}

export function Dialog({ open, onClose, title, children }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const before = document.activeElement
    const first = ref.current?.querySelector('input, select, textarea')
    ;(first || ref.current)?.focus()
    return () => before?.focus?.()
  }, [open])
  if (!open) return null
  const onKey = (e) => {
    if (e.key === 'Escape') return onClose()
    if (e.key !== 'Tab') return
    const items = ref.current.querySelectorAll('button:not(:disabled), input, select, textarea, a[href]')
    if (!items.length) return
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
  return (
    <div className="fixed inset-0 z-50 bg-slate/50 flex items-center justify-center p-4" onKeyDown={onKey}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className="bg-paper rounded-card shadow-xl w-full max-w-lg max-h-[90vh] overflow-auto p-5 outline-none">
        <h2 id={id} className="text-xl font-bold mb-3">{title}</h2>
        {children}
      </div>
    </div>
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

export function AccessDenied() {
  return (
    <div className="max-w-xl mt-10">
      <div className="edge edge-disputed pl-6 py-2">
        <h1 className="text-2xl font-bold flex items-center gap-2"><ShieldAlert className="text-alarm" /> You don't have access to this</h1>
        <p className="mt-2 text-slate-soft">If you need access for your work, ask your unit manager or the hospital admin.</p>
        <div className="mt-4"><Link to="/" className="text-sea underline underline-offset-4 font-bold">Back to your work queue</Link></div>
      </div>
    </div>
  )
}

export function Toasts({ toasts }) {
  return (
    <div className="fixed bottom-20 sm:bottom-6 right-4 z-[60] space-y-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast-in text-white rounded-card px-4 py-3 shadow-lg max-w-sm ${t.tone === 'error' ? 'bg-alarm' : 'bg-sea-deep'}`}>{t.msg}</div>
      ))}
    </div>
  )
}
