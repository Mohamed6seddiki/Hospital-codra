import React, { useState } from 'react'
import { useHospital, peerFresh } from '../lib/store.jsx'
import { Button, Callout, Card, Field, Input, PageHeader, Select, StateChip, patientOf } from '../components/ui.jsx'
import { fmtTime, fmtDateTime } from '../lib/util.js'

export default function Pharmacy() {
  const { s, a, can, config } = useHospital()
  const pharmSteps = config?.catalogs?.workflowSteps?.pharmacy ?? []
  const manage = can('pharm.manage')
  const requester = can('pharm.request')
  const [sel, setSel] = useState(s.pharmReqs[0]?.id)
  const [batch, setBatch] = useState('')
  const [qty, setQty] = useState('')
  const [why, setWhy] = useState('')
  const [nw, setNw] = useState({ patientId: '1024', item: 'Aspirin 300 mg tablets', qty: 1 })
  const req = s.pharmReqs.find((r) => r.id === sel)
  const items = [...new Set(s.stock.map((x) => x.item))]
  const batches = req ? s.stock.filter((x) => x.item === req.item && x.qty > 0).sort((x, y) => x.expiry.localeCompare(y.expiry)) : []
  const first = batches[0]
  const chosen = batches.find((b) => b.id === (batch || first?.id))
  const patient = req && patientOf(s, req.patientId)
  const needWhy = chosen && first && chosen.id !== first.id
  const q = Number(qty || req?.qty || 0)

  return (
    <>
      <PageHeader title="Pharmacy" sub="Requests, stock and dispensing. A prescription, a dispensing and an administration are three separate records." />
      <div className="grid xl:grid-cols-[360px_1fr] gap-5">
        <div className="space-y-4">
          <Card className="!p-0 overflow-hidden">
            <h2 className="font-bold p-4 pb-2">Requests</h2>
            <ul>
              {s.pharmReqs.map((r) => (
                <li key={r.id}>
                  <button onClick={() => { setSel(r.id); setBatch(''); setQty(''); setWhy('') }} className={`w-full text-left px-4 py-3 border-t border-mist min-h-[56px] ${sel === r.id ? 'bg-[#E4F0F1]' : ''}`} aria-current={sel === r.id}>
                    <span className="font-bold">{r.item} x{r.qty}</span><br />
                    <span className="text-sm text-slate-soft">Patient {r.patientId}, {pharmSteps[r.step] ?? ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {requester && (
            <Card>
              <h2 className="font-bold mb-3">New medication request</h2>
              <div className="space-y-3">
                <Field label="Patient"><Select value={nw.patientId} onChange={(e) => setNw({ ...nw, patientId: e.target.value })}>{s.patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
                <Field label="Medication"><Select value={nw.item} onChange={(e) => setNw({ ...nw, item: e.target.value })}>{items.map((i) => <option key={i}>{i}</option>)}</Select></Field>
                <Field label="Quantity"><Input type="number" min="1" value={nw.qty} onChange={(e) => setNw({ ...nw, qty: Number(e.target.value) })} /></Field>
                <Button onClick={() => { a.createPharmReq(nw); a.toast('Request sent to the pharmacy') }}>Send request</Button>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-4 min-w-0">
          {req && (
            <Card>
              <h2 className="text-lg font-bold">{req.item} x{req.qty}</h2>
              <p className="text-slate-soft">Patient {req.patientId}, requested by {req.requestedBy}</p>
              {manage && patient && patient.allergies.length > 0 && <div className="my-3"><Callout tone="alarm">Allergies to check before dispensing: {patient.allergies.join(', ')}</Callout></div>}
              <ol className="flex flex-wrap gap-4 my-3">
                {pharmSteps.map((st, i) => <li key={st} className={i <= req.step ? 'font-bold' : 'text-slate-soft'}>{i <= req.step ? '● ' : '○ '}{st}</li>)}
              </ol>
              {manage && req.step < 2 && <Button onClick={() => a.pharmAdvance(req.id)}>{req.step === 0 ? 'Mark checked' : 'Mark ready'}</Button>}
              {manage && req.step === 2 && (
                <div className="space-y-3">
                  <Field label="Batch" hint={first ? `Earliest expiry first: ${first.batch}.` : 'No stock for this item.'}>
                    <Select value={chosen?.id || ''} onChange={(e) => setBatch(e.target.value)}>
                      {batches.map((b) => <option key={b.id} value={b.id}>{b.batch}, expires {b.expiry}, {b.qty} left</option>)}
                    </Select>
                  </Field>
                  <Field label="Quantity"><Input type="number" min="1" value={qty || req.qty} onChange={(e) => setQty(e.target.value)} /></Field>
                  {needWhy && <Field label="Reason for not using the earliest expiry (required)"><Input value={why} onChange={(e) => setWhy(e.target.value)} /></Field>}
                  <Button disabled={!chosen || q < 1 || q > chosen.qty || (needWhy && !why)} onClick={() => { a.dispense(req.id, chosen.id, q, why); setBatch(''); setQty(''); setWhy('') }}>Dispense</Button>
                  {chosen && q > chosen.qty && <p className="text-alarm">Not enough stock in this batch.</p>}
                </div>
              )}
              {req.step === 3 && <Callout tone="ok">Dispensed. Nursing records the administration.</Callout>}
            </Card>
          )}

          {manage && (
            <Card className="!p-0 overflow-x-auto">
              <h2 className="font-bold p-4 pb-2">Local stock</h2>
              <table className="tbl">
                <thead><tr><th>Item</th><th>Batch</th><th>Expiry</th><th>Quantity</th><th>Location</th></tr></thead>
                <tbody>
                  {[...s.stock].sort((x, y) => x.item.localeCompare(y.item) || x.expiry.localeCompare(y.expiry)).map((b) => (
                    <tr key={b.id}><td>{b.item}</td><td className="font-mono text-sm">{b.batch}</td><td>{b.expiry}</td>
                      <td className="font-bold">{b.qty}{b.qty < b.min && <span className="ml-2 text-hold font-medium">Low stock</span>}</td><td>{b.loc}</td></tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          <Card className="!p-0 overflow-x-auto">
            <h2 className="font-bold p-4 pb-2">Stock at other hospitals</h2>
            <table className="tbl">
              <thead><tr><th>Hospital</th><th>Item</th><th>Quantity</th><th>Reliability</th></tr></thead>
              <tbody>
                {s.peerStock.map((b, i) => {
                  const fresh = peerFresh(s, b.hospital)
                  return <tr key={i}><td>Hospital {b.hospital}</td><td>{b.item}</td><td className="font-bold">{b.qty}</td><td><StateChip state={fresh ? 'final' : 'stale'} detail={fresh ? `Verified ${fmtTime(b.verifiedAt)}` : `Last verified ${fmtTime(b.verifiedAt)}`} /></td></tr>
                })}
              </tbody>
            </table>
            <p className="text-sm text-slate-soft p-4 pt-2">Dispensing uses local stock only. Other hospitals' counts are for orientation and must not be promised as available.</p>
          </Card>

          {manage && (
            <Card className="!p-0 overflow-x-auto">
              <h2 className="font-bold p-4 pb-2">Stock movements</h2>
              <table className="tbl">
                <thead><tr><th>When</th><th>Item</th><th>Batch</th><th>Change</th><th>By</th></tr></thead>
                <tbody>{s.movements.slice(0, 8).map((m) => <tr key={m.id}><td>{fmtDateTime(m.at)}</td><td>{m.item}</td><td className="font-mono text-sm">{m.batch}</td><td>{m.delta}</td><td>{m.by}</td></tr>)}</tbody>
              </table>
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
