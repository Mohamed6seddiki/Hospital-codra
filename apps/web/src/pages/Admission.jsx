import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, Field, Input, PageHeader, Select, StateChip, Textarea } from '../components/ui.jsx'
import { initials } from '../lib/util.js'

export default function Admission() {
  const { s, a, can, agree } = useHospital()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [reg, setReg] = useState(false)
  const [form, setForm] = useState({ name: '', dob: '', sex: 'Female', phone: '', emergencyContact: '' })
  const [dup, setDup] = useState(null)
  const [adm, setAdm] = useState({ ward: 'Medicine', bedId: '', reason: '', team: 'Medicine team' })
  const [done, setDone] = useState(null)

  const term = q.trim().toLowerCase()
  const results = term
    ? s.patients.filter((p) => p.name.toLowerCase().includes(term) || p.id.includes(term) || p.phone.replace(/\s/g, '').includes(term.replace(/\s/g, '')))
    : []
  const wards = [...new Set(s.beds.map((b) => b.ward))]
  const freeBeds = s.beds.filter((b) => b.ward === adm.ward && b.status === 'free')
  const patient = s.patients.find((p) => p.id === sel)

  const tryRegister = () => {
    if (!form.name || !form.dob) return
    const n = form.name.trim().toLowerCase()
    const local = s.patients.find((p) => p.name.toLowerCase() === n)
    const peer = s.peerRecords.find((p) => p.name.toLowerCase() === n)
    if (local || peer) { setDup({ local, peer }); return }
    finish()
  }
  const finish = (peerId) => {
    const id = a.registerPatient(form)
    if (peerId) a.linkIdentity(id, peerId)
    setSel(id); setReg(false); setDup(null)
    a.toast('Patient registered')
  }

  return (
    <>
      <PageHeader title="Admission" sub="Find the patient first. Register only if there is no match." />
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="space-y-4">
          <Card>
            <Field label="Find patient" hint="Search by name, national ID, phone or patient ID. Opening a record is logged.">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="" aria-label="Find patient" />
            </Field>
            {term && (
              <ul className="mt-3 divide-y divide-mist">
                {results.length === 0 && <li className="py-3 text-slate-soft">No match. You can register a new patient.</li>}
                {results.map((p) => (
                  <li key={p.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold">{initials(p.name)} born {p.dob.slice(0, 4)}</div>
                      <div className="text-sm text-slate-soft font-mono">Patient {p.id}</div>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => { setSel(p.id); a.audit({ action: 'patient.select', target: `Patient ${p.id}` }) }}>Select</Button>
                      {can('patient.read') && <Link className="inline-flex items-center min-h-[44px] px-2 text-sea underline underline-offset-4 font-bold" to={`/patients/${p.id}`}>Open file</Link>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3"><Button variant="text" onClick={() => setReg(true)}>Register new patient</Button></div>
          </Card>

          {reg && (
            <Card>
              <h2 className="text-lg font-bold mb-3">Register new patient</h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Full name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                <Field label="Date of birth"><Input type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} /></Field>
                <Field label="Sex"><Select value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value })}><option>Female</option><option>Male</option></Select></Field>
                <Field label="Phone (optional)"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
                <Field label="Emergency contact (optional)" className="sm:col-span-2"><Input value={form.emergencyContact} onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })} /></Field>
              </div>
              {dup && (
                <div className="mt-4"><Callout tone="hold">
                  <p className="font-bold">Possible duplicate</p>
                  {dup.local && <p>Hospital A already has {initials(dup.local.name)} born {dup.local.dob.slice(0, 4)} (Patient {dup.local.id}). Matching: name.</p>}
                  {dup.peer && <p>A peer hospital has a similar record: {initials(dup.peer.name)}, {dup.peer.origin === 'B' ? 'Hospital B' : dup.peer.origin}, record {dup.peer.id}. {agree ? 'Link after verification.' : 'Peers are not reachable. Linking will be held until they confirm.'}</p>}
                  <div className="flex flex-wrap gap-2 mt-3">
                    {dup.local && <Button onClick={() => { setSel(dup.local.id); setReg(false); setDup(null) }}>This is the same person</Button>}
                    {!dup.local && dup.peer && <Button onClick={() => finish(dup.peer.id)}>This is the same person</Button>}
                    <Button variant="secondary" onClick={() => finish()}>Different person</Button>
                  </div>
                </Callout></div>
              )}
              <div className="flex gap-2 mt-4">
                <Button onClick={tryRegister} disabled={!form.name || !form.dob}>Register patient</Button>
                <Button variant="text" onClick={() => { setReg(false); setDup(null) }}>Cancel</Button>
              </div>
            </Card>
          )}
        </div>

        <Card>
          <h2 className="text-lg font-bold mb-3">Record admission</h2>
          {!patient ? (
            <p className="text-slate-soft">Select a patient to record an admission.</p>
          ) : (
            <div className="space-y-3">
              <p className="text-[18px] font-bold">{patient.name} <span className="font-mono text-sm text-slate-soft">Patient {patient.id}</span></p>
              {patient.allergies.length > 0 && <Callout tone="alarm">Allergies: {patient.allergies.join(', ')}</Callout>}
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Ward"><Select value={adm.ward} onChange={(e) => setAdm({ ...adm, ward: e.target.value, bedId: '', team: `${e.target.value} team` })}>{wards.map((w) => <option key={w}>{w}</option>)}</Select></Field>
                <Field label="Bed" hint={freeBeds.length ? '' : `No beds free in ${adm.ward}. Check another ward or request a transfer.`}>
                  <Select value={adm.bedId} onChange={(e) => setAdm({ ...adm, bedId: e.target.value })}><option value="">Choose a bed</option>{freeBeds.map((b) => <option key={b.id}>{b.id}</option>)}</Select>
                </Field>
              </div>
              <Field label="Responsible team"><Input value={adm.team} onChange={(e) => setAdm({ ...adm, team: e.target.value })} /></Field>
              <Field label="Reason for admission"><Textarea value={adm.reason} onChange={(e) => setAdm({ ...adm, reason: e.target.value })} /></Field>
              <div className="flex flex-wrap gap-2 items-center">
                <Button disabled={!adm.bedId || !adm.reason} onClick={() => { const id = a.admit({ patientId: patient.id, ...adm }); setDone(id); a.toast('Admission recorded') }}>Record admission</Button>
                <Button variant="secondary" disabled={!done} onClick={() => a.handOver(patient.id, adm.team)}>Hand over to {adm.team}</Button>
              </div>
              {done && (() => { const e = s.entries.find((x) => x.id === done); return e ? <StateChip state={e.state} detail={e.detail} /> : null })()}
            </div>
          )}
        </Card>
      </div>
    </>
  )
}
