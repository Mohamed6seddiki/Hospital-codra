import React, { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { patch, post } from '../lib/api.js'
import { Button, Callout, Card, Dialog, Field, Input, Loaded, PageHeader, PatientSelect, Select, Table } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

const STAGE = {
  ordered: 'Ordered', collected: 'Collected', in_analysis: 'In analysis',
  awaiting_verification: 'Result entered, needs a second person', released: 'Released', rejected: 'Specimen rejected',
}

export default function Lab() {
  const { can, user, network } = useApp()
  const q = useQuery('/lab/worklist', { every: 5000 })
  const work = can('lab_result:propose')
  const [sel, setSel] = useState(null)
  const [find, setFind] = useState('')
  const [result, setResult] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [why, setWhy] = useState('')
  const [run, busy] = useAction()
  const labDown = network?.lab_enabled === false
  const term = find.trim().toLowerCase()
  const orders = (q.data?.orders ?? []).filter((o) => !term || `${o.order_id} ${o.patient_name} ${o.tests.join(' ')}`.toLowerCase().includes(term))
  const cur = q.data?.orders.find((o) => o.order_id === sel)
  const open = (id) => { setSel(id); setResult('') }
  const specimen = (status, done, reason) => run(() => patch(`/lab/orders/${cur.order_id}/specimen`, { status, reason }), { done, then: async () => { setRejecting(false); await q.reload() } })

  return (
    <>
      <PageHeader title="Laboratory" sub="Orders, specimens and results. A second person verifies every result before release." />
      <div className="grid xl:grid-cols-[1fr_360px] gap-5 items-start">
        <div className="space-y-4 min-w-0">
          <Field label="Find an order" hint="Scan or type an order ID, patient or test.">
            <Input type="search" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && orders.length === 1) open(orders[0].order_id) }} />
          </Field>
          <Loaded q={q}>
            {() => (
              <Table label="Lab orders" head={['Order', 'Patient', 'Tests', 'Priority', 'State', '']} empty="No lab orders.">
                {orders.map((o) => (
                  <tr key={o.order_id} aria-selected={sel === o.order_id}>
                    <td className="font-mono text-sm">{o.order_id.slice(-6)}<div className="text-slate-soft font-sans">{ago(o.at)}</div></td>
                    <td>{o.patient_name}</td>
                    <td>{o.tests.join(', ')}</td>
                    <td className={o.priority === 'routine' ? '' : 'font-bold text-hold'}>{o.priority === 'routine' ? 'Routine' : 'Urgent'}</td>
                    <td>{STAGE[o.stage]}{labDown && o.stage === 'ordered' && <div className="text-hold text-sm">Saved here. Not yet at the lab.</div>}</td>
                    <td><Button variant="secondary" onClick={() => open(o.order_id)}>Open</Button></td>
                  </tr>
                ))}
              </Table>
            )}
          </Loaded>
        </div>

        <div className="space-y-4">
          {cur && (
            <Card>
              <h2 className="text-lg font-bold">{cur.tests.join(', ')}</h2>
              <p className="text-slate-soft mb-3">{cur.patient_name}. Ordered by {cur.ordered_by}. <span className="font-mono text-sm break-all">{cur.order_id}</span></p>
              <p className="font-bold mb-3">{STAGE[cur.stage]}</p>
              {cur.result && <p className="mb-3">Result: <strong>{cur.result.values}</strong><br /><span className="text-sm text-slate-soft">Entered by {cur.result.author}{cur.result.verifier ? `, verified by ${cur.result.verifier}` : ''}</span></p>}
              {cur.stage === 'rejected' && <Callout tone="alarm">Rejected: {cur.reject_reason}</Callout>}
              {cur.stage === 'released' && <Callout tone="ok">Released to the care team.</Callout>}

              {work && cur.stage === 'ordered' && <Button busy={busy} onClick={() => specimen('collected', 'Specimen collected')}>Mark collected</Button>}
              {work && cur.stage === 'collected' && <Button busy={busy} onClick={() => specimen('in_progress', 'Analysis started')}>Start analysis</Button>}
              {work && cur.stage === 'in_analysis' && (
                <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => post('/lab/results', { order_id: cur.order_id, values_json: result }), { done: 'Result entered. A second person must verify it.', then: async () => { setResult(''); await q.reload() } }) }}>
                  <Field label="Result with unit"><Input required value={result} onChange={(e) => setResult(e.target.value)} /></Field>
                  <Button type="submit" busy={busy}>Enter result</Button>
                </form>
              )}
              {cur.stage === 'awaiting_verification' && cur.result && (
                can('lab_result:verify') && cur.result.author_id !== user.user_id ? (
                  <>
                    <Button busy={busy} disabled={labDown} onClick={() => run(() => post(`/lab/results/${cur.result.result_id}/verify`), { done: 'Result released', then: q.reload })}>Verify and release</Button>
                    {labDown && <p className="text-hold mt-2">Release is held while the lab is not responding.</p>}
                  </>
                ) : (
                  <p className="text-slate-soft">{can('lab_result:verify') ? 'You entered this result, so another technician must verify it.' : 'A lab technician must verify this result before release.'}</p>
                )
              )}
              {work && ['ordered', 'collected', 'in_analysis'].includes(cur.stage) && <Button variant="text" className="mt-2" onClick={() => { setRejecting(true); setWhy('') }}>Reject specimen</Button>}
            </Card>
          )}
          {can('lab_order:propose') && <NewOrder onDone={q.reload} />}
        </div>
      </div>

      <Dialog open={rejecting} onClose={() => setRejecting(false)} title="Reject specimen">
        <Field label="Reason (required)"><Input value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
        <div className="flex gap-2 mt-4">
          <Button variant="danger" busy={busy} disabled={!why.trim()} onClick={() => specimen('rejected', 'Specimen rejected', why)}>Reject specimen</Button>
          <Button variant="text" onClick={() => setRejecting(false)}>Cancel</Button>
        </div>
      </Dialog>
    </>
  )
}

function NewOrder({ onDone }) {
  const [params] = useSearchParams()
  const catalogs = useQuery('/catalogs', { every: 0 })
  const [f, setF] = useState({ patient_id: params.get('patient') ?? '', test: '', priority: 'routine' })
  const [run, busy] = useAction()
  const submit = (e) => {
    e.preventDefault()
    run(() => post('/lab/orders', { patient_id: f.patient_id, test_codes: [f.test], priority: f.priority }), {
      done: 'Order sent to the laboratory',
      then: async () => { setF({ ...f, test: '' }); await onDone() },
    })
  }
  return (
    <Card>
      <h2 className="text-lg font-bold mb-3">New order</h2>
      <form onSubmit={submit} className="space-y-3">
        <PatientSelect value={f.patient_id} onChange={(patient_id) => setF({ ...f, patient_id })} />
        <Field label="Test">
          <Select required value={f.test} onChange={(e) => setF({ ...f, test: e.target.value })}>
            <option value="">Choose a test</option>
            {catalogs.data?.labTests.map((t) => <option key={t.test_code} value={t.test_code}>{t.name}</option>)}
          </Select>
        </Field>
        <Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="routine">Routine</option><option value="urgent">Urgent</option></Select></Field>
        <Button type="submit" busy={busy} disabled={!f.patient_id || !f.test}>Send order</Button>
      </form>
    </Card>
  )
}
