import React, { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { useHospital } from '../lib/store.jsx'
import { AccessDenied, Button, Callout, Card, Dialog, Field, Input, PageHeader, ProvenanceLine, Select, StateChip, Textarea, TrustEdge, patientOf } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

const FILTERS = {
  all: () => true,
  notes: (e) => ['note', 'vitals', 'allergy', 'local'].includes(e.type),
  results: (e) => ['lab', 'imaging'].includes(e.type),
  referrals: (e) => e.type === 'referral',
  care: (e) => ['care', 'handover', 'identity'].includes(e.type),
  medications: (e) => e.type === 'medication',
}
const FILTER_LABEL = { all: 'All', notes: 'Notes', results: 'Results', referrals: 'Referrals', care: 'Care events', medications: 'Medications' }

export default function PatientFile() {
  const { id } = useParams()
  const { s, a, can, user, ds } = useHospital()
  const [filter, setFilter] = useState('all')
  const [fix, setFix] = useState(null)
  const [fixBody, setFixBody] = useState('')
  const [fixWhy, setFixWhy] = useState('')
  const [hist, setHist] = useState(null)
  const [nf, setNf] = useState({ type: 'note', title: '', body: '', local: false })
  const allowed = can('patient.read')
  const p = patientOf(s, id)

  useEffect(() => { if (allowed && p) a.openPatient(id) }, [id])
  if (!allowed) return <AccessDenied onMount={() => a.deny(`Patient ${id}`)} />
  if (!p) return <Callout tone="alarm">No patient with this ID.</Callout>

  const entries = s.entries.filter((e) => e.patientId === id && FILTERS[filter](e))
  const recent = s.entries.filter((e) => e.patientId === id).slice(0, 3)
  const canFix = (e) => e.origin === s.siteId && (can('patient.write') || e.author === user.name)
  const types = can('patient.write')
    ? [['note', 'Clinical note'], ['diagnosis', 'Diagnosis']]
    : [['vitals', 'Vital signs'], ['medication', 'Medication given'], ['handover', 'Nursing handover']]

  return (
    <div className="grid xl:grid-cols-[1fr_320px] gap-6">
      <div className="min-w-0">
        <PageHeader big title={p.name} sub={`${p.sex}, born ${p.dob}. Patient ${p.id}.`} action={<StateChip state={p.identity.startsWith('Identity under') ? 'disputed' : 'final'} detail={p.identity} />} />
        {p.allergies.length > 0 && (
          <div className="mb-4"><Callout tone="alarm"><span className="flex items-center gap-2 font-bold"><AlertTriangle size={18} aria-hidden="true" /> Allergies: {p.allergies.join(', ')}</span></Callout></div>
        )}

        <div role="tablist" aria-label="Filter entries" className="flex flex-wrap gap-2 mb-4">
          {Object.keys(FILTERS).map((k) => (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`px-3 min-h-[40px] rounded-field font-medium border-2 ${filter === k ? 'bg-sea text-white border-sea' : 'border-stale bg-paper'}`}>{FILTER_LABEL[k]}</button>
          ))}
        </div>

        <div className="space-y-3">
          {entries.length === 0 && <p className="text-slate-soft">No entries of this type yet.</p>}
          {entries.map((e) => {
            const v = ds(e)
            return (
              <article key={e.id} className="bg-paper rounded-card border border-mist p-4">
                <TrustEdge state={v.state}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <h2 className="font-bold text-[18px]">{e.title}</h2>
                    <StateChip state={v.state} detail={v.detail} />
                  </div>
                  <p className="mt-1 max-w-[70ch]">{e.body}</p>
                  <ProvenanceLine e={e} hospitals={s.hospitals} />
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <Button variant="text" className="!min-h-[40px]" onClick={() => setHist(e)}>History</Button>
                    {['note', 'vitals', 'diagnosis', 'local', 'care'].includes(e.type) && (
                      canFix(e)
                        ? <Button variant="text" className="!min-h-[40px]" onClick={() => { setFix(e); setFixBody(e.body); setFixWhy('') }}>Correct</Button>
                        : <span className="text-sm text-slate-soft">{e.origin !== s.siteId ? `Only ${s.hospitals.find((h) => h.id === e.origin)?.name} can correct this.` : 'Only the treating doctor can correct this.'}</span>
                    )}
                  </div>
                </TrustEdge>
              </article>
            )
          })}
        </div>

        {(can('patient.write') || can('patient.vitals')) && (
          <Card className="mt-6">
            <h2 className="text-lg font-bold mb-3">Add to the file</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Type"><Select value={nf.type} onChange={(e) => setNf({ ...nf, type: e.target.value })}>{types.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
              <Field label="Title"><Input value={nf.title} onChange={(e) => setNf({ ...nf, title: e.target.value })} /></Field>
              <Field label="Details" className="sm:col-span-2"><Textarea value={nf.body} onChange={(e) => setNf({ ...nf, body: e.target.value })} /></Field>
            </div>
            <label className="flex items-center gap-3 min-h-[44px] mt-2">
              <input type="checkbox" className="w-5 h-5 accent-[#0B5A63]" checked={nf.local} onChange={(e) => setNf({ ...nf, local: e.target.checked })} />
              Keep in this hospital only. It will not be shared.
            </label>
            <Button className="mt-2" disabled={!nf.title || !nf.body} onClick={() => { a.addEntry({ patientId: id, type: nf.local ? 'local' : nf.type, title: nf.title, body: nf.body, local: nf.local }); setNf({ ...nf, title: '', body: '' }) }}>
              {nf.local ? 'Save here' : 'Add entry'}
            </Button>
          </Card>
        )}
      </div>

      <aside aria-label="Patient summary" className="space-y-4">
        <Card>
          <h2 className="font-bold mb-2">Summary</h2>
          <dl className="text-[15px] space-y-1">
            <div><dt className="text-slate-soft inline">Contact: </dt><dd className="inline">{p.phone}</dd></div>
            <div><dt className="text-slate-soft inline">Emergency contact: </dt><dd className="inline">{p.emergencyContact}</dd></div>
            <div><dt className="text-slate-soft inline">Record held at: </dt><dd className="inline">Hospital {p.home}</dd></div>
          </dl>
          <div className="mt-3 flex flex-col gap-1">
            {can('referral.create') && <Link className="text-sea underline underline-offset-4 font-bold min-h-[36px] flex items-center" to="/referrals">Refer this patient</Link>}
          </div>
        </Card>
        <Card>
          <h2 className="font-bold mb-2">Last 3 changes</h2>
          <ul className="space-y-3">
            {recent.map((e) => (
              <li key={e.id} className="text-[15px]"><span className="font-medium">{e.title}</span><br /><span className="text-slate-soft">{e.author}, Hospital {e.origin}, {fmtDateTime(e.at)}</span></li>
            ))}
          </ul>
        </Card>
        <p className="text-sm text-slate-soft">Opening this file was logged.</p>
      </aside>

      <Dialog open={!!fix} onClose={() => setFix(null)} title="Correct this entry">
        <p className="text-slate-soft mb-3">A correction creates a new version. The earlier version stays in the history.</p>
        <Field label="Corrected text"><Textarea value={fixBody} onChange={(e) => setFixBody(e.target.value)} /></Field>
        <Field className="mt-3" label="Reason for the correction"><Input value={fixWhy} onChange={(e) => setFixWhy(e.target.value)} /></Field>
        <div className="flex gap-2 mt-4">
          <Button disabled={!fixWhy || !fixBody} onClick={() => { a.correctEntry(fix.id, fixBody, fixWhy); setFix(null) }}>Save correction</Button>
          <Button variant="text" onClick={() => setFix(null)}>Cancel</Button>
        </div>
      </Dialog>

      <Dialog open={!!hist} onClose={() => setHist(null)} title="History">
        <ol className="space-y-3 max-h-[50vh] overflow-auto">
          {hist && [...hist.history].reverse().map((h) => (
            <li key={h.version} className="border-l-2 border-mist pl-3">
              <div className="font-bold">Version {h.version}, {h.by}, {fmtDateTime(h.at)}</div>
              <div className="text-slate-soft text-sm">{h.reason}</div>
              <div className="mt-1">{h.body}</div>
            </li>
          ))}
        </ol>
        <Button className="mt-4" variant="secondary" onClick={() => setHist(null)}>Close</Button>
      </Dialog>
    </div>
  )
}
