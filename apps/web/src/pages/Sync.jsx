import React from 'react'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, Empty, PageHeader, StateChip } from '../components/ui.jsx'
import { fmtDateTime, fmtTime } from '../lib/util.js'

function Compare({ d, onPick, can }) {
  const side = (x, key) => (
    <div className="border-2 border-mist rounded-card p-3">
      <p className="font-bold">{x.origin}</p>
      <p className="my-1">{x.value}</p>
      <p className="text-sm text-slate-soft">{x.author}, {fmtDateTime(x.at)}</p>
      {can && !d.resolved && <Button className="mt-2" variant="secondary" onClick={() => onPick(key)}>Keep this version</Button>}
    </div>
  )
  return (
    <div className="edge edge-disputed">
      <h3 className="font-bold mb-2">{d.kind} for Patient {d.patientId}: two versions</h3>
      <div className="grid sm:grid-cols-2 gap-3">{side(d.a, 'a')}{side(d.b, 'b')}</div>
      {d.resolved && <p className="mt-2 text-verified font-bold">Resolved. Kept the {d.choice === 'a' ? d.a.origin : d.b.origin} version. Recorded in the audit trail.</p>}
    </div>
  )
}

export default function Sync() {
  const { s, a, can, agree } = useHospital()
  const adm = can('admission', 'admin')
  const m = s.sync.summary
  const held = s.entries.filter((e) => e.state === 'held')
  return (
    <>
      <PageHeader title="Sync" sub="Changes waiting for peers, what was delivered, and anything that needs a person." />
      {s.sync.running && <div className="mb-4"><Callout tone="info">Sending {s.sync.progress?.total} queued changes…</Callout></div>}
      {m && !s.sync.running && (
        <div className="mb-4"><Callout tone="ok">Last reconciliation at {fmtTime(m.at)}: {m.sent} sent, {m.dupCreated} duplicates created, {m.dupBlocked} repeated delivery ignored, {m.review} needs review. Took {(s.sync.lastMs / 1000).toFixed(1)} s.</Callout></div>
      )}
      <Card className="!p-0 overflow-x-auto mb-5">
        <h2 className="font-bold p-4 pb-2">Outbox</h2>
        {s.outbox.length === 0 ? <div className="px-4"><Empty>Nothing queued. Changes are sent as soon as hospitals agree.</Empty></div> : (
          <table className="tbl">
            <thead><tr><th>What</th><th>To</th><th>Attempts</th><th>State</th><th>Created</th></tr></thead>
            <tbody>
              {[...s.outbox].reverse().slice(0, 30).map((e) => (
                <tr key={e.id}>
                  <td>{e.summary}<div className="font-mono text-xs text-slate-soft">{e.id}</div></td>
                  <td>{e.to}</td><td>{e.attempts}{e.state === 'queued' && ' (retrying)'}</td>
                  <td><StateChip state={e.state === 'queued' ? 'pending' : 'final'} detail={e.state === 'queued' ? (e.kind === 'lab-order' ? 'Waiting for the lab' : 'Waiting for peers') : `Delivered ${fmtTime(e.sentAt)}`} /></td>
                  <td>{fmtTime(e.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <h2 className="font-bold text-lg mb-2">Needs review</h2>
      <div className="space-y-4">
        {s.disputes.length === 0 && <Empty>Nothing needs review.</Empty>}
        {s.disputes.map((d) => <Compare key={d.id} d={d} can={adm} onPick={(k) => a.resolveDispute(d.id, k)} />)}
        {held.map((e) => (
          <Card key={e.id}>
            <div className="edge edge-held">
              <p className="font-bold">{e.title}, Patient {e.patientId}</p>
              <p className="text-slate-soft">Held because peers could not confirm it. An admissions clerk or doctor can confirm it once enough hospitals are reachable.</p>
              {adm || can('patient.write') ? <Button className="mt-2" disabled={!agree} onClick={() => a.confirmHeld(e.id)}>Confirm now</Button> : null}
              {!agree && <p className="text-sm text-hold mt-1">Not enough hospitals reachable yet.</p>}
            </div>
          </Card>
        ))}
      </div>
    </>
  )
}
