import React, { useState } from 'react'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, Dialog, Field, Input, PageHeader, Select, Textarea, StateChip, patientOf } from '../components/ui.jsx'
import { Check, X } from 'lucide-react'

const READY = [['consent', 'Consent'], ['labs', 'Pre-op labs'], ['blood', 'Blood'], ['instruments', 'Instruments'], ['anesthesia', 'Anesthesia']]
const ROOM = { ready: 'Ready', 'in use': 'In use', cleaning: 'Cleaning', blocked: 'Blocked' }

export default function Surgery() {
  const { s, a, can } = useHospital()
  const manage = can('surgery.manage')
  const [ho, setHo] = useState(null)
  const [f, setF] = useState({ done: '', complications: '', instructions: '', team: 'Surgical ward team' })
  const [room, setRoom] = useState(null)
  const [rs, setRs] = useState({ status: 'ready', reason: '' })
  return (
    <>
      <PageHeader title="Surgery" sub="Today's schedule, readiness and post-operative handover." />
      <div className="grid lg:grid-cols-3 gap-3 mb-6">
        {s.rooms.map((r) => (
          <Card key={r.id} className={`border-2 ${r.status === 'blocked' ? '!border-alarm' : r.status === 'ready' ? '!border-sea' : '!border-hold'}`}>
            <div className="flex justify-between items-center">
              <h2 className="font-bold text-lg">{r.id}</h2>
              <span className="font-bold">{ROOM[r.status]}</span>
            </div>
            {r.reason && <p className="text-slate-soft">{r.reason}</p>}
            {manage && <Button variant="text" onClick={() => { setRoom(r); setRs({ status: r.status, reason: r.reason }) }}>Change status</Button>}
          </Card>
        ))}
      </div>
      <div className="space-y-4">
        {s.cases.map((c) => {
          const p = patientOf(s, c.patientId)
          const ready = Object.values(c.ready).every(Boolean)
          const rm = s.rooms.find((r) => r.id === c.room)
          return (
            <Card key={c.id}>
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold">{c.procedure}</h2>
                  <p className="text-slate-soft">{p?.name}, {c.room}, {c.start} to {c.end}</p>
                </div>
                <span className="font-bold">{c.handover ? 'Handed over' : ready && rm.status === 'ready' ? 'Ready to start' : 'Not ready'}</span>
              </div>
              {p?.allergies.length > 0 && <div className="my-3"><Callout tone="alarm">Allergies: {p.allergies.join(', ')}</Callout></div>}
              <ul className="flex flex-wrap gap-2 my-3">
                {READY.map(([k, l]) => (
                  <li key={k}>
                    <button disabled={!manage} onClick={() => a.toggleReady(c.id, k)} aria-pressed={c.ready[k]} className={`flex items-center gap-2 px-3 min-h-[40px] rounded-field border-2 font-medium ${c.ready[k] ? 'border-sea bg-[#E4F0F1]' : 'border-hold bg-[#FBF1DD]'}`}>
                      {c.ready[k] ? <Check size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />}{l}: {c.ready[k] ? 'ready' : 'missing'}
                    </button>
                  </li>
                ))}
              </ul>
              {rm.status !== 'ready' && !c.handover && <p className="text-hold mb-2">{c.room} is {rm.status}{rm.reason ? `: ${rm.reason}` : ''}.</p>}
              {manage && !c.handover && <Button variant="secondary" onClick={() => { setHo(c); setF({ done: '', complications: '', instructions: '', team: 'Surgical ward team' }) }}>Record post-operative handover</Button>}
              {c.handover && <p className="text-[15px]">Handed to {c.handover.team} by {c.handover.by}.</p>}
            </Card>
          )
        })}
      </div>

      <Dialog open={!!ho} onClose={() => setHo(null)} title="Post-operative handover">
        <div className="space-y-3">
          <Field label="Procedure done"><Input value={f.done} onChange={(e) => setF({ ...f, done: e.target.value })} /></Field>
          <Field label="Complications"><Input value={f.complications} onChange={(e) => setF({ ...f, complications: e.target.value })} /></Field>
          <Field label="Instructions"><Textarea value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
          <Field label="Receiving team"><Input value={f.team} onChange={(e) => setF({ ...f, team: e.target.value })} /></Field>
        </div>
        <div className="flex gap-2 mt-4">
          <Button disabled={!f.done || !f.instructions} onClick={() => { a.postOp(ho.id, f); setHo(null); a.toast('Handover recorded in the patient file') }}>Record handover</Button>
          <Button variant="text" onClick={() => setHo(null)}>Cancel</Button>
        </div>
      </Dialog>

      <Dialog open={!!room} onClose={() => setRoom(null)} title={`Room ${room?.id}`}>
        <div className="space-y-3">
          <Field label="Status"><Select value={rs.status} onChange={(e) => setRs({ ...rs, status: e.target.value })}>{Object.entries(ROOM).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          {rs.status === 'blocked' && <Field label="Reason (required)"><Input value={rs.reason} onChange={(e) => setRs({ ...rs, reason: e.target.value })} /></Field>}
        </div>
        <div className="flex gap-2 mt-4">
          <Button disabled={rs.status === 'blocked' && !rs.reason} onClick={() => { a.setRoom(room.id, rs.status, rs.status === 'blocked' ? rs.reason : ''); setRoom(null) }}>Save status</Button>
          <Button variant="text" onClick={() => setRoom(null)}>Cancel</Button>
        </div>
      </Dialog>
    </>
  )
}
