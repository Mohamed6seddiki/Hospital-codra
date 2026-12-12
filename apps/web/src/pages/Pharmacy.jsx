import React, { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Allergies, Button, Callout, Card, Empty, Field, Input, Loaded, PageHeader, PatientSelect, Select, Table } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

const today = () => new Date().toISOString().slice(0, 10)

export default function Pharmacy() {
  const { can } = useApp()
  const q = useQuery('/pharmacy/requests', { every: 5000 })
  const holdsStock = can('warehouse_inventory:read')
  // Stock reads are audited: refresh after changes rather than on a timer.
  const stock = useQuery(holdsStock ? '/pharmacy/stock' : null, { every: 0 })
  const [sel, setSel] = useState(null)
  const cur = q.data?.requests.find((r) => r.request_id === sel) ?? q.data?.requests.find((r) => r.status === 'pending')
  const refresh = async () => { await Promise.all([q.reload(), stock.reload()]) }

  return (
    <>
      <PageHeader title="Pharmacy" sub="Requests, stock and dispensing. A prescription, a dispensing and an administration are three separate records." />
      <div className="grid xl:grid-cols-[360px_1fr] gap-5 items-start">
        <div className="space-y-4">
          <Loaded q={q}>
            {({ requests }) => (
              <Card className="!p-0 overflow-hidden">
                <h2 className="font-bold p-4 pb-2">Requests</h2>
                {!requests.length && <p className="px-4 pb-4 text-slate-soft">No medication requests.</p>}
                <ul>
                  {[...requests].sort((a, b) => Number(a.status === 'dispensed') - Number(b.status === 'dispensed')).map((r) => (
                    <li key={r.request_id}>
                      <button type="button" onClick={() => setSel(r.request_id)} aria-current={cur?.request_id === r.request_id} className={`w-full text-left px-4 py-3 border-t border-mist min-h-[56px] ${cur?.request_id === r.request_id ? 'bg-[#E4F0F1]' : ''}`}>
                        <span className="font-bold">{r.medication} x{r.quantity}</span><br />
                        <span className="text-sm text-slate-soft">{r.patient_name}. {r.status === 'dispensed' ? 'Dispensed' : `Waiting ${ago(r.at)}`}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </Loaded>
          {can('medication_request:propose') && <NewRequest onDone={q.reload} />}
        </div>

        <div className="space-y-4 min-w-0">
          {cur ? (
            <Card>
              <h2 className="text-lg font-bold">{cur.medication} x{cur.quantity}</h2>
              <p className="text-slate-soft mb-3">{cur.patient_name}. Requested by {cur.requested_by}.</p>
              <Allergies list={cur.allergies} />
              {cur.status === 'dispensed'
                ? <div className="mt-3"><Callout tone="ok">Dispensed. Nursing records the administration.</Callout></div>
                : can('medication_request:dispense') && stock.data
                  ? <Dispense key={cur.request_id} request={cur} item={stock.data.items.find((i) => i.item_id === cur.medication_code)} onDone={refresh} />
                  : <p className="text-slate-soft mt-3">Waiting for the pharmacy to dispense.</p>}
            </Card>
          ) : <Empty>Nothing waiting to be dispensed.</Empty>}

          {holdsStock && (
            <Loaded q={stock}>
              {({ items }) => (
                <>
                  <h2 className="font-bold text-lg">Local stock</h2>
                  <Table label="Local stock" head={['Item', 'Batch', 'Expiry', 'Quantity']} empty="No stock recorded. Receive a batch below.">
                    {items.flatMap((i) => i.batches.map((b) => (
                      <tr key={b.batch_id}>
                        <td>{i.name}{i.low_stock && <span className="ml-2 text-hold font-medium">Low stock</span>}</td>
                        <td className="font-mono text-sm">{b.batch_id}</td>
                        <td>{b.expiry_date}{b.expiry_date < today() && <span className="ml-2 text-alarm font-bold">Expired</span>}</td>
                        <td className="font-bold">{b.quantity} {i.unit}</td>
                      </tr>
                    )))}
                  </Table>
                  {can('warehouse_inventory:propose') && <Receive items={items} onDone={refresh} />}
                </>
              )}
            </Loaded>
          )}
        </div>
      </div>
    </>
  )
}

function Dispense({ request, item, onDone }) {
  const batches = (item?.batches ?? []).filter((b) => b.quantity > 0 && b.expiry_date >= today())
  const [batch, setBatch] = useState('')
  const [why, setWhy] = useState('')
  const [run, busy] = useAction()
  const first = batches[0]
  const chosen = batches.find((b) => b.batch_id === batch) ?? first
  if (!first) return <div className="mt-3"><Callout tone="hold">No usable stock for this medication. Receive a new batch first.</Callout></div>
  const other = chosen.batch_id !== first.batch_id
  // The earliest batch may be topped up from later ones; another batch must cover it alone.
  const available = other ? chosen.quantity : batches.reduce((n, b) => n + b.quantity, 0)
  const short = request.quantity > available
  return (
    <div className="space-y-3 mt-3">
      <Field label="Batch" hint={`Earliest expiry first: ${first.batch_id}.`}>
        <Select value={chosen.batch_id} onChange={(e) => setBatch(e.target.value)}>
          {batches.map((b) => <option key={b.batch_id} value={b.batch_id}>{b.batch_id}, expires {b.expiry_date}, {b.quantity} left</option>)}
        </Select>
      </Field>
      {other && <Field label="Reason for not using the earliest expiry (required)"><Input value={why} onChange={(e) => setWhy(e.target.value)} /></Field>}
      {short && <p className="text-alarm">Not enough stock: {available} available, {request.quantity} requested.</p>}
      <Button busy={busy} disabled={short || (other && !why.trim())} onClick={() => run(
        () => post('/pharmacy/dispense', { request_id: request.request_id, ...(other ? { batch_id: chosen.batch_id, reason: why } : {}) }),
        { done: 'Dispensed. Stock updated.', then: onDone },
      )}>Dispense</Button>
    </div>
  )
}

function NewRequest({ onDone }) {
  const [params] = useSearchParams()
  const catalog = useQuery('/pharmacy/catalog', { every: 0 })
  const [f, setF] = useState({ patient_id: params.get('patient') ?? '', medication_code: '', quantity: 1 })
  const [run, busy] = useAction()
  const submit = (e) => {
    e.preventDefault()
    run(() => post('/pharmacy/requests', { ...f, quantity: Number(f.quantity) }), {
      done: 'Request sent to the pharmacy',
      then: async () => { setF({ ...f, medication_code: '', quantity: 1 }); await onDone() },
    })
  }
  return (
    <Card>
      <h2 className="font-bold mb-3">New medication request</h2>
      <form onSubmit={submit} className="space-y-3">
        <PatientSelect value={f.patient_id} onChange={(patient_id) => setF({ ...f, patient_id })} />
        <Field label="Medication">
          <Select required value={f.medication_code} onChange={(e) => setF({ ...f, medication_code: e.target.value })}>
            <option value="">Choose a medication</option>
            {catalog.data?.items.map((i) => <option key={i.item_id} value={i.item_id}>{i.name}</option>)}
          </Select>
        </Field>
        <Field label="Quantity"><Input required type="number" min="1" step="1" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
        <Button type="submit" busy={busy} disabled={!f.patient_id || !f.medication_code}>Send request</Button>
      </form>
    </Card>
  )
}

const NEW = '__new__'
const EMPTY_BATCH = { item_id: '', name: '', unit: 'tablet', quantity: '', expiry_date: '', supplier: '' }

function Receive({ items, onDone }) {
  const [f, setF] = useState(EMPTY_BATCH)
  const [run, busy] = useAction()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = (e) => {
    e.preventDefault()
    run(async () => {
      let itemId = f.item_id
      if (itemId === NEW) {
        itemId = (await post('/warehouse/items', { name: f.name, category: 'medication', unit: f.unit })).item_id
        setF((x) => ({ ...x, item_id: itemId }))
      }
      await post('/warehouse/batches', { item_id: itemId, quantity: Number(f.quantity), expiry_date: f.expiry_date, supplier: f.supplier })
    }, { done: 'Batch received', then: async () => { setF(EMPTY_BATCH); await onDone() } })
  }
  return (
    <Card>
      <h2 className="font-bold mb-3">Receive stock</h2>
      <form onSubmit={submit} className="grid sm:grid-cols-2 gap-3">
        <Field label="Item to receive" className="sm:col-span-2">
          <Select required value={f.item_id} onChange={set('item_id')}>
            <option value="">Choose a medication</option>
            {items.map((i) => <option key={i.item_id} value={i.item_id}>{i.name}</option>)}
            <option value={NEW}>New medication…</option>
          </Select>
        </Field>
        {f.item_id === NEW && <>
          <Field label="Name and strength"><Input required value={f.name} onChange={set('name')} /></Field>
          <Field label="Unit"><Input required value={f.unit} onChange={set('unit')} /></Field>
        </>}
        <Field label="Quantity received"><Input required type="number" min="1" step="1" value={f.quantity} onChange={set('quantity')} /></Field>
        <Field label="Expiry date"><Input required type="date" min={today()} value={f.expiry_date} onChange={set('expiry_date')} /></Field>
        <Field label="Supplier" className="sm:col-span-2"><Input required value={f.supplier} onChange={set('supplier')} /></Field>
        <div><Button type="submit" busy={busy}>Receive batch</Button></div>
      </form>
    </Card>
  )
}
