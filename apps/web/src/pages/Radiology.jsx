import React, { useState } from 'react'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, Field, Input, PageHeader, Select, Textarea, patientOf } from '../components/ui.jsx'

export default function Radiology() {
  const { s, a, can, config } = useHospital()
  const manage = can('rad.manage')
  const orderer = can('rad.order')
  const examCatalog = config?.catalogs?.exams?.map((e) => e.name) ?? []
  const radSteps = config?.catalogs?.workflowSteps?.radiology ?? []
  const [sel, setSel] = useState(s.radReqs[0]?.id)
  const [when, setWhen] = useState('Today 16:00')
  const [report, setReport] = useState('')
  const [nw, setNw] = useState({ patientId: '1024', exam: examCatalog[0] ?? '' })
  const r = s.radReqs.find((x) => x.id === sel)
  return (
    <>
      <PageHeader title="Radiology" sub="Requests, scheduling and reports. Reports are text first; images open as a link and never download on their own." />
      <div className="grid xl:grid-cols-[1fr_380px] gap-5">
        <div className="bg-paper rounded-card border border-mist overflow-x-auto h-fit">
          <table className="tbl">
            <thead><tr><th>Request</th><th>Patient</th><th>Exam</th><th>Status</th><th>When</th><th><span className="sr-only">Open</span></th></tr></thead>
            <tbody>
              {s.radReqs.map((x) => (
                <tr key={x.id}>
                  <td className="font-mono text-sm">{x.id}</td>
                  <td>{patientOf(s, x.patientId)?.name}</td><td>{x.exam}</td>
                  <td className="font-bold">{radSteps[x.step] ?? ''}</td><td>{x.when || ''}</td>
                  <td><Button variant="secondary" onClick={() => { setSel(x.id); setReport('') }}>Open</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-4">
          {orderer && (
            <Card>
              <h2 className="font-bold mb-3">New imaging request</h2>
              <div className="space-y-3">
                <Field label="Patient"><Select value={nw.patientId} onChange={(e) => setNw({ ...nw, patientId: e.target.value })}>{s.patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
                <Field label="Exam"><Select value={nw.exam} onChange={(e) => setNw({ ...nw, exam: e.target.value })}>{examCatalog.map((x) => <option key={x}>{x}</option>)}</Select></Field>
                <Button onClick={() => { a.createRadReq(nw); a.toast('Request sent to radiology') }}>Send request</Button>
              </div>
            </Card>
          )}
          {r && (
            <Card>
              <h2 className="text-lg font-bold">{r.exam}</h2>
              <p className="text-slate-soft mb-3">Patient {r.patientId}, requested by {r.requestedBy}</p>
              <ol className="flex flex-wrap gap-4 mb-3">{RAD_STEPS.map((st, i) => <li key={st} className={i <= r.step ? 'font-bold' : 'text-slate-soft'}>{i <= r.step ? '● ' : '○ '}{st}</li>)}</ol>
              {manage && r.step === 0 && (
                <div className="space-y-3">
                  <Field label="Schedule for"><Input value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
                  <Button onClick={() => a.radSchedule(r.id, when)}>Schedule exam</Button>
                </div>
              )}
              {manage && r.step === 1 && <Button onClick={() => a.radStart(r.id)}>Start exam</Button>}
              {manage && r.step === 2 && (
                <div className="space-y-3">
                  <Field label="Report"><Textarea value={report} onChange={(e) => setReport(e.target.value)} /></Field>
                  <Button disabled={!report} onClick={() => { a.radReport(r.id, report); a.toast('Report added to the patient file') }}>Release report</Button>
                </div>
              )}
              {r.step === 3 && <><Callout tone="ok">Reported. Available to authorized care staff.</Callout><p className="mt-3 whitespace-pre-wrap">{r.report}</p><p className="text-sm text-slate-soft mt-2">Imaging summary link: opens only on request.</p></>}
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
