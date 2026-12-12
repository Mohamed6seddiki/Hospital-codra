import React, { useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Allergies, Button, Callout, Card, Dialog, Field, Input, Loaded, PageHeader, StateChip, Stepper, TrustEdge } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

export default function ReferralDetail() {
  const { id } = useParams()
  const { can } = useApp()
  const nav = useNavigate()
  const q = useQuery('/referrals', { every: 3000 })
  const [declining, setDeclining] = useState(false)
  const [why, setWhy] = useState('')
  const [run, busy] = useAction()

  return (
    <Loaded q={q}>
      {({ referrals }) => {
        const r = referrals.find((x) => x.referral_id === id)
        if (!r) return <Callout tone="alarm">This referral does not exist.</Callout>
        const out = r.direction === 'out'
        const p = r.patient ?? {}
        const answer = (status, note) => run(() => post(`/referrals/${id}/respond`, { status, note }), {
          done: status === 'accepted' ? 'Referral accepted' : 'Referral declined',
          then: async () => { setDeclining(false); await q.reload() },
        })
        return (
          <>
            <PageHeader title={`Referral for ${p.name ?? p.mrn}`} sub={`${out ? 'To' : 'From'} ${r.org_name}. ${fmtDateTime(r.at)}${r.author ? `, by ${r.author}` : ''}.`} action={<StateChip state={r.state} detail={r.detail} />} />
            <Card className="mb-5">
              <Stepper steps={[
                { label: 'Created', done: true },
                { label: out ? 'Delivered' : 'Received', done: !out || r.state === 'final' },
                { label: r.response === 'declined' ? 'Declined' : 'Accepted', done: !!r.response },
              ]} />
            </Card>
            <div className="space-y-4 max-w-3xl">
              <Card>
                <h2 className="font-bold text-lg mb-1">Patient</h2>
                <p className="mb-2">{p.name}, {p.sex}{p.birth_date ? `, born ${p.birth_date}` : ''}, <span className="font-mono">{p.mrn}</span></p>
                <Allergies list={p.allergies} />
                <h2 className="font-bold text-lg mt-4 mb-1">Summary</h2>
                <p className="max-w-[70ch] whitespace-pre-wrap">{r.summary}</p>
              </Card>
              <Card>
                <h2 className="font-bold text-lg mb-2">Attached lab results</h2>
                {!r.results.length && <p className="text-slate-soft">No result attached.</p>}
                <div className="space-y-2">
                  {r.results.map((x) => (
                    <TrustEdge key={x.result_id} state={r.state}>
                      <p className="font-bold">{x.test_codes.join(', ')}: {x.values}</p>
                      <p className="text-sm text-slate-soft">{out ? 'Verified in this hospital' : `Verified and signed by ${r.org_name}`}</p>
                    </TrustEdge>
                  ))}
                </div>
              </Card>
              {out && !r.response && (
                <Callout tone={r.state === 'final' ? 'info' : 'hold'}>
                  {r.state === 'final' ? `Delivered. Waiting for ${r.org_name} to answer.` : 'It will send automatically when the hospital is reachable. You can keep working.'}
                </Callout>
              )}
              {r.response === 'accepted' && <Callout tone="ok">Accepted.{r.response_note ? ` ${r.response_note}` : ''}</Callout>}
              {r.response === 'declined' && <Callout tone="alarm">Declined: {r.response_note}</Callout>}
              {!out && !r.response && can('patient_transfer:resolve') && (
                <div className="flex flex-wrap gap-2">
                  <Button busy={busy} onClick={() => answer('accepted')}>Accept referral</Button>
                  <Button variant="danger" onClick={() => { setDeclining(true); setWhy('') }}>Decline</Button>
                </div>
              )}
              {!out && r.response === 'accepted' && can('patient_demographics:propose') && (
                <Button variant="secondary" onClick={() => nav('/admission', { state: { prefill: { name: p.name ?? '', birth_date: p.birth_date ?? '', sex: p.sex ?? 'unknown', allergies: (p.allergies ?? []).join(', ') } } })}>
                  Register and admit this patient
                </Button>
              )}
              <p><Link to="/referrals" className="text-sea underline underline-offset-4 font-bold">All referrals</Link></p>
            </div>
            <Dialog open={declining} onClose={() => setDeclining(false)} title="Decline referral">
              <Field label="Reason (required)"><Input value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
              <div className="flex gap-2 mt-4">
                <Button variant="danger" busy={busy} disabled={!why.trim()} onClick={() => answer('declined', why)}>Decline referral</Button>
                <Button variant="text" onClick={() => setDeclining(false)}>Cancel</Button>
              </div>
            </Dialog>
          </>
        )
      }}
    </Loaded>
  )
}
