import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Button, Card, Dialog, Field, Input, Loaded, PageHeader, Select, Table } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

const TRIAGE = { red: 'Red: resuscitation', yellow: 'Yellow: urgent', green: 'Green: semi-urgent', blue: 'Blue: non-urgent' }
const BLANK = { sex: 'unknown', approx_age_or_notes: '', triage_level: 'yellow' }

export default function Emergency() {
  const { can } = useApp()
  const q = useQuery('/emergency/list')
  const [f, setF] = useState(BLANK)
  const [link, setLink] = useState(null)
  const [id, setId] = useState({ national_id: '', dob: '' })
  const [run, busy] = useAction()

  const intake = (e) => {
    e.preventDefault()
    run(() => post('/emergency/intake', f), { done: 'Patient taken in', then: async () => { setF(BLANK); await q.reload() } })
  }
  const submitLink = (e) => {
    e.preventDefault()
    run(() => post(`/emergency/${link.patient_id}/link`, { national_id: id.national_id, dob: id.dob || undefined }), {
      done: 'Link proposed. Admissions must confirm it.',
      then: () => setLink(null),
    })
  }

  return (
    <>
      <PageHeader title="Emergency" sub="Take in first, identify later. Three fields are enough." />
      <div className="grid xl:grid-cols-[1fr_340px] gap-5 items-start">
        <Loaded q={q}>
          {({ patients }) => (
            <Table label="Emergency patients" head={['Patient', 'Triage', 'Notes', 'Arrived', '']} empty="No emergency patients yet.">
              {patients.map((p) => (
                <tr key={p.patient_id}>
                  <td><Link className="font-mono text-sea underline underline-offset-4" to={`/patients/${p.patient_id}`}>{p.mrn}</Link><div className="text-sm text-slate-soft">{p.sex}</div></td>
                  <td className={`font-bold ${p.triage === 'red' ? 'text-alarm' : ''}`}>{TRIAGE[p.triage] ?? p.triage}</td>
                  <td>{p.notes}</td>
                  <td className="whitespace-nowrap">{ago(p.at)}</td>
                  <td className="whitespace-nowrap">
                    {!p.admitted && can('admission_encounter_bed:propose') && <Link className="inline-flex items-center min-h-[44px] px-2 text-sea underline underline-offset-4 font-bold" to={`/admission?patient=${p.patient_id}`}>Admit</Link>}
                    {p.admitted && <span className="text-slate-soft">Admitted</span>}
                    {can('identity_links:propose') && <Button variant="text" onClick={() => { setLink(p); setId({ national_id: '', dob: '' }) }}>Identify</Button>}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Loaded>
        {can('patient_demographics:propose') && (
          <Card>
            <h2 className="text-lg font-bold mb-3">New arrival</h2>
            <form onSubmit={intake} className="space-y-3">
              <Field label="Sex"><Select value={f.sex} onChange={(e) => setF({ ...f, sex: e.target.value })}><option value="unknown">Unknown</option><option value="female">Female</option><option value="male">Male</option></Select></Field>
              <Field label="Approximate age and what you see"><Input required value={f.approx_age_or_notes} onChange={(e) => setF({ ...f, approx_age_or_notes: e.target.value })} /></Field>
              <Field label="Triage"><Select value={f.triage_level} onChange={(e) => setF({ ...f, triage_level: e.target.value })}>{Object.entries(TRIAGE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <Button type="submit" busy={busy}>Take in patient</Button>
            </form>
          </Card>
        )}
      </div>
      <Dialog open={!!link} onClose={() => setLink(null)} title={`Identify ${link?.mrn ?? ''}`}>
        <p className="text-slate-soft mb-3">This proposes a link. Records are never merged automatically.</p>
        <form onSubmit={submitLink} className="space-y-3">
          <Field label="National ID"><Input required value={id.national_id} onChange={(e) => setId({ ...id, national_id: e.target.value })} /></Field>
          <Field label="Date of birth (optional)"><Input type="date" value={id.dob} onChange={(e) => setId({ ...id, dob: e.target.value })} /></Field>
          <div className="flex gap-2"><Button type="submit" busy={busy}>Propose link</Button><Button variant="text" onClick={() => setLink(null)}>Cancel</Button></div>
        </form>
      </Dialog>
    </>
  )
}
