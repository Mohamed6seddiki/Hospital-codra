import React, { useState } from 'react'
import { useHospital } from '../lib/store.jsx'
import { Button, Card, Field, Input, PageHeader, Select, patientOf } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

export default function Emergency() {
  const { s, a, config } = useHospital()
  const triageLevels = config?.triage?.levels ?? []
  const services = config?.services?.services?.map((s) => s.name) ?? []
  const [f, setF] = useState({ patientId: '1031', complaint: '', triage: 3, service: services[0] ?? 'Medicine' })
  const list = [...s.emergency].sort((x, y) => x.triage - y.triage || new Date(x.arrived) - new Date(y.arrived))
  return (
    <>
      <PageHeader title="Emergency" sub="Intake and triage. Triage level is how urgent. Destination is where the patient is seen. They are separate." />
      <div className="grid xl:grid-cols-[1fr_360px] gap-5">
        <div className="bg-paper rounded-card border border-mist overflow-x-auto h-fit">
          <table className="tbl">
            <thead><tr><th>Triage</th><th>Patient</th><th>Complaint</th><th>Destination</th><th>Waiting</th><th>Status</th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id}>
                  <td className="font-bold">{e.triage}, {triageLevels.find((t) => t.level === e.triage)?.label ?? ''}</td>
                  <td>{patientOf(s, e.patientId)?.name}</td><td>{e.complaint}</td><td>{e.service}</td><td>{ago(e.arrived)}</td>
                  <td><Select aria-label="Status" value={e.status} onChange={(ev) => a.emergencyStatus(e.id, ev.target.value)}><option>Waiting</option><option>Under examination</option><option>Admitted</option><option>Transferred</option><option>Discharged</option></Select></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Card>
          <h2 className="font-bold mb-3">New arrival</h2>
          <div className="space-y-3">
            <Field label="Patient"><Select value={f.patientId} onChange={(e) => setF({ ...f, patientId: e.target.value })}>{s.patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Main complaint"><Input value={f.complaint} onChange={(e) => setF({ ...f, complaint: e.target.value })} /></Field>
            <Field label="Triage level" hint="Configurable per hospital. Default scale shown."><Select value={f.triage} onChange={(e) => setF({ ...f, triage: Number(e.target.value) })}>{triageLevels.map((t) => <option key={t.level} value={t.level}>{t.level}, {t.label}</option>)}</Select></Field>
            <Field label="Destination"><Select value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })}>{services.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Button disabled={!f.complaint} onClick={() => { a.emergencyIntake(f); setF({ ...f, complaint: '' }); a.toast('Arrival recorded') }}>Record arrival</Button>
          </div>
        </Card>
      </div>
    </>
  )
}
