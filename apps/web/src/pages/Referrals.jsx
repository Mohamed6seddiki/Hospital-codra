import React, { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useHospital } from '../lib/store.jsx'
import { Button, Card, Field, Input, PageHeader, Select, StateChip, Textarea, patientOf } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

export default function Referrals() {
  const { s, a, can, ds } = useHospital()
  const nav = useNavigate()
  const [tab, setTab] = useState(can('referral.create') ? 'out' : 'in')
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ patientId: '1024', to: 'B', urgency: 'Urgent', reason: '', summary: '' })
  const list = s.referrals.filter((r) => r.direction === tab)
  return (
    <>
      <PageHeader title="Referrals" sub="Sending a patient's summary and results to another hospital, and receiving them here."
        action={can('referral.create') && <Button onClick={() => setOpen(!open)}>New referral</Button>} />
      {open && (
        <Card className="mb-5">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Patient"><Select value={f.patientId} onChange={(e) => setF({ ...f, patientId: e.target.value })}>{s.patients.map((p) => <option key={p.id} value={p.id}>{p.name}, Patient {p.id}</option>)}</Select></Field>
            <Field label="Receiving hospital"><Select value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })}>{s.hospitals.filter((h) => h.id !== s.siteId).map((h) => <option key={h.id} value={h.id}>{h.name}, {h.city}</option>)}</Select></Field>
            <Field label="Urgency"><Select value={f.urgency} onChange={(e) => setF({ ...f, urgency: e.target.value })}><option>Urgent</option><option>Routine</option></Select></Field>
            <Field label="Reason"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
            <Field label="Summary for the receiving team" className="sm:col-span-2"><Textarea value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
          </div>
          <div className="flex gap-2 mt-3">
            <Button disabled={!f.reason || !f.summary} onClick={() => { const id = a.createReferral(f); nav(`/referrals/${id}`) }}>Create draft</Button>
            <Button variant="text" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </Card>
      )}
      <div role="tablist" className="flex gap-2 mb-4">
        {[['out', 'Outgoing'], ['in', 'Incoming']].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-4 min-h-[44px] rounded-field font-bold border-2 ${tab === k ? 'bg-sea text-white border-sea' : 'border-stale bg-paper'}`}>{l}</button>
        ))}
      </div>
      {list.length === 0 ? <p className="text-slate-soft">No {tab === 'out' ? 'outgoing' : 'incoming'} referrals. {tab === 'out' ? 'Create one with New referral.' : 'They appear here when another hospital sends one.'}</p> : (
        <div className="bg-paper rounded-card border border-mist overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Referral</th><th>Patient</th><th>{tab === 'out' ? 'To' : 'From'}</th><th>Urgency</th><th>Created</th><th>State</th><th><span className="sr-only">Open</span></th></tr></thead>
            <tbody>
              {list.map((r) => {
                const v = ds({ state: r.state, origin: tab === 'in' ? r.from : s.siteId, verifiedAt: r.createdAt, detail: r.detail })
                return (
                  <tr key={r.id}>
                    <td className="font-mono text-sm">{r.id}</td>
                    <td>{patientOf(s, r.patientId)?.name}</td>
                    <td>Hospital {tab === 'out' ? r.to : r.from}</td><td>{r.urgency}</td><td>{ago(r.createdAt)} ago</td>
                    <td><StateChip state={v.state} detail={v.detail} /></td>
                    <td><Link to={`/referrals/${r.id}`} className="font-bold text-sea underline underline-offset-4 min-h-[44px] inline-flex items-center">Open</Link></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
