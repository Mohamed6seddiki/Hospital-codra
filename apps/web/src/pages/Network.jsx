import React from 'react'
import { useHospital, peerFresh } from '../lib/store.jsx'
import { Button, Callout, Card, PageHeader, StateChip } from '../components/ui.jsx'
import { fmtTime } from '../lib/util.js'

export default function NetworkPage() {
  const { s, agree, reach, total, can, config } = useHospital()
  const peers = s.hospitals.filter((h) => h.id !== s.siteId)
  const mine = s.patients.filter((p) => p.home === s.siteId)
  const theirs = s.patients.filter((p) => p.home !== s.siteId)
  const holders = (p) => { const i = Number(p.id) % peers.length; return [peers[i], peers[(i + 1) % peers.length]] }
  return (
    <>
      <PageHeader title="Network" sub="How this hospital relates to its peers. No central server decides what is true." />
      <Card className="mb-5">
        <h2 className="font-bold text-lg mb-1">Agreement status</h2>
        <p className="mb-1">Agreement needs {s.quorum} of {total} hospitals. Reachable now: <strong>{reach}</strong>.</p>
        <p className="text-sm text-slate-soft mb-3">Quorum is the smallest group of hospitals that must confirm an update before it becomes final.</p>
        <div className="flex flex-wrap gap-4 mb-3">
          {s.hospitals.map((h) => {
            const up = peerFresh(s, h.id)
            return (
              <div key={h.id} className="flex items-center gap-2">
                <span aria-hidden="true" className={`w-5 h-5 rounded-full border-2 border-sea ${up ? 'bg-sea' : 'bg-paper'} ${!up ? 'edge-stale chip-pattern !w-5 !h-5 rounded-full' : ''}`} />
                <span>{h.name} {h.id === s.siteId ? '(this site)' : up ? 'reachable' : 'unreachable'}</span>
              </div>
            )
          })}
        </div>
        {agree ? <Callout tone="ok">Updates can be agreed right now.</Callout> : <Callout tone="hold">Not enough hospitals reachable. Updates are saved here and wait for agreement.</Callout>}
      </Card>

      <div className="grid xl:grid-cols-2 gap-5">
        <Card className="!p-0 overflow-x-auto">
          <h2 className="font-bold p-4 pb-2">Peers</h2>
          <table className="tbl">
            <thead><tr><th>Peer</th><th>Role</th><th>Reachability</th><th>Access</th></tr></thead>
            <tbody>
              {peers.map((h) => { const up = peerFresh(s, h.id); return (
                <tr key={h.id}><td>{h.name}, {h.city}</td><td>Hospital</td><td><StateChip state={up ? 'final' : 'stale'} detail={up ? 'Reachable' : 'Unreachable'} /></td><td>Full peer</td></tr>) })}
              {s.partners.map((p) => (
                <tr key={p.id}><td>{p.name}</td><td>{p.kind}</td><td><StateChip state={s.net.internetCut ? 'stale' : 'final'} detail={s.net.internetCut ? 'Unreachable' : 'Reachable'} /></td><td>Limited partner: {p.access}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card className="!p-0 overflow-x-auto">
          <h2 className="font-bold p-4 pb-2">Where this hospital's records are copied</h2>
          <table className="tbl">
            <thead><tr><th>Patient</th><th>Encrypted copies held at</th></tr></thead>
            <tbody>{mine.map((p) => <tr key={p.id}><td>Patient {p.id}</td><td>{holders(p).map((h) => h.name).join(' and ')}</td></tr>)}</tbody>
          </table>
          <p className="text-sm text-slate-soft p-4 pt-2">If this hospital fails, the surviving hospitals can still retrieve these records they are authorized to use. Copies stay encrypted; access needs agreement from several hospitals.</p>
        </Card>

        <Card className="!p-0 overflow-x-auto">
          <h2 className="font-bold p-4 pb-2">Copies held here for other hospitals</h2>
          <table className="tbl">
            <thead><tr><th>Patient</th><th>Owner</th><th>Last refreshed</th></tr></thead>
            <tbody>
              {theirs.map((p) => { const up = peerFresh(s, p.home); const last = s.entries.filter((e) => e.patientId === p.id).map((e) => e.verifiedAt).sort().pop(); return (
                <tr key={p.id}><td>Patient {p.id}</td><td>Hospital {p.home}</td><td><StateChip state={up ? 'final' : 'stale'} detail={`${up ? 'Verified' : 'Last verified'} ${fmtTime(last)}`} /></td></tr>) })}
              {theirs.length === 0 && <tr><td colSpan={3} className="text-slate-soft">None yet.</td></tr>}
            </tbody>
          </table>
        </Card>

        <Card className="!p-0 overflow-x-auto">
          <h2 className="font-bold p-4 pb-2">Shared services and how they avoid a single point of failure</h2>
          <table className="tbl">
            <thead><tr><th>Service</th><th>Design</th></tr></thead>
            <tbody>
              <tr><td>Patient identity</td><td>No central register. Each hospital issues its own IDs; links between records are agreed by the hospitals.</td></tr>
              <tr><td>Routing</td><td>Each hospital keeps the address list of its peers and finds them on its own network. No central router.</td></tr>
              <tr><td>Keys</td><td>Recovery key is split between hospitals. Any {s.quorum} of {total} can rebuild it. No single holder.</td></tr>
              <tr><td>Hosting</td><td>Each hospital runs its own instance on its own hardware.</td></tr>
            </tbody>
          </table>
          <p className="text-sm text-slate-soft p-4 pt-2">These describe the design. A pilot must verify them on real equipment.</p>
        </Card>
      </div>

      {can('admin') && (
        <Card className="mt-5">
          <h2 className="font-bold text-lg mb-2">Enroll a peer</h2>
          <p className="mb-2">Give the new peer this pairing code. Both sides then compare the fingerprint by phone before approving.</p>
          {config?.pairing ? (
            <>
              <p className="font-mono text-[18px]">Pairing code: {config.pairing.code}</p>
              <p className="font-mono text-sm break-all">Fingerprint: {config.pairing.fingerprint}</p>
            </>
          ) : (
            <p className="text-sm text-slate-soft">Loading pairing info...</p>
          )}
        </Card>
      )}
    </>
  )
}
