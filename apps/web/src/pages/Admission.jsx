import React, { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { api, post } from '../lib/api.js'
import { Allergies, Button, Callout, Card, Field, Input, PageHeader, PatientSelect, Select } from '../components/ui.jsx'

const BLANK = { name: '', birth_date: '', sex: 'female', phone: '', emergency_contact: '', national_id: '', allergies: '' }

export default function Admission() {
  const { can } = useApp()
  const [params] = useSearchParams()
  const prefill = useLocation().state?.prefill
  const [selected, setSelected] = useState(params.get('patient') ?? '')
  const [version, setVersion] = useState(0)

  return (
    <>
      <PageHeader title="Admission" sub="Find the patient first. Register only if there is no match." />
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-4">
          <Find onSelect={setSelected} />
          {can('patient_demographics:propose') && (
            <Register prefill={prefill} onDone={(id) => { setSelected(id); setVersion((v) => v + 1) }} onExisting={setSelected} />
          )}
        </div>
        {can('admission_encounter_bed:propose') && <Admit key={version} patientId={selected} onSelect={setSelected} />}
      </div>
    </>
  )
}

function Find({ onSelect }) {
  const [term, setTerm] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250)
    return () => clearTimeout(t)
  }, [term])
  const q = useQuery(debounced.length >= 2 ? `/patients/find?q=${encodeURIComponent(debounced)}` : null, { every: 0 })

  return (
    <Card>
      <Field label="Find patient" hint="Name, record number, phone or national ID. At least 2 characters. Opening a file is logged.">
        <Input type="search" value={term} onChange={(e) => setTerm(e.target.value)} />
      </Field>
      {q.error && <p className="text-alarm mt-2">{q.error.message}</p>}
      {q.data && (
        <ul className="mt-3 divide-y divide-mist">
          {q.data.patients.length === 0 && <li className="py-3 text-slate-soft">No match. You can register a new patient.</li>}
          {q.data.patients.map((p) => (
            <li key={p.patient_id} className="py-3 flex items-center justify-between gap-3">
              <div>
                <div className="font-bold">{p.initials}{p.birth_year ? ` born ${p.birth_year}` : ''}</div>
                <div className="text-sm text-slate-soft font-mono">{p.mrn}</div>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => onSelect(p.patient_id)}>Select</Button>
                <Link className="inline-flex items-center min-h-[44px] px-2 text-sea underline underline-offset-4 font-bold" to={`/patients/${p.patient_id}`}>Open file</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function Register({ prefill, onDone, onExisting }) {
  const [open, setOpen] = useState(Boolean(prefill))
  const [f, setF] = useState({ ...BLANK, ...prefill })
  const [matches, setMatches] = useState(null)
  const [run, busy] = useAction()
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setMatches(null) }

  const create = async () => {
    const r = await post('/patients', {
      ...f,
      birth_date: f.birth_date || null,
      national_id: f.national_id || null,
      allergies: f.allergies.split(',').map((s) => s.trim()).filter(Boolean),
    })
    onDone(r.patientId)
    setF(BLANK)
    setMatches(null)
    setOpen(false)
    return true
  }
  const registerAnyway = () => run(create, { done: 'Patient registered' })

  // Look for the same person first; only register straight away when nothing matches.
  const submit = (e) => {
    e.preventDefault()
    run(async () => {
      const found = await api(`/patients/find?q=${encodeURIComponent(f.name.trim())}`)
      if (found.patients.length) { setMatches(found.patients); return false }
      return create()
    }, { done: (created) => (created ? 'Patient registered' : null) })
  }

  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Register new patient</Button>
  return (
    <Card>
      <h2 className="text-lg font-bold mb-3">Register new patient</h2>
      <form onSubmit={submit}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Full name"><Input required value={f.name} onChange={set('name')} /></Field>
          <Field label="Date of birth"><Input required type="date" max={new Date().toISOString().slice(0, 10)} value={f.birth_date} onChange={set('birth_date')} /></Field>
          <Field label="Sex"><Select value={f.sex} onChange={set('sex')}><option value="female">Female</option><option value="male">Male</option><option value="unknown">Unknown</option></Select></Field>
          <Field label="National ID (optional)"><Input value={f.national_id} onChange={set('national_id')} /></Field>
          <Field label="Phone (optional)"><Input type="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Emergency contact (optional)"><Input value={f.emergency_contact} onChange={set('emergency_contact')} /></Field>
          <Field label="Allergies (optional)" hint="Separate with commas." className="sm:col-span-2"><Input value={f.allergies} onChange={set('allergies')} /></Field>
        </div>
        {matches && (
          <div className="mt-4"><Callout tone="hold">
            <p className="font-bold">Possible duplicate</p>
            {matches.map((m) => (
              <p key={m.patient_id} className="flex flex-wrap items-center gap-2">
                {m.initials}{m.birth_year ? ` born ${m.birth_year}` : ''}, <span className="font-mono">{m.mrn}</span>
                <Button variant="text" onClick={() => { onExisting(m.patient_id); setMatches(null); setOpen(false) }}>This is the same person</Button>
              </p>
            ))}
            <Button variant="secondary" className="mt-2" busy={busy} onClick={registerAnyway}>Different person, register anyway</Button>
          </Callout></div>
        )}
        <div className="flex gap-2 mt-4">
          <Button type="submit" busy={busy}>Register patient</Button>
          <Button variant="text" onClick={() => { setOpen(false); setMatches(null) }}>Cancel</Button>
        </div>
      </form>
    </Card>
  )
}

function Admit({ patientId, onSelect }) {
  const board = useQuery('/beds/board')
  const staff = useQuery('/staff', { every: 0 })
  const chosen = useQuery(patientId ? `/patients/options?id=${encodeURIComponent(patientId)}` : null, { every: 0 })
  const [f, setF] = useState({ ward_id: '', bed_id: '', attending_id: '' })
  const [admitted, setAdmitted] = useState(null)
  const [run, busy] = useAction()
  const patient = chosen.data?.patients.find((p) => p.patient_id === patientId)
  const beds = board.data?.beds ?? []
  const free = beds.filter((b) => b.ward_id === f.ward_id && (b.status === 'free' || b.status === 'reserved'))
  const current = beds.find((b) => b.patient_id === patientId)

  const submit = (e) => {
    e.preventDefault()
    run(() => post('/encounters', { patient_id: patientId, ...f }), {
      done: 'Admission recorded',
      then: async (r) => { setAdmitted(r.bedId); setF({ ward_id: '', bed_id: '', attending_id: '' }); await board.reload() },
    })
  }

  return (
    <Card>
      <h2 className="text-lg font-bold mb-3">Record admission</h2>
      <form onSubmit={submit} className="space-y-3">
        <PatientSelect key={patientId} value={patientId} onChange={(id) => { onSelect(id); setAdmitted(null) }} />
        <Allergies list={patient?.allergies} />
        {current ? (
          <Callout tone={admitted ? 'ok' : 'info'}>Admitted, bed <strong className="font-mono">{current.bed_id}</strong>. <Link className="underline font-bold" to="/beds">Open the bed board</Link></Callout>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Ward">
                <Select required value={f.ward_id} onChange={(e) => setF({ ...f, ward_id: e.target.value, bed_id: '' })}>
                  <option value="">Choose a ward</option>
                  {board.data?.wards.map((w) => <option key={w.ward_id} value={w.ward_id}>{w.name}</option>)}
                </Select>
              </Field>
              <Field label="Bed" hint={f.ward_id && !free.length ? 'No beds free here. Check another ward or request a transfer.' : undefined}>
                <Select required value={f.bed_id} onChange={(e) => setF({ ...f, bed_id: e.target.value })}>
                  <option value="">Choose a bed</option>
                  {free.map((b) => <option key={b.bed_id} value={b.bed_id}>{b.bed_id}{b.status === 'reserved' ? ' (reserved)' : ''}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Responsible doctor">
              <Select required value={f.attending_id} onChange={(e) => setF({ ...f, attending_id: e.target.value })}>
                <option value="">Choose a doctor</option>
                {staff.data?.physicians.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}
              </Select>
            </Field>
            <Button type="submit" busy={busy} disabled={!patientId}>Record admission</Button>
          </>
        )}
      </form>
    </Card>
  )
}
