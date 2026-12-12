import React, { useState } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import { useApp, useAction, useQuery } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Button, Callout, Card, Check2, Dialog, Field, Loaded, PageHeader, PatientSelect, Select, StateChip, Table, Textarea } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

export default function Referrals() {
  const { can, network } = useApp()
  const [params] = useSearchParams()
  const q = useQuery('/referrals', { every: 5000 })
  const canSend = can('referral_packet:propose')
  const [tab, setTab] = useState(canSend ? 'out' : 'in')
  const [open, setOpen] = useState(Boolean(params.get('patient')))

  return (
    <>
      <PageHeader title="Referrals" sub="Sending a patient's summary and results to another hospital, and receiving them here."
        action={canSend && !open && <Button onClick={() => setOpen(true)}>New referral</Button>} />
      {canSend && open && <NewReferral peers={network?.peers ?? []} initial={params.get('patient') ?? ''} onClose={() => setOpen(false)} />}
      <div role="group" aria-label="Direction" className="flex gap-2 mb-4">
        {[['out', 'Outgoing'], ['in', 'Incoming']].map(([k, l]) => (
          <button type="button" key={k} aria-pressed={tab === k} onClick={() => setTab(k)} className={`px-4 min-h-[44px] rounded-field font-bold border-2 ${tab === k ? 'bg-sea text-white border-sea' : 'border-stale bg-paper'}`}>{l}</button>
        ))}
      </div>
      <Loaded q={q}>
        {({ referrals }) => (
          <Table label="Referrals" head={['Patient', tab === 'out' ? 'To' : 'From', 'Created', 'Answer', 'State', '']}
            empty={tab === 'out' ? 'No outgoing referrals. Create one with New referral.' : 'No incoming referrals. They appear here when another hospital sends one.'}>
            {referrals.filter((r) => r.direction === tab).map((r) => (
              <tr key={r.referral_id}>
                <td>{r.patient?.name ?? r.patient?.mrn}</td>
                <td>{r.org_name}</td>
                <td className="whitespace-nowrap">{ago(r.at)}</td>
                <td>{r.response === 'accepted' ? 'Accepted' : r.response === 'declined' ? 'Declined' : 'Not yet'}</td>
                <td><StateChip state={r.state} detail={r.detail} /></td>
                <td><Link to={`/referrals/${r.referral_id}`} className="font-bold text-sea underline underline-offset-4 min-h-[44px] inline-flex items-center">Open</Link></td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
    </>
  )
}

function NewReferral({ peers, initial, onClose }) {
  const nav = useNavigate()
  const [f, setF] = useState({ patient_id: initial, target_org_id: '', summary: '', results: [] })
  const [confirm, setConfirm] = useState(false)
  const [run, busy] = useAction()
  const record = useQuery(f.patient_id ? `/patients/${f.patient_id}/record` : null, { every: 0 })
  const released = record.data?.entries.filter((e) => e.result_id) ?? []
  const target = peers.find((p) => p.org_id === f.target_org_id)
  const toggle = (id) => setF({ ...f, results: f.results.includes(id) ? f.results.filter((x) => x !== id) : [...f.results, id] })

  const send = () => run(
    () => post('/referrals', { patient_id: f.patient_id, target_org_id: f.target_org_id, attached_result_ids: f.results, summary: f.summary }),
    { done: 'Referral saved and queued for delivery', then: (r) => nav(`/referrals/${r.referralId}`) },
  )

  return (
    <Card className="mb-5">
      {!peers.length && <Callout tone="hold">No partner hospital is configured, so a referral cannot be addressed yet.</Callout>}
      <form onSubmit={(e) => { e.preventDefault(); setConfirm(true) }} className="grid sm:grid-cols-2 gap-3">
        <PatientSelect value={f.patient_id} onChange={(patient_id) => setF({ ...f, patient_id, results: [] })} />
        <Field label="Receiving hospital">
          <Select required value={f.target_org_id} onChange={(e) => setF({ ...f, target_org_id: e.target.value })}>
            <option value="">Choose a hospital</option>
            {peers.map((p) => <option key={p.org_id} value={p.org_id}>{p.name}{p.reachable ? '' : ' (unreachable now)'}</option>)}
          </Select>
        </Field>
        <Field label="Reason and summary for the receiving team" className="sm:col-span-2"><Textarea required value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
        <fieldset className="sm:col-span-2">
          <legend className="font-bold text-[15px] mb-1">Released lab results to attach</legend>
          {!f.patient_id && <p className="text-slate-soft">Choose a patient first.</p>}
          {f.patient_id && record.data && !released.length && <p className="text-slate-soft">No released results. Only verified results can be attached.</p>}
          {released.map((e) => <Check2 key={e.id} label={`${e.title}: ${e.body}`} checked={f.results.includes(e.result_id)} onChange={() => toggle(e.result_id)} />)}
        </fieldset>
        <div className="flex gap-2">
          <Button type="submit" disabled={!f.patient_id || !f.target_org_id || !f.summary.trim()}>Review and send</Button>
          <Button variant="text" onClick={onClose}>Cancel</Button>
        </div>
      </form>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title={`Send to ${target?.name ?? ''}`}>
        <p className="mb-4">This shares the patient's identity and allergies, your summary, and {f.results.length} selected result{f.results.length === 1 ? '' : 's'} with {target?.name}. Logged.</p>
        {target && !target.reachable && <div className="mb-4"><Callout tone="hold">That hospital is not reachable. The referral will wait and send automatically.</Callout></div>}
        <div className="flex gap-2">
          <Button busy={busy} onClick={send}>Send referral</Button>
          <Button variant="text" onClick={() => setConfirm(false)}>Cancel</Button>
        </div>
      </Dialog>
    </Card>
  )
}
