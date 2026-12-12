import React, { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useApp, useAction, useQuery, ROLE_LABEL } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Allergies, Button, Card, Dialog, Field, Input, Loaded, PageHeader, Select, StateChip, Textarea, TrustEdge } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

const FILTERS = { all: 'All', note: 'Notes', result: 'Results', medication: 'Medications', care: 'Care events', referral: 'Referrals' }
const SEX = { female: 'Female', male: 'Male', unknown: 'Sex unknown' }

export default function PatientFile() {
  const { id } = useParams()
  const { can, user } = useApp()
  // Each load is audited as a file opening, so this screen does not poll.
  const q = useQuery(`/patients/${id}/record`, { every: 0 })
  const [filter, setFilter] = useState('all')
  const [fix, setFix] = useState(null)
  const [fixBody, setFixBody] = useState('')
  const [fixWhy, setFixWhy] = useState('')
  const [history, setHistory] = useState(null)
  const [run, busy] = useAction()

  return (
    <Loaded q={q}>
      {({ patient: p, entries }) => {
        const shown = entries.filter((e) => filter === 'all' || e.type === filter)
        return (
          <div className="grid xl:grid-cols-[1fr_320px] gap-6 items-start">
            <div className="min-w-0">
              <PageHeader big title={p.name}
                sub={`${SEX[p.sex] ?? p.sex}${p.birth_date ? `, born ${p.birth_date}` : ''}. ${p.mrn}.`}
                action={p.is_temporary ? <StateChip state="held" detail="Identity not confirmed" /> : undefined} />
              <div className="mb-4"><Allergies list={p.allergies} /></div>

              <div role="group" aria-label="Filter entries" className="flex flex-wrap gap-2 mb-4">
                {Object.entries(FILTERS).map(([k, label]) => (
                  <button type="button" key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={`px-3 min-h-[44px] rounded-field font-medium border-2 ${filter === k ? 'bg-sea text-white border-sea' : 'border-stale bg-paper'}`}>{label}</button>
                ))}
              </div>

              <div className="space-y-3">
                {!shown.length && <p className="text-slate-soft">Nothing here yet.</p>}
                {shown.map((e) => (
                  <article key={e.id} className="bg-paper rounded-card border border-mist p-4">
                    <TrustEdge state={e.state}>
                      <div className="flex flex-wrap justify-between gap-2">
                        <h2 className="font-bold text-[18px]">{e.title}</h2>
                        <StateChip state={e.state} detail={e.detail} />
                      </div>
                      {e.body && <p className="mt-1 max-w-[70ch] whitespace-pre-wrap">{e.body}</p>}
                      <p className="text-sm text-slate-soft mt-2">
                        {e.author}{e.author_role ? ` (${ROLE_LABEL[e.author_role] ?? e.author_role})` : ''}, <span className="font-mono">v{e.version}</span>, {fmtDateTime(e.at)}
                      </p>
                      {e.note_id && (
                        <div className="flex flex-wrap gap-2 mt-1">
                          <Button variant="text" onClick={() => setHistory(e)}>History</Button>
                          {can('clinical_record:propose') && (user.role === 'physician' || e.author_id === user.user_id) && (
                            <Button variant="text" onClick={() => { setFix(e); setFixBody(e.body); setFixWhy('') }}>Correct</Button>
                          )}
                        </div>
                      )}
                    </TrustEdge>
                  </article>
                ))}
              </div>

              {can('clinical_record:propose') && <AddEntry patientId={id} onAdded={q.reload} />}
            </div>

            <aside aria-label="Patient summary" className="space-y-4">
              <Card>
                <h2 className="font-bold mb-2">Summary</h2>
                <dl className="text-[15px] space-y-1">
                  <div><dt className="text-slate-soft inline">Phone: </dt><dd className="inline">{p.phone || 'Not recorded'}</dd></div>
                  <div><dt className="text-slate-soft inline">Emergency contact: </dt><dd className="inline">{p.emergency_contact || 'Not recorded'}</dd></div>
                  <div><dt className="text-slate-soft inline">National ID: </dt><dd className="inline">{p.national_id_recorded ? 'Recorded' : 'Not recorded'}</dd></div>
                </dl>
                <div className="mt-3 flex flex-col">
                  {can('admission_encounter_bed:propose') && <QuickLink to={`/admission?patient=${id}`}>Admission</QuickLink>}
                  {can('lab_order:propose') && can('lab_order:read') && <QuickLink to={`/lab?patient=${id}`}>Order lab tests</QuickLink>}
                  {can('medication_request:propose') && <QuickLink to={`/pharmacy?patient=${id}`}>Request medication</QuickLink>}
                  {can('referral_packet:propose') && <QuickLink to={`/referrals?patient=${id}`}>Refer this patient</QuickLink>}
                </div>
              </Card>
              <p className="text-sm text-slate-soft">Opening this file was logged. You see only the parts your role may read.</p>
            </aside>

            <Dialog open={!!fix} onClose={() => setFix(null)} title="Correct this note">
              <p className="text-slate-soft mb-3">A correction creates a new version. The earlier version stays in the history.</p>
              <Field label="Corrected text"><Textarea value={fixBody} onChange={(e) => setFixBody(e.target.value)} /></Field>
              <Field className="mt-3" label="Reason for the correction"><Input value={fixWhy} onChange={(e) => setFixWhy(e.target.value)} /></Field>
              <div className="flex gap-2 mt-4">
                <Button busy={busy} disabled={!fixWhy.trim() || !fixBody.trim()} onClick={() => run(() => post(`/clinical/notes/${fix.note_id}/correct`, { content: fixBody, reason: fixWhy }), { done: 'Correction saved', then: async () => { setFix(null); await q.reload() } })}>Save correction</Button>
                <Button variant="text" onClick={() => setFix(null)}>Cancel</Button>
              </div>
            </Dialog>

            <Dialog open={!!history} onClose={() => setHistory(null)} title="History">
              <ol className="space-y-3">
                {history?.history.map((h) => (
                  <li key={h.version} className="border-l-2 border-mist pl-3">
                    <div className="font-bold">Version {h.version}, {h.by}, {fmtDateTime(h.at)}</div>
                    <div className="text-slate-soft text-sm">{h.reason}</div>
                    <div className="mt-1 whitespace-pre-wrap">{h.body}</div>
                  </li>
                ))}
              </ol>
              <Button className="mt-4" variant="secondary" onClick={() => setHistory(null)}>Close</Button>
            </Dialog>
          </div>
        )
      }}
    </Loaded>
  )
}

const QuickLink = ({ to, children }) => <Link className="text-sea underline underline-offset-4 font-bold min-h-[44px] flex items-center" to={to}>{children}</Link>

const KINDS = { note: 'Clinical note', observation: 'Vital sign or measurement', diagnosis: 'Diagnosis' }
const BLANK = { content: '', loinc_code: '8867-4', value: '', unit: 'beats/min', icd10_code: '', description: '' }
const VITALS = [['8867-4', 'Heart rate', 'beats/min'], ['85354-9', 'Blood pressure', 'mmHg'], ['2708-6', 'Oxygen saturation', '%'], ['8310-5', 'Temperature', 'C']]

function AddEntry({ patientId, onAdded }) {
  const [kind, setKind] = useState('note')
  const [f, setF] = useState(BLANK)
  const [run, busy] = useAction()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = (e) => {
    e.preventDefault()
    const body = { patient_id: patientId }
    const call =
      kind === 'note' ? () => post('/clinical/notes', { ...body, content: f.content })
      : kind === 'observation' ? () => post('/clinical/observations', { ...body, loinc_code: f.loinc_code, value: f.value, unit: f.unit })
      : () => post('/clinical/diagnoses', { ...body, icd10_code: f.icd10_code, description: f.description })
    run(call, { done: 'Added to the file', then: async () => { setF(BLANK); await onAdded() } })
  }
  return (
    <Card className="mt-6">
      <h2 className="text-lg font-bold mb-3">Add to the file</h2>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Type"><Select value={kind} onChange={(e) => { setKind(e.target.value); setF(BLANK) }}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {kind === 'note' && <Field label="Note"><Textarea required value={f.content} onChange={set('content')} /></Field>}
        {kind === 'observation' && (
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Measurement">
              <Select value={f.loinc_code} onChange={(e) => setF({ ...f, loinc_code: e.target.value, unit: VITALS.find((v) => v[0] === e.target.value)[2] })}>
                {VITALS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </Select>
            </Field>
            <Field label={`Value (${f.unit})`}><Input required value={f.value} onChange={set('value')} /></Field>
          </div>
        )}
        {kind === 'diagnosis' && (
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="ICD-10 code"><Input required value={f.icd10_code} onChange={set('icd10_code')} /></Field>
            <Field label="Description"><Input required value={f.description} onChange={set('description')} /></Field>
          </div>
        )}
        <Button type="submit" busy={busy}>Add entry</Button>
      </form>
    </Card>
  )
}
