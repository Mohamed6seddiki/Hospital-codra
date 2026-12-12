import React, { useState } from 'react'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Button, Card, Dialog, Field, Input, Loaded, PageHeader, PatientSelect, Select, Table, Textarea } from '../components/ui.jsx'
import { ago, fmtDateTime } from '../lib/util.js'

export default function Radiology() {
  const { can } = useApp()
  const q = useQuery('/radiology/list', { every: 5000 })
  const catalogs = useQuery('/catalogs', { every: 0 })
  const write = can('radiology_surgery_report:propose')
  const [order, setOrder] = useState({ patient_id: '', modality: '', clinical_indication: '', priority: 'routine' })
  const [sel, setSel] = useState(null)
  const [report, setReport] = useState({ findings: '', impression: '' })
  const [run, busy] = useAction()

  const place = (e) => {
    e.preventDefault()
    run(() => post('/radiology/orders', order), {
      done: 'Imaging requested',
      then: async () => { setOrder({ ...order, modality: '', clinical_indication: '' }); await q.reload() },
    })
  }
  const submit = (e) => {
    e.preventDefault()
    run(() => post('/radiology/reports', { order_id: sel.order_id, ...report }), { done: 'Report saved', then: async () => { setSel(null); await q.reload() } })
  }

  return (
    <>
      <PageHeader title="Radiology" sub="Requests and text reports. Images are not stored here." />
      <div className="grid xl:grid-cols-[1fr_340px] gap-5 items-start">
        <Loaded q={q}>
          {({ orders }) => (
            <Table label="Imaging requests" head={['Patient', 'Exam', 'Requested', 'State', '']} empty="No imaging requests.">
              {orders.map((o) => (
                <tr key={o.order_id}>
                  <td>{o.patient_name}</td>
                  <td className="font-medium">{o.exam}{o.indication && <div className="text-sm text-slate-soft font-normal">{o.indication}</div>}</td>
                  <td>{o.requested_by}<div className="text-sm text-slate-soft">{ago(o.at)}</div></td>
                  <td>{o.report ? 'Reported' : o.priority === 'routine' ? 'Requested' : <span className="font-bold text-hold">Urgent, requested</span>}</td>
                  <td>
                    {o.report
                      ? <Button variant="text" onClick={() => setSel(o)}>Read report</Button>
                      : write && <Button variant="secondary" onClick={() => { setSel(o); setReport({ findings: '', impression: '' }) }}>Write report</Button>}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Loaded>
        {write && (
          <Card>
            <h2 className="text-lg font-bold mb-3">New request</h2>
            <form onSubmit={place} className="space-y-3">
              <PatientSelect value={order.patient_id} onChange={(patient_id) => setOrder({ ...order, patient_id })} />
              <Field label="Exam">
                <Select required value={order.modality} onChange={(e) => setOrder({ ...order, modality: e.target.value })}>
                  <option value="">Choose an exam</option>
                  {catalogs.data?.exams.map((x) => <option key={x.exam_code} value={x.exam_code}>{x.name}</option>)}
                </Select>
              </Field>
              <Field label="Why (optional)"><Input value={order.clinical_indication} onChange={(e) => setOrder({ ...order, clinical_indication: e.target.value })} /></Field>
              <Field label="Priority"><Select value={order.priority} onChange={(e) => setOrder({ ...order, priority: e.target.value })}><option value="routine">Routine</option><option value="urgent">Urgent</option></Select></Field>
              <Button type="submit" busy={busy} disabled={!order.patient_id || !order.modality}>Request exam</Button>
            </form>
          </Card>
        )}
      </div>
      <Dialog open={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.exam}, ${sel.patient_name}` : ''}>
        {sel?.report ? (
          <>
            <p className="whitespace-pre-wrap">{sel.report.findings}</p>
            {sel.report.impression && <p className="mt-2"><strong>Impression:</strong> {sel.report.impression}</p>}
            <p className="text-sm text-slate-soft mt-3">{sel.report.author}, {fmtDateTime(sel.report.at)}</p>
            <Button className="mt-4" variant="secondary" onClick={() => setSel(null)}>Close</Button>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <Field label="Findings"><Textarea required value={report.findings} onChange={(e) => setReport({ ...report, findings: e.target.value })} /></Field>
            <Field label="Impression (optional)"><Input value={report.impression} onChange={(e) => setReport({ ...report, impression: e.target.value })} /></Field>
            <div className="flex gap-2"><Button type="submit" busy={busy}>Save report</Button><Button variant="text" onClick={() => setSel(null)}>Cancel</Button></div>
          </form>
        )}
      </Dialog>
    </>
  )
}
