import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, Dialog, Field, Input, PageHeader, Select, patientOf } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

export default function Lab() {
  const { s, a, can, user, config } = useHospital()
  const manage = can('lab.manage')
  const partner = can('lab.partner')
  const orderer = can('lab.order')
  const [sel, setSel] = useState(null)
  const [scan, setScan] = useState('')
  const [result, setResult] = useState('')
  const [rej, setRej] = useState(null)
  const [why, setWhy] = useState('')
  const testCatalog = config?.catalogs?.labTests?.map((t) => t.name) ?? []
  const labSteps = config?.catalogs?.workflowSteps?.lab ?? []
  const [nw, setNw] = useState({ patientId: '1024', test: testCatalog[0] ?? '', priority: 'Routine' })
  

  const orders = s.labOrders.filter((o) => (partner ? o.test === 'Complete blood count' : true))
  const cur = s.labOrders.find((o) => o.id === sel)
  const down = s.net.labDown

  const placeOrder = () => {
    const r = a.createLabOrder(nw)
    a.toast(r === 'saved' ? 'Saved. It will reach the lab when it responds.' : 'Order sent to the laboratory')
  }

  return (
    <>
      <PageHeader title="Laboratory" sub={partner ? 'Limited access: only orders addressed to your lab are shown.' : 'Orders, specimens and results.'} />
      {down && <div className="mb-4"><Callout tone="hold">Lab is not responding. Orders are saved and will be sent.</Callout></div>}
      {partner && (
        <div className="mb-4"><Callout tone="info">You can work on specimens and results here. You cannot open patient files. <Link className="underline font-bold" to="/patients/1031">Try opening the full patient file</Link> to see how denial is logged.</Callout></div>
      )}
      <div className="grid xl:grid-cols-[1fr_360px] gap-5">
        <div className="space-y-4">
          {manage && (
            <Card>
              <Field label="Scan or type specimen ID" hint="This field stays ready for the next barcode scan.">
                <Input autoFocus value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { const o = s.labOrders.find((x) => x.id.toLowerCase() === scan.trim().toLowerCase()); if (o) { setSel(o.id); if (o.step === 1) a.labAdvance(o.id); } setScan('') } }} />
              </Field>
            </Card>
          )}
          <div className="bg-paper rounded-card border border-mist overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Order</th><th>Patient</th><th>Test</th><th>Priority</th><th>Specimen state</th><th><span className="sr-only">Open</span></th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="font-mono text-sm">{o.id}<div className="text-slate-soft font-sans">{ago(o.at)} ago</div></td>
                    <td>{partner ? `Patient ${o.patientId}` : (patientOf(s, o.patientId)?.name || o.patientId)}</td>
                    <td>{o.test}</td><td>{o.priority}</td>
                    <td>{o.rejected ? <span className="text-alarm font-bold">Rejected: {o.rejected}</span> : labSteps[o.step] ?? ''}{!o.sentToLab && <div className="text-hold text-sm">Saved here. Not yet at the lab.</div>}</td>
                    <td><Button variant="secondary" onClick={() => { setSel(o.id); setResult('') }}>Open</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          {orderer && (
            <Card>
              <h2 className="text-lg font-bold mb-3">New order</h2>
              <p className="text-sm text-slate-soft mb-3">You only see tests this laboratory provides.</p>
              <div className="space-y-3">
                <Field label="Patient"><Select value={nw.patientId} onChange={(e) => setNw({ ...nw, patientId: e.target.value })}>{s.patients.map((p) => <option key={p.id} value={p.id}>{p.name}, Patient {p.id}</option>)}</Select></Field>
                <Field label="Test"><Select value={nw.test} onChange={(e) => setNw({ ...nw, test: e.target.value })}>{TEST_CATALOG.map((t) => <option key={t}>{t}</option>)}</Select></Field>
                <Field label="Priority"><Select value={nw.priority} onChange={(e) => setNw({ ...nw, priority: e.target.value })}><option>Routine</option><option>Urgent</option></Select></Field>
                <Button onClick={placeOrder}>Send order</Button>
              </div>
            </Card>
          )}
          {cur && (
            <Card>
              <h2 className="text-lg font-bold">{cur.test}, {cur.id}</h2>
              <ol className="my-3 space-y-1">
                {labSteps.map((st, i) => (
                  <li key={st} className={`flex items-center gap-2 ${i <= cur.step ? 'font-bold' : 'text-slate-soft'}`}>
                    <span className={`inline-block w-3 h-3 rounded-full border-2 ${i <= cur.step ? 'bg-sea border-sea' : 'border-stale'}`} aria-hidden="true" />{st}{i === cur.step ? ' (now)' : ''}
                  </li>
                ))}
              </ol>
              {cur.result && <p className="mb-3">Result: <strong>{cur.result}</strong></p>}
              {cur.rejected && <Callout tone="alarm">Rejected: {cur.rejected}. The request has returned to the care team.</Callout>}
              {(manage || partner) && !cur.rejected && cur.step < 6 && (
                <div className="space-y-3">
                  {cur.step < 3 && <Button onClick={() => a.labAdvance(cur.id)}>{['Mark collected', 'Mark received', 'Start analysis'][cur.step]}</Button>}
                  {cur.step === 3 && (
                    <>
                      <Field label="Result"><Input value={result} onChange={(e) => setResult(e.target.value)} placeholder="" /></Field>
                      <Button disabled={!result} onClick={() => a.labAdvance(cur.id, result)}>Enter result</Button>
                    </>
                  )}
                  {cur.step === 4 && (
                    user.canVerify ? (
                      <Button disabled={down} onClick={() => a.labRelease(cur.id)}>Verify and release</Button>
                    ) : (
                      <p className="text-slate-soft">A verifier must release this result. Ask Dr. Leila R. or another lab verifier.</p>
                    )
                  )}
                  {cur.step === 4 && user.canVerify && down && <p className="text-hold">Release is held while the lab is not responding.</p>}
                  {cur.step < 3 && <Button variant="text" onClick={() => { setRej(cur); setWhy('') }}>Reject specimen</Button>}
                </div>
              )}
              {cur.step === 6 && <Callout tone="ok">Released to the care team.</Callout>}
            </Card>
          )}
        </div>
      </div>

      <Dialog open={!!rej} onClose={() => setRej(null)} title="Reject specimen">
        <Field label="Reason (required)"><Input value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
        <div className="flex gap-2 mt-4">
          <Button variant="danger" disabled={!why} onClick={() => { a.labReject(rej.id, why); setRej(null) }}>Reject specimen</Button>
          <Button variant="text" onClick={() => setRej(null)}>Cancel</Button>
        </div>
      </Dialog>
    </>
  )
}
