import React, { useState } from 'react'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Button, Card, Check2, Dialog, Field, Input, Loaded, PageHeader, PatientSelect, Select, Table, Textarea } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

const READINESS = [['consent', 'Consent signed'], ['labs', 'Pre-operative labs checked'], ['blood', 'Blood available'], ['instruments', 'Instruments ready'], ['anesthesia', 'Anesthesia review done']]
const STATUS = { scheduled: 'Not ready', ready: 'Ready', completed: 'Completed' }
const ROOMS = ['OR1', 'OR2', 'OR3']

export default function Surgery() {
  const { can } = useApp()
  const q = useQuery('/surgery/list', { every: 5000 })
  const write = can('radiology_surgery_report:propose')
  const [f, setF] = useState({ patient_id: '', procedure_name: '', or_room: 'OR1', scheduled_at: '' })
  const [ready, setReady] = useState(null)
  const [checks, setChecks] = useState({})
  const [handover, setHandover] = useState(null)
  const [h, setH] = useState({ outcome: '', handover_notes: '', receiving_unit: '' })
  const [run, busy] = useAction()

  const schedule = (e) => {
    e.preventDefault()
    run(() => post('/surgery/schedules', f), {
      done: 'Procedure scheduled',
      then: async () => { setF({ ...f, patient_id: '', procedure_name: '', scheduled_at: '' }); await q.reload() },
    })
  }

  return (
    <>
      <PageHeader title="Surgery" sub="Schedule, readiness checklist and post-operative handover." />
      <div className="space-y-5">
        <Loaded q={q}>
          {({ procedures }) => (
            <Table label="Procedures" head={['When', 'Room', 'Procedure', 'Patient', 'State', '']} empty="No procedures scheduled.">
              {procedures.map((p) => (
                <tr key={p.procedure_id}>
                  <td className="whitespace-nowrap">{fmtDateTime(p.scheduled_at)}</td>
                  <td>{p.or_room}</td>
                  <td className="font-medium">{p.procedure_name}{p.handover && <div className="text-sm text-slate-soft font-normal">{p.handover.outcome}. {p.handover.notes}</div>}</td>
                  <td>{p.patient_name}</td>
                  <td className={p.status === 'scheduled' ? 'text-hold font-bold' : ''}>{STATUS[p.status] ?? p.status}</td>
                  <td className="whitespace-nowrap">
                    {write && p.status === 'scheduled' && <Button variant="secondary" onClick={() => { setReady(p); setChecks({}) }}>Confirm readiness</Button>}
                    {write && p.status === 'ready' && <Button variant="secondary" onClick={() => { setHandover(p); setH({ outcome: '', handover_notes: '', receiving_unit: '' }) }}>Hand over</Button>}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Loaded>
        {write && (
          <Card className="max-w-2xl">
            <h2 className="text-lg font-bold mb-3">Schedule a procedure</h2>
            <form onSubmit={schedule} className="grid sm:grid-cols-2 gap-3">
              <PatientSelect value={f.patient_id} onChange={(patient_id) => setF({ ...f, patient_id })} />
              <Field label="Procedure"><Input required value={f.procedure_name} onChange={(e) => setF({ ...f, procedure_name: e.target.value })} /></Field>
              <Field label="Room"><Select value={f.or_room} onChange={(e) => setF({ ...f, or_room: e.target.value })}>{ROOMS.map((r) => <option key={r}>{r}</option>)}</Select></Field>
              <Field label="Date and time"><Input required type="datetime-local" value={f.scheduled_at} onChange={(e) => setF({ ...f, scheduled_at: e.target.value })} /></Field>
              <div><Button type="submit" busy={busy} disabled={!f.patient_id}>Schedule</Button></div>
            </form>
          </Card>
        )}
      </div>

      <Dialog open={!!ready} onClose={() => setReady(null)} title={`Readiness: ${ready?.procedure_name ?? ''}`}>
        {READINESS.map(([k, label]) => <Check2 key={k} label={label} checked={!!checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} />)}
        <div className="flex gap-2 mt-4">
          <Button busy={busy} disabled={!READINESS.every(([k]) => checks[k])} onClick={() => run(() => post(`/surgery/${ready.procedure_id}/ready`, { checklist: checks }), { done: 'Theatre ready', then: async () => { setReady(null); await q.reload() } })}>Confirm ready</Button>
          <Button variant="text" onClick={() => setReady(null)}>Cancel</Button>
        </div>
      </Dialog>

      <Dialog open={!!handover} onClose={() => setHandover(null)} title={`Post-operative handover: ${handover?.procedure_name ?? ''}`}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => post('/surgery/handover', { procedure_id: handover.procedure_id, ...h }), { done: 'Handover recorded', then: async () => { setHandover(null); await q.reload() } }) }}>
          <Field label="Outcome, including complications"><Input required value={h.outcome} onChange={(e) => setH({ ...h, outcome: e.target.value })} /></Field>
          <Field label="Instructions"><Textarea required value={h.handover_notes} onChange={(e) => setH({ ...h, handover_notes: e.target.value })} /></Field>
          <Field label="Receiving team"><Input required value={h.receiving_unit} onChange={(e) => setH({ ...h, receiving_unit: e.target.value })} /></Field>
          <div className="flex gap-2"><Button type="submit" busy={busy}>Record handover</Button><Button variant="text" onClick={() => setHandover(null)}>Cancel</Button></div>
        </form>
      </Dialog>
    </>
  )
}
