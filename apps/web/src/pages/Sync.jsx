import React from 'react'
import { Link } from 'react-router-dom'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Button, Card, Empty, Loaded, PageHeader, StateChip, Table } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

const WHAT = {
  Referral: 'Referral', ReferralResponse: 'Referral answer', PatientTransferProposed: 'Transfer request',
  PatientTransferAccepted: 'Transfer accepted', PatientTransferRejected: 'Transfer rejected',
  PatientTransferDeparted: 'Patient departed', PatientTransferArrived: 'Patient arrived',
}
const LINK_STATE = { confirmed: ['final', 'Confirmed'], disputed: ['disputed', 'Recorded as different people'], suspected: ['held', 'Waiting for admissions'] }

export default function Sync() {
  const { can, network, refreshNetwork } = useApp()
  const links = useQuery(can('identity_links:read') ? '/identity-links' : null)
  const [run, busy] = useAction()
  const resolve = (link, resolution) => run(() => post(`/identity-links/${link.link_id}/resolve`, { resolution }), {
    done: resolution === 'confirmed' ? 'Identity confirmed' : 'Marked as different people',
    then: links.reload,
  })

  return (
    <>
      <PageHeader title="Sync" sub="Changes waiting to reach other hospitals, and disagreements that need a person." />
      {can('sync_coordination:read') && network && (
        <>
          <h2 className="font-bold text-lg mb-2">Outbox</h2>
          <Table label="Outbox" head={['What', 'To', 'Created', 'Failed attempts', 'State']} empty="Nothing has been sent to other hospitals yet.">
            {network.outbox.map((o) => (
              <tr key={o.outbox_id}>
                <td>{WHAT[o.type] ?? o.type}</td><td>{o.target_name}</td><td>{fmtDateTime(o.created_at)}</td><td>{o.attempts}</td>
                <td><StateChip state={o.status === 'PENDING' ? 'pending' : 'final'} detail={o.status === 'PENDING' ? 'Waiting' : 'Delivered'} /></td>
              </tr>
            ))}
          </Table>
          {network.conflicts.length > 0 && (
            <div className="mt-6 space-y-3">
              <h2 className="font-bold text-lg">Conflicting updates</h2>
              {network.conflicts.map((c) => (
                <Card key={c.conflict_id}>
                  <StateChip state="disputed" />
                  <p className="font-mono text-sm break-all my-2">{c.entry_id_a} and {c.entry_id_b}</p>
                  {can('sync_coordination:resolve') && <Button busy={busy} onClick={() => run(() => post(`/sync/conflicts/${c.conflict_id}/resolve`, { notes: 'Reviewed' }), { done: 'Marked as reviewed', then: refreshNetwork })}>Mark as reviewed</Button>}
                </Card>
              ))}
            </div>
          )}
        </>
      )}
      {can('identity_links:read') && (
        <div className="mt-6">
          <h2 className="font-bold text-lg mb-2">Identity checks</h2>
          <Loaded q={links}>
            {(d) => d.links.length === 0 ? <Empty>No identities are waiting for a check.</Empty> : (
              <div className="space-y-3">
                {d.links.map((l) => (
                  <Card key={l.link_id}>
                    <div className="grid sm:grid-cols-2 gap-3 mb-2">
                      {[['Emergency record', l.from], ['Known record', l.to]].map(([label, p]) => p && (
                        <div key={label} className="border border-mist rounded-field p-3">
                          <p className="text-sm text-slate-soft">{label}</p>
                          <Link className="font-bold underline underline-offset-4" to={`/patients/${p.patient_id}`}>{p.name}</Link>
                          <p className="text-sm font-mono">{p.mrn}</p>
                        </div>
                      ))}
                    </div>
                    {l.status === 'suspected' && can('identity_links:resolve') ? (
                      <div className="flex flex-wrap gap-2">
                        <Button busy={busy} onClick={() => resolve(l, 'confirmed')}>Same person</Button>
                        <Button variant="secondary" busy={busy} onClick={() => resolve(l, 'disputed')}>Different people</Button>
                      </div>
                    ) : <StateChip state={LINK_STATE[l.status]?.[0] ?? 'held'} detail={LINK_STATE[l.status]?.[1] ?? l.status} />}
                  </Card>
                ))}
              </div>
            )}
          </Loaded>
        </div>
      )}
    </>
  )
}
