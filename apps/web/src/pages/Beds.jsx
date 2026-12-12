import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { patch, post } from '../lib/api.js'
import { Button, Check2, Dialog, Field, Loaded, PageHeader, Select } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

const STATUS = { free: 'Free', occupied: 'Occupied', cleaning: 'Cleaning', reserved: 'Reserved', blocked: 'Blocked' }
const TILE = {
  free: 'border-sea bg-paper', occupied: 'border-slate bg-[#EAF0F0]', cleaning: 'border-hold bg-[#FBF1DD]',
  reserved: 'border-stale bg-paper border-dashed', blocked: 'border-alarm bg-[#FBE9E7]',
}
const CHECKS = [['summary', 'Discharge summary written'], ['rx', 'Prescriptions released'], ['follow', 'Follow-up booked']]

export default function Beds() {
  const { can } = useApp()
  const q = useQuery('/beds/board', { every: 5000 })
  const manage = can('admission_encounter_bed:propose')
  const canDischarge = can('admission_encounter_bed:supersede')
  const [moving, setMoving] = useState(null)
  const [to, setTo] = useState('')
  const [leaving, setLeaving] = useState(null)
  const [checks, setChecks] = useState({})
  const [run, busy] = useAction()
  const after = async () => { setMoving(null); setLeaving(null); await q.reload() }
  const setStatus = (bed, status, done) => run(() => patch(`/beds/${bed.bed_id}`, { status }), { done, then: after })

  return (
    <>
      <PageHeader title="Beds" sub="Live for this hospital." />
      <Loaded q={q}>
        {({ wards, beds }) => (
          <div className="space-y-6">
            {wards.map((w) => {
              const list = beds.filter((b) => b.ward_id === w.ward_id)
              return (
                <section key={w.ward_id} aria-labelledby={w.ward_id}>
                  <h2 id={w.ward_id} className="text-lg font-bold mb-2">{w.name} <span className="text-slate-soft font-normal text-base">{list.filter((b) => b.status === 'free').length} of {list.length} free</span></h2>
                  <ul className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                    {list.map((b) => (
                      <li key={b.bed_id} className={`border-2 rounded-card p-3 ${TILE[b.status]}`} aria-label={`Bed ${b.bed_id}, ${STATUS[b.status]}`}>
                        <div className="flex justify-between items-baseline"><span className="font-bold font-mono">{b.bed_id}</span><span className="text-sm">{STATUS[b.status]}</span></div>
                        <div className="mt-1 min-h-[22px] font-medium">
                          {b.patient_id && <Link className="underline underline-offset-4" to={`/patients/${b.patient_id}`}>{b.patient_name}</Link>}
                        </div>
                        <div className="text-sm text-slate-soft min-h-[20px]">{b.admitted_at ? `Admitted ${ago(b.admitted_at)}${ago(b.admitted_at) === 'just now' ? '' : ' ago'}` : ''}</div>
                        {manage && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {b.status === 'occupied' && b.encounter_id && <Button variant="text" onClick={() => { setMoving(b); setTo('') }}>Move</Button>}
                            {b.status === 'occupied' && b.encounter_id && canDischarge && <Button variant="text" onClick={() => { setLeaving(b); setChecks({}) }}>Discharge</Button>}
                            {b.status === 'cleaning' && <Button variant="text" busy={busy} onClick={() => setStatus(b, 'free', `${b.bed_id} is ready`)}>Mark clean</Button>}
                            {b.status === 'free' && <Button variant="text" busy={busy} onClick={() => setStatus(b, 'reserved', `${b.bed_id} reserved`)}>Reserve</Button>}
                            {(b.status === 'reserved' || b.status === 'blocked') && <Button variant="text" busy={busy} onClick={() => setStatus(b, 'free', `${b.bed_id} released`)}>Release</Button>}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )
            })}
          </div>
        )}
      </Loaded>

      <Dialog open={!!moving} onClose={() => setMoving(null)} title={`Move patient from ${moving?.bed_id ?? ''}`}>
        <Field label="Move to bed">
          <Select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Choose a free bed</option>
            {q.data?.beds.filter((b) => b.status === 'free' || b.status === 'reserved').map((b) => (
              <option key={b.bed_id} value={b.bed_id}>{b.bed_id}, {q.data.wards.find((w) => w.ward_id === b.ward_id)?.name} ({STATUS[b.status]})</option>
            ))}
          </Select>
        </Field>
        <div className="flex gap-2 mt-4">
          <Button disabled={!to} busy={busy} onClick={() => run(() => post(`/beds/${moving.bed_id}/move`, { to_bed_id: to }), { done: 'Patient moved', then: after })}>Move patient</Button>
          <Button variant="text" onClick={() => setMoving(null)}>Cancel</Button>
        </div>
      </Dialog>

      <Dialog open={!!leaving} onClose={() => setLeaving(null)} title={`Discharge ${leaving?.patient_name ?? ''}`}>
        <div className="space-y-1">
          {CHECKS.map(([k, label]) => <Check2 key={k} label={label} checked={!!checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} />)}
        </div>
        <div className="flex gap-2 mt-4">
          <Button disabled={!CHECKS.every(([k]) => checks[k])} busy={busy} onClick={() => run(() => post(`/encounters/${leaving.encounter_id}/discharge`), { done: 'Discharged. The bed is now being cleaned.', then: after })}>Discharge patient</Button>
          <Button variant="text" onClick={() => setLeaving(null)}>Cancel</Button>
        </div>
      </Dialog>
    </>
  )
}
