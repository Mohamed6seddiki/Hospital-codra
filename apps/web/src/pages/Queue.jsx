import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useHospital } from '../lib/store.jsx'
import { Button, PageHeader, StateChip, Empty, Select, patientOf } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

export default function Queue() {
  const { s, user, ds } = useHospital()
  const nav = useNavigate()
  const [filter, setFilter] = useState('unit')
  const P = (id) => `Patient ${id}`
  const items = []

  s.labOrders.filter((o) => o.step === 4).forEach((o) => items.push({ k: 'lab' + o.id, unit: 'lab', urgency: 1, owner: 'Lab verifier', at: o.at, text: `Lab result ready to release: ${o.test}, ${P(o.patientId)}`, state: 'final', detail: 'Local to this hospital', action: 'Release', to: '/lab' }))
  s.labOrders.filter((o) => o.step === 6).slice(0, 0)
  s.pharmReqs.filter((r) => r.step < 3).forEach((r) => items.push({ k: 'ph' + r.id, unit: 'pharmacy', urgency: 2, owner: 'Pharmacy', at: r.at, text: `Medication request: ${r.item} x${r.qty}, ${P(r.patientId)}`, state: 'final', detail: 'Local to this hospital', action: 'Open', to: '/pharmacy' }))
  s.radReqs.filter((r) => r.step < 3).forEach((r) => items.push({ k: 'rd' + r.id, unit: 'radiology', urgency: 3, owner: 'Radiology', at: r.at, text: `${r.exam} ${r.step === 0 ? 'needs scheduling' : r.step === 1 ? 'is scheduled' : 'is in progress'}: ${P(r.patientId)}`, state: 'final', detail: 'Local to this hospital', action: 'Open', to: '/radiology' }))
  s.referrals.filter((r) => r.direction === 'in' && !r.accepted && !r.declined).forEach((r) => items.push({ k: 'in' + r.id, unit: 'admission', urgency: 1, owner: 'Admissions', at: r.createdAt, text: `Incoming referral from Hospital ${r.from}: ${P(r.patientId)}`, state: ds({ state: r.state, origin: r.from, verifiedAt: r.createdAt, detail: r.detail }).state, detail: r.detail, action: 'Accept', to: `/referrals/${r.id}` }))
  s.referrals.filter((r) => r.direction === 'out' && r.state === 'local').forEach((r) => items.push({ k: 'dr' + r.id, unit: 'care', urgency: 2, owner: r.createdBy, at: r.createdAt, text: `Referral draft to Hospital ${r.to}: ${P(r.patientId)}`, state: 'local', detail: 'Stays in this hospital', action: 'Continue', to: `/referrals/${r.id}` }))
  s.disputes.filter((d) => !d.resolved).forEach((d) => items.push({ k: 'ds' + d.id, unit: 'admission', urgency: 2, owner: 'Admissions', at: d.b.at, text: `Two versions of an identity: ${P(d.patientId)}`, state: 'disputed', detail: 'Two versions: review', action: 'Review', to: '/sync' }))
  s.entries.filter((e) => e.state === 'held').forEach((e) => items.push({ k: 'hd' + e.id, unit: 'admission', urgency: 2, owner: 'Admissions', at: e.at, text: `Held: ${e.title}, ${P(e.patientId)}`, state: 'held', detail: e.detail, action: 'Review', to: `/patients/${e.patientId}` }))
  s.emergency.filter((e) => e.status === 'Waiting').forEach((e) => items.push({ k: 'em' + e.id, unit: 'care', urgency: 0, owner: 'Emergency doctor', at: e.arrived, text: `Waiting in emergency (triage ${e.triage}): ${P(e.patientId)}, ${e.complaint}`, state: 'final', detail: 'Local to this hospital', action: 'Open', to: '/emergency' }))
  s.cases.filter((c) => !c.handover && Object.values(c.ready).some((v) => !v)).forEach((c) => items.push({ k: 'sg' + c.id, unit: 'surgery', urgency: 2, owner: 'Surgery coordinator', at: s.entries[0]?.at || new Date().toISOString(), text: `${c.procedure} at ${c.start} is not ready: ${Object.entries(c.ready).filter(([, v]) => !v).map(([k]) => k).join(', ')}`, state: 'final', detail: 'Local to this hospital', action: 'Open', to: '/surgery' }))
  s.labOrders.filter((o) => o.step === 6).slice(0, 2).forEach((o) => items.push({ k: 'lr' + o.id, unit: 'care', urgency: 3, owner: o.orderedBy, at: o.at, text: `Result released: ${o.test}, ${P(o.patientId)}`, state: 'final', detail: 'Local to this hospital', action: 'View', to: `/patients/${o.patientId}` }))

  const mine = (i) => i.owner === user.name
  const unit = (i) => i.unit === user.unit
  const shown = items
    .filter((i) => (filter === 'all' ? true : filter === 'mine' ? mine(i) : unit(i)))
    .filter((i) => user.role !== 'partner' || i.unit === 'lab')
    .sort((a, b) => a.urgency - b.urgency || new Date(a.at) - new Date(b.at))

  return (
    <>
      <PageHeader
        title="Work queue"
        sub="What needs a person now, most urgent first."
        action={
          <div className="w-56">
            <label className="sr-only" htmlFor="qf">Filter</label>
            <Select id="qf" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="mine">Mine</option>
              <option value="unit">My unit</option>
              <option value="all">All</option>
            </Select>
          </div>
        }
      />
      {shown.length === 0 ? (
        <Empty>Nothing waiting for you. New requests appear here.</Empty>
      ) : (
        <div className="bg-paper rounded-card border border-mist overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Item</th><th>Owner</th><th>Age</th><th>State</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.k}>
                  <td className="font-medium">{i.text}</td>
                  <td>{i.owner}</td>
                  <td>{ago(i.at)}</td>
                  <td><StateChip state={i.state} detail={i.detail} /></td>
                  <td><Button variant="secondary" onClick={() => nav(i.to)}>{i.action}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
