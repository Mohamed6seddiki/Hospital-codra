import React from 'react'
import { useApp } from '../lib/store.jsx'
import { Callout, Card, PageHeader, StateChip, Table } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

export default function Network() {
  const { network: n } = useApp()
  if (!n) return <p role="status">Loading…</p>
  return (
    <>
      <PageHeader title="Network" sub="How this hospital is connected to its partners." />
      {n.isolated && <div className="mb-4"><Callout tone="hold">This hospital is isolated. Local work continues; anything for partners is queued.</Callout></div>}
      <Card className="mb-5">
        <h2 className="font-bold text-lg">{n.org.name}</h2>
        <p className="text-sm text-slate-soft">Key fingerprint, to compare by phone when pairing:</p>
        <p className="font-mono text-sm break-all">{n.org.fingerprint}</p>
      </Card>
      <Table label="Partner hospitals" head={['Hospital', 'Reachability', 'Last contact', 'Key fingerprint']} empty="No partner hospitals are configured.">
        {n.peers.map((p) => (
          <tr key={p.org_id}>
            <td className="font-bold">{p.name}</td>
            <td><StateChip state={p.reachable ? 'final' : 'stale'} detail={p.reachable ? 'Reachable' : 'Unreachable'} /></td>
            <td>{p.last_seen ? fmtDateTime(p.last_seen) : 'Never'}</td>
            <td className="font-mono text-sm break-all">{p.fingerprint ?? 'Not yet exchanged'}</td>
          </tr>
        ))}
      </Table>
      <p className="text-sm text-slate-soft mt-3 max-w-[70ch]">Delivery is point to point. There is no voting between hospitals yet, so "Delivered" means the partner received and checked the record.</p>
    </>
  )
}
