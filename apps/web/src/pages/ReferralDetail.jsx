import React, { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, Dialog, Field, Input, PageHeader, ProvenanceLine, StateChip, Stepper, TrustEdge, patientOf } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

export default function ReferralDetail() {
  const { id } = useParams()
  const { s, a, can, ds, agree } = useHospital()
  const [confirm, setConfirm] = useState(false)
  const [declining, setDeclining] = useState(false)
  const [why, setWhy] = useState('')
  const [bed, setBed] = useState(null)
  const r = s.referrals.find((x) => x.id === id)
  if (!r) return <Callout tone="alarm">This referral does not exist.</Callout>
  const p = patientOf(s, r.patientId)
  const out = r.direction === 'out'
  const other = `Hospital ${out ? r.to : r.from}`
  const attached = s.entries.find((e) => e.id === r.attachedEntryId)
  const released = s.entries.filter((e) => e.patientId === r.patientId && e.releasedResult)
  const waiting = s.labOrders.filter((o) => o.patientId === r.patientId && o.step < 6 && !o.rejected)
  const v = ds({ state: r.state, origin: out ? s.siteId : r.from, verifiedAt: r.createdAt, detail: r.detail })
  const queued = s.outbox.some((e) => e.refId === r.id && e.state === 'queued')
  const doctor = can('referral.create')
  const resp = can('referral.respond')
  const freeCardio = s.beds.filter((b) => b.ward === 'Cardiology' && b.status === 'free')

  const steps = [
    { label: 'Create', done: true },
    { label: 'Share', done: r.shared && r.state === 'final' || (!out) },
    { label: 'Accepted', done: r.accepted },
    { label: 'Lab result attached', done: !!r.attachedEntryId },
    { label: 'Transfer', done: r.transfer },
    { label: 'Handed over', done: r.handedOver },
  ]

  return (
    <>
      <PageHeader title={`Referral ${r.id}`} sub={`${out ? 'To' : 'From'} ${other}. ${p?.name}, Patient ${r.patientId}. ${r.urgency}.`} action={<StateChip state={v.state} detail={v.detail} />} />
      <Card className="mb-5"><Stepper steps={steps} /></Card>

      <div className="grid xl:grid-cols-[1fr_340px] gap-5">
        <div className="space-y-4">
          <Card>
            <h2 className="font-bold text-lg mb-1">Reason</h2><p>{r.reason}</p>
            <h2 className="font-bold text-lg mt-4 mb-1">Summary</h2><p className="max-w-[70ch]">{r.summary}</p>
            {p?.allergies.length > 0 && <div className="mt-3"><Callout tone="alarm">Allergies: {p.allergies.join(', ')}</Callout></div>}
          </Card>

          <Card>
            <h2 className="font-bold text-lg mb-2">Lab result for the transfer</h2>
            {attached ? (() => { const av = ds(attached); return (
              <TrustEdge state={av.state}>
                <div className="flex flex-wrap justify-between gap-2"><span className="font-bold">{attached.title}</span><StateChip state={av.state} detail={av.detail} /></div>
                <ProvenanceLine e={attached} hospitals={s.hospitals} />
              </TrustEdge>) })() : <p className="text-slate-soft mb-2">No result attached yet.</p>}
            {out && doctor && !r.shared && !queued && (
              <div className="mt-3 space-y-2">
                {released.map((e) => (
                  <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 border border-mist rounded-field px-3 py-2">
                    <span>{e.title}</span>
                    <Button variant={r.attachedEntryId === e.id ? 'primary' : 'secondary'} onClick={() => a.attachResult(r.id, e.id)}>{r.attachedEntryId === e.id ? 'Attached' : 'Attach result'}</Button>
                  </div>
                ))}
                {waiting.map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 border border-mist rounded-field px-3 py-2 bg-[#F8FAFA]">
                    <span>{o.test}</span>
                    <span className="flex flex-col items-end"><Button variant="secondary" disabled>Attach result</Button><span className="text-sm text-slate-soft">Waiting for the lab to release this result.</span></span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {out && doctor && !r.shared && !queued && (
            <Card>
              <Button disabled={!r.attachedEntryId} onClick={() => setConfirm(true)}>Send to {other}</Button>
              {!r.attachedEntryId && <p className="text-sm text-slate-soft mt-2">Attach a released lab result first.</p>}
            </Card>
          )}
          {out && queued && <Callout tone="hold">Will send when peers are reachable. You can keep working. {agree ? '' : 'Peers are not reachable right now.'}</Callout>}
          {out && r.shared && !r.accepted && !r.declined && <Callout tone="info">Waiting for {other} admissions to accept.</Callout>}
          {out && r.accepted && !r.transfer && doctor && <Button onClick={() => a.requestTransfer(r.id)}>Request patient transfer</Button>}
          {out && r.transfer && !r.handedOver && doctor && <Button onClick={() => a.markHandedOver(r.id)}>Confirm patient handed over</Button>}
          {out && r.handedOver && <Callout tone="ok">Patient handed over to {other}.</Callout>}
          {r.declined && <Callout tone="alarm">Declined: {r.declined}</Callout>}
          {r.infoRequested && !r.accepted && !r.declined && <Callout tone="hold">More information requested.</Callout>}

          {!out && resp && !r.accepted && !r.declined && (
            <Card>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => a.respondReferral(r.id, 'accept')}>Accept referral</Button>
                <Button variant="secondary" onClick={() => a.respondReferral(r.id, 'info')}>Ask for more information</Button>
                <Button variant="danger" onClick={() => { setDeclining(true); setWhy('') }}>Decline</Button>
              </div>
            </Card>
          )}
          {!out && r.accepted && (
            <Card>
              <h2 className="font-bold text-lg mb-1">Pre-admission</h2>
              {freeCardio.length ? (
                <>
                  <p className="mb-2">Suggested bed: <strong>{freeCardio[0].id}</strong>, Cardiology.</p>
                  {bed ? <Callout tone="ok">Bed {bed} reserved.</Callout> : <Button onClick={() => { a.setBedStatus(freeCardio[0].id, 'reserved'); setBed(freeCardio[0].id) }}>Reserve bed {freeCardio[0].id}</Button>}
                </>
              ) : <p>No beds free in Cardiology. Check Medicine or request a transfer.</p>}
            </Card>
          )}
        </div>
        <Card className="h-fit">
          <h2 className="font-bold mb-3">History</h2>
          <ol className="space-y-3">{[...r.history].reverse().map((h, i) => <li key={i} className="text-[15px]"><span className="text-slate-soft">{fmtDateTime(h.at)}</span><br />{h.text}</li>)}</ol>
        </Card>
      </div>

      <Dialog open={confirm} onClose={() => setConfirm(false)} title={`Send to ${other}`}>
        <p className="mb-4">This shares the summary and the selected result with {other}. Logged.</p>
        {!agree && <div className="mb-4"><Callout tone="hold">Peers are not reachable. The referral will wait and send automatically.</Callout></div>}
        <div className="flex gap-2">
          <Button onClick={() => { a.sendReferral(r.id); setConfirm(false) }}>Send to {other}</Button>
          <Button variant="text" onClick={() => setConfirm(false)}>Cancel</Button>
        </div>
      </Dialog>
      <Dialog open={declining} onClose={() => setDeclining(false)} title="Decline referral">
        <Field label="Reason (required)"><Input value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
        <div className="flex gap-2 mt-4">
          <Button variant="danger" disabled={!why} onClick={() => { a.respondReferral(r.id, 'decline', why); setDeclining(false) }}>Decline referral</Button>
          <Button variant="text" onClick={() => setDeclining(false)}>Cancel</Button>
        </div>
      </Dialog>
    </>
  )
}
